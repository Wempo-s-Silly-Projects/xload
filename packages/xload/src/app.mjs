// Copyright 2026 ItsWempo
//
// This file is part of Project Xload.
//
// Project Xload is free software: you can redistribute it and/or modify it
// under the terms of the GNU Affero General Public License as published by
// the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.
//
// This program is distributed in the hope that it will be useful, but
// WITHOUT ANY WARRANTY; without even the implied warranty of
// MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
// GNU Affero General Public License for more details.
//
// You should have received a copy of the
// GNU Affero General Public License along with this program.  If not,
// see <https://www.gnu.org/licenses/>.
// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 ItsWempo

// Project Xload: createApp, the request pipeline.
//
//   export default createApp({
//     name: "My site",
//     modules: [d1(), sessions(), i18n({ locales: ["en"] })],
//     plugins: [accounts()],
//     pages: [home, post],
//     routes: (router) => router.get("/api/hello", () => json({ hi: true })),
//   });
//
// The default export IS the Worker (it has fetch), so wrangler.toml's
// `main` points straight at app.mjs.
//
// Per request: enabled modules' middleware (dependencies first) -> the
// router (app routes, page routes, and routes of ENABLED plugins) -> the
// static assets (env.ASSETS) -> the not-found page. Errors become JSON for
// /api/ paths and JSON callers, and an error page for documents. Every
// response leaves with the security headers and one merged CSP.
import {
  HttpError, buildCsp, checkRegistry, createRouter, errorReply, html, htmlResponse, isDocumentRequest,
  isSafeHtml, resolveExtensions, secureResponse, unconditional, GENERIC_ERROR,
} from "@xload/experience";
import { renderPage } from "./page.mjs";
import { IMPORT_MAP, defaultLayout, errorBody, headTags, notFoundBody } from "./layout.mjs";

const RESERVED = new Set([
  "request", "env", "url", "params", "waitUntil", "state", "app", "data", "route", "hook", "shell",
  "session", "locale", "t", "tn", "extensions",
]);

async function sha256Base64(text) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
  return btoa(String.fromCharCode(...digest));
}

function mergeCsp(base, extra) {
  const merged = { ...base };
  for (const [name, sources] of Object.entries(extra ?? {})) merged[name] = [...(merged[name] ?? []), ...sources];
  return merged;
}

function checkServices(modules) {
  const owners = new Map();
  for (const module of modules) {
    for (const name of Object.keys(module.services)) {
      if (RESERVED.has(name)) throw new Error(`module ${module.id}: "${name}" is reserved on ctx`);
      if (owners.has(name)) throw new Error(`modules ${owners.get(name)} and ${module.id} both provide ctx.${name}`);
      owners.set(name, module.id);
    }
  }
}

export function createApp(config = {}) {
  const {
    name = "Xload site", modules = [], plugins = [], pages = [], routes = null, layout = defaultLayout,
    csp = {}, styles = [], scripts = [], storedSwitches = null, assetsBinding = "ASSETS",
  } = config;
  const ordered = checkRegistry({ modules, plugins });
  checkServices(ordered.modules);

  // One router holds everything; each route remembers which plugin owns it
  // so a disabled plugin's routes fall through as if they didn't exist.
  const router = createRouter();
  const pageList = [];
  const addPage = (page, owner) => {
    if (page?.kind !== "page") throw new TypeError("pages: use definePage(...)");
    pageList.push({ page, owner });
    router.get(page.path, (ctx) => renderPage(page, ctx, layout, (body, status) => respondHtml(ctx, body, status)), { owner, page });
  };
  for (const page of pages) addPage(page, null);
  if (routes) routes(router);
  for (const plugin of ordered.plugins) {
    for (const page of plugin.pages) addPage(page, plugin.id);
    if (plugin.routes) {
      const scoped = {};
      for (const method of ["get", "head", "post", "put", "patch", "delete", "options", "all"]) {
        scoped[method] = (pattern, handler, meta = {}) => router[method](pattern, handler, { ...meta, owner: plugin.id });
      }
      scoped.del = scoped.delete;
      plugin.routes(scoped);
    }
  }

  let importMapHash = null;
  const scriptHash = async () => (importMapHash ??= "'sha256-" + await sha256Base64(IMPORT_MAP) + "'");

  async function cspFor(states) {
    let merged = mergeCsp({ "script-src": [await scriptHash()] }, csp);
    for (const plugin of ordered.plugins) if (states.get(plugin.id).enabled) merged = mergeCsp(merged, plugin.csp);
    return buildCsp(merged);
  }

  async function respondHtml(ctx, body, status = 200) {
    return htmlResponse(body, status, { "Cache-Control": ctx.request.method === "GET" && !ctx.session ? "public, max-age=0, must-revalidate" : "no-store" });
  }

  const app = {
    name,
    csp: Object.freeze({ ...csp }),
    extensions: ordered,
    pages: () => pageList.map(({ page, owner }) => ({ page, owner })),
    routes: () => router.routes(),
    // pluginMessages(ctx, locale): enabled plugins' messages for a locale.
    pluginMessages(ctx, locale) {
      const merged = {};
      for (const plugin of ordered.plugins) {
        if (ctx.extensions.get(plugin.id).enabled) Object.assign(merged, plugin.messages[locale] ?? {});
      }
      return merged;
    },
  };

  function buildContext(request, env, executionCtx, states) {
    const ctx = {
      request, env, url: new URL(request.url), params: {}, state: {}, app, extensions: states, data: null,
      session: null, waitUntil: (promise) => executionCtx?.waitUntil?.(promise),
      isOn: (id) => states.get(id)?.enabled === true,
    };
    for (const module of ordered.modules) {
      if (!states.get(module.id).enabled) continue;
      for (const [service, factory] of Object.entries(module.services)) {
        let built = false;
        let value;
        Object.defineProperty(ctx, service, {
          enumerable: true,
          get() {
            if (!built) {
              value = factory(ctx);
              built = true;
            }
            return value;
          },
        });
      }
    }
    // hook(name): the joined html of every enabled plugin's hook.
    ctx.hook = async (hookName) => {
      const parts = [];
      for (const plugin of ordered.plugins) {
        const hook = plugin.hooks[hookName];
        if (!hook || !states.get(plugin.id).enabled) continue;
        const part = await hook(ctx);
        if (part !== undefined && part !== null && part !== "" && !isSafeHtml(part)) {
          throw new TypeError(`plugin ${plugin.id}: hook ${hookName} must return html\`\``);
        }
        parts.push(part);
      }
      return html`${parts}`;
    };
    const enabledPlugins = ordered.plugins.filter((plugin) => states.get(plugin.id).enabled);
    ctx.shell = {
      styles: [...styles, ...enabledPlugins.flatMap((plugin) => plugin.client.styles)],
      scripts: [...scripts, ...enabledPlugins.flatMap((plugin) => plugin.client.scripts)],
      head: () => headTags(ctx),
      bodyEnd: () => ctx.hook("body:end"),
    };
    return ctx;
  }

  async function route(ctx) {
    const { candidates, allowed } = router.match(ctx.request.method, ctx.url.pathname);
    for (const { route: entry, params } of candidates) {
      if (entry.meta.owner && !ctx.isOn(entry.meta.owner)) continue;
      ctx.params = params;
      const response = await entry.handler(ctx);
      if (response) return response;
    }
    if (candidates.length === 0 && allowed.size > 0) {
      throw new HttpError(405, "That method isn't allowed here.", {
        code: "method_not_allowed", headers: { Allow: [...allowed].sort().join(", ") },
      });
    }
    const method = ctx.request.method.toUpperCase();
    const assets = ctx.env?.[assetsBinding];
    if ((method === "GET" || method === "HEAD") && typeof assets?.fetch === "function") {
      const asset = await assets.fetch(unconditional(ctx.request));
      if (asset.status !== 404) return secureResponse(asset);
    }
    throw new HttpError(404, "Couldn't find that.", { code: "not_found" });
  }

  const wantsJson = (ctx) => ctx.url.pathname.startsWith("/api/")
    || (ctx.request.headers.get("Accept") ?? "").includes("application/json")
    || !isDocumentRequest(ctx.request);

  async function errorPage(ctx, error) {
    if (wantsJson(ctx)) return errorReply(error, `[${name}] request failed:`);
    if (!(error instanceof HttpError)) console.error(`[${name}] page failed:`, error);
    const status = error instanceof HttpError ? error.status : 500;
    const message = error instanceof HttpError ? error.message : GENERIC_ERROR;
    try {
      const body = status === 404 ? notFoundBody(ctx) : errorBody(ctx, status, message);
      const document = await layout(ctx, { title: status === 404 ? "404" : String(status), head: "", body });
      return htmlResponse(document, status, error instanceof HttpError ? error.headers : {});
    } catch (layoutError) {
      console.error(`[${name}] error page failed:`, layoutError);
      return htmlResponse(html`<!doctype html><title>${status}</title><h1>${status}</h1><p>${message}</p>`, status);
    }
  }

  async function fetch(request, env = {}, executionCtx = undefined) {
    const stored = storedSwitches ? await storedSwitches(env).catch((error) => {
      console.error(`[${name}] couldn't read stored switches; using defaults:`, error);
      return new Map();
    }) : new Map();
    const states = resolveExtensions(ordered, env, stored);
    const ctx = buildContext(request, env, executionCtx, states);
    const chain = ordered.modules.filter((module) => module.middleware && states.get(module.id).enabled);
    const run = (index) => (index < chain.length ? chain[index].middleware(ctx, () => run(index + 1)) : route(ctx));
    let response;
    try {
      response = await run(0);
      if (!(response instanceof Response)) throw new TypeError("A handler or middleware returned something that isn't a Response");
    } catch (error) {
      response = await errorPage(ctx, error);
    }
    const final = new Response(response.body, response);
    final.headers.set("Content-Security-Policy", await cspFor(states));
    if (request.method.toUpperCase() === "HEAD") return new Response(null, final);
    return final;
  }

  return Object.freeze({ fetch, ...app });
}

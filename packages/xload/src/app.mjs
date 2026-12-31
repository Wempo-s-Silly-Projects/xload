// Copyright 2026 ItsWempo
//
// This file is part of Project Xload.
//
// Project Xload is free software: you can redistribute it and/or modify it
// under the terms of the GNU Affero General Public License as published by
// the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version. Apps made with Xload may have any
// license: see LICENSE-APPS.md.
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
//     tables: [notes],
//     pages: [home, post],
//     routes: (router) => router.get("/api/hello", { who: "anyone" }, () => json({ hi: true })),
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
  isSafeHtml, redirect, resolveExtensions, roleAllows, secureResponse, tableAccess, unconditional, GENERIC_ERROR,
  checkTables, checkWho, describeTable,
} from "@xload/experience";
import { renderPage } from "./page.mjs";
import { addTableRoutes } from "./crud.mjs";
import { IMPORT_MAP, defaultLayout, errorBody, headTags, notFoundBody } from "./layout.mjs";

const RESERVED = new Set([
  "request", "env", "url", "params", "waitUntil", "state", "app", "data", "route", "hook", "shell",
  "session", "locale", "t", "tn", "extensions", "viewer", "table",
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

const OWN_MODULES = new Set(["d1", "sessions", "i18n", "rate-limits"]);
const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
// (On Workers a service binding such as ASSETS answers to every method name,
// even one nobody made up yet. A database doesn't.)
const isDatabase = (value) => value !== null && typeof value === "object" && typeof value.prepare === "function" && typeof value.batch === "function" && typeof value.xloadNoSuchMethod !== "function";
const CLOSED = "Raw SQL skips the table rules. Use ctx.table(...), or give this route or page bypassRules: \"the reason\".";

// What handlers get as ctx.env: everything except the database itself.
const guardEnv = (env) => new Proxy(env ?? {}, {
  get(target, name) {
    const value = Reflect.get(target, name);
    if (isDatabase(value)) throw new Error(CLOSED);
    return value;
  },
});

// checkRoutes(...): every problem at once, before the first request.
function checkRoutes(routes, { limits, hasViewer }) {
  const problems = [];
  for (const { method, pattern, meta } of routes) {
    const label = `route ${method} ${pattern}`;
    try {
      checkWho(meta.who, label);
    } catch (error) {
      problems.push(error.message);
      continue;
    }
    if (meta.who !== "anyone" && !hasViewer) problems.push(`${label} is for ${meta.who}, but nothing tells Xload who is signed in. Add plugins: [accounts()].`);
    if (meta.bypassRules !== undefined && (typeof meta.bypassRules !== "string" || meta.bypassRules.length < 10)) problems.push(`${label}: bypassRules is the reason, in words`);
    const limit = limitOf(method, meta);
    if (limit !== null && !limits.has(limit)) {
      problems.push(`${label} needs the "${limit}" rate limit. Add rateLimits({ bindings: { ${limit}: "${limit.toUpperCase()}_LIMITER" } }) and its [[ratelimits]] block in wrangler.toml.`);
    }
  }
  if (problems.length > 0) throw new TypeError("This app can't start:\n- " + problems.join("\n- "));
}

// Every route that changes things is rate limited: scope "write" unless the
// route names another. limit: false turns it off.
const limitOf = (method, meta) => (meta.limit === false ? null : meta.limit ?? (SAFE_METHODS.has(method) ? null : "write"));

export function createApp(config = {}) {
  const {
    name = "Xload site", modules = [], plugins = [], pages = [], routes = null, layout = defaultLayout,
    tables = [], csp = {}, styles = [], scripts = [], storedSwitches = null, assetsBinding = "ASSETS",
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
    router.get(page.path, { owner, page, who: page.who, bypassRules: page.bypassRules },
      (ctx) => renderPage(page, ctx, layout, (body, status) => respondHtml(ctx, body, status)));
  };
  for (const page of pages) addPage(page, null);
  if (routes) routes(router);
  for (const plugin of ordered.plugins) {
    for (const page of plugin.pages) addPage(page, plugin.id);
    if (plugin.routes) {
      const scoped = {};
      for (const method of ["get", "head", "post", "put", "patch", "delete", "options", "all"]) {
        scoped[method] = (pattern, ...rest) => {
          const [meta, handler] = rest.length > 1 ? rest : [{}, rest[0]];
          router[method](pattern, { ...meta, owner: plugin.id }, handler);
        };
      }
      scoped.del = scoped.delete;
      plugin.routes(scoped);
    }
  }

  const allTables = checkTables([...tables, ...ordered.plugins.flatMap((plugin) => plugin.tables)]);
  for (const table of allTables.values()) addTableRoutes(router, table);
  const viewers = ordered.plugins.filter((plugin) => plugin.viewer);
  if (viewers.length > 1) throw new Error(`plugins ${viewers.map((plugin) => plugin.id).join(" and ")} both say who is signed in`);
  const people = viewers[0]?.viewer ?? null;
  if (allTables.size > 0) {
    if (!ordered.modules.some((module) => module.services.db)) throw new TypeError("Tables need a database: add d1() to modules");
    if (!people) throw new TypeError("Tables need to know who is signed in: add accounts() from \"xload/plugins/accounts\" to plugins");
  }
  if (people?.profile) {
    const profile = allTables.get(people.profile);
    if (!profile?.author) throw new TypeError(`accounts({ profile: "${people.profile}" }) needs a table with that name and an author() column`);
    for (const [column, item] of Object.entries(profile.columns)) {
      if (!item.optional && !item.hasDefault && !item.fixed) throw new TypeError(`table ${profile.name}: it gets a row at sign-up, so ${column} must be optional or have a default`);
    }
  }
  checkRoutes(router.routes(), { limits: new Set(ordered.modules.flatMap((module) => module.limits)), hasViewer: people !== null });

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
    tables: Object.freeze([...allTables.values()]),
    // audit(): who may do what, in one place (`xload check` prints it).
    audit: () => ({
      // Your own modules get the database as it is: no table rules there.
      openDatabase: ordered.modules.filter((module) => !OWN_MODULES.has(module.id)).map((module) => module.id),
      tables: [...allTables.values()].map(describeTable),
      routes: router.routes().filter(({ meta }) => !meta.table).map(({ method, pattern, meta }) => ({
        method, path: pattern, who: meta.who, limit: limitOf(method, meta), ...(meta.bypassRules ? { bypassRules: meta.bypassRules } : {}),
      })),
    }),
    // pluginMessages(ctx, locale): enabled plugins' messages for a locale.
    pluginMessages(ctx, locale) {
      const merged = {};
      for (const plugin of ordered.plugins) {
        if (ctx.extensions.get(plugin.id).enabled) Object.assign(merged, plugin.messages[locale] ?? {});
      }
      return merged;
    },
  };

  // Modules get `inner`, with the database. Pages, routes and hooks get a ctx
  // on top of it where the database is behind the table rules.
  function buildContext(request, env, executionCtx, states) {
    const inner = {
      request, env, url: new URL(request.url), params: {}, state: {}, app, extensions: states, data: null,
      session: null, waitUntil: (promise) => executionCtx?.waitUntil?.(promise),
      isOn: (id) => states.get(id)?.enabled === true,
    };
    for (const module of ordered.modules) {
      if (!states.get(module.id).enabled) continue;
      for (const [service, factory] of Object.entries(module.services)) {
        let built = false;
        let value;
        Object.defineProperty(inner, service, {
          enumerable: true,
          get() {
            if (!built) {
              value = factory(inner);
              built = true;
            }
            return value;
          },
        });
      }
    }
    let route = {};
    const guarded = guardEnv(env);
    const bypassing = () => typeof route.bypassRules === "string";
    const access = (bypass) => tableAccess({
      db: inner.db, viewer: ctx.viewer, tables: allTables, people, bypass, readOnly: SAFE_METHODS.has(request.method.toUpperCase()),
    });
    const ctx = Object.create(inner, {
      env: { get: () => (bypassing() ? env : guarded) },
      db: {
        get() {
          if (!bypassing()) throw new Error(CLOSED);
          return inner.db;
        },
      },
      table: { value: (table) => access(false)(table) },
      // The app itself acting, not the visitor: only on a bypassRules route.
      tableAsApp: {
        value(table) {
          if (!bypassing()) throw new Error(CLOSED);
          return access(true)(table);
        },
      },
    });
    // findPerson(username) -> { id, username } or null.
    ctx.findPerson = async (username) => (people && typeof username === "string"
      ? await inner.db.prepare(`SELECT ${people.id} AS id, ${people.name} AS username FROM ${people.table} WHERE ${people.name} = ?`).bind(username).first() : null);
    ctx.viewer = null;
    ctx.params = {};
    ctx.enter = async (meta) => {
      if (people && inner.session && inner.isOn(viewers[0].id) && ctx.viewer === null) {
        const found = await people.current(inner);
        ctx.viewer = found ? Object.freeze({ ...found, id: String(found.id) }) : null;
      }
      route = meta;
    };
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
      scripts: [...(allTables.size > 0 ? ["/_xload/frontload/forms.mjs"] : []), ...scripts, ...enabledPlugins.flatMap((plugin) => plugin.client.scripts)],
      head: () => headTags(ctx),
      bodyEnd: () => ctx.hook("body:end"),
    };
    return { inner, ctx };
  }

  async function route(ctx) {
    const { candidates, allowed } = router.match(ctx.request.method, ctx.url.pathname);
    for (const { route: entry, params } of candidates) {
      if (entry.meta.owner && !ctx.isOn(entry.meta.owner)) continue;
      ctx.params = params;
      await ctx.enter(entry.meta);
      if (!roleAllows(entry.meta.who, ctx.viewer)) {
        throw ctx.viewer
          ? new HttpError(403, "You can't do that.", { code: "forbidden" })
          : new HttpError(401, "Sign in first.", { code: "signin_required" });
      }
      const limit = limitOf(ctx.request.method.toUpperCase(), entry.meta);
      if (limit !== null) await ctx.rateLimit(limit, ctx.viewer?.id ?? "");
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
    await ctx.enter({}).catch(() => {});
    if (error instanceof HttpError && error.code === "signin_required" && people?.signin && ctx.isOn(viewers[0].id)) return redirect(people.signin);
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
    const { inner, ctx } = buildContext(request, env, executionCtx, states);
    const chain = ordered.modules.filter((module) => module.middleware && states.get(module.id).enabled);
    const run = (index) => (index < chain.length ? chain[index].middleware(inner, () => run(index + 1)) : route(ctx));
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

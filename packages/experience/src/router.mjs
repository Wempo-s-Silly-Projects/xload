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

// Project Experience: the server router.
//
//   const router = createRouter();
//   router.get("/api/posts/:id", (ctx) => json(await load(ctx.params.id)));
//   router.post("/api/posts", handler);
//
// Handlers get the request context (ctx.request, ctx.env, ctx.url,
// ctx.params, plus whatever modules added) and return a Response, or
// undefined to fall through to the next matching route. The most specific
// pattern is tried first. A path that matches but not for this method
// answers 405 with an Allow header. HEAD falls back to GET.
import { compilePattern, matchPattern, patternScore } from "@xload/frontload/pattern";
import { HttpError } from "./http.mjs";

const METHODS = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"];

export function createRouter() {
  const routes = [];
  let sorted = true;

  // add(method, pattern, handler) or add(method, pattern, rules, handler):
  // `rules` is an object kept with the route (who, limit ...).
  function add(method, pattern, ...rest) {
    const [meta, handler] = rest.length > 1 ? rest : [{}, rest[0]];
    if (meta === null || typeof meta !== "object") throw new TypeError(`route ${pattern}: the rules come before the handler, like { who: "member" }`);
    const upper = String(method).toUpperCase();
    if (upper !== "*" && !METHODS.includes(upper)) throw new TypeError("Unknown method: " + method);
    if (typeof handler !== "function") throw new TypeError("Route handler must be a function: " + pattern);
    compilePattern(pattern);
    routes.push({ method: upper, pattern, handler, score: patternScore(pattern), order: routes.length, meta });
    sorted = false;
    return api;
  }

  function ordered() {
    if (!sorted) {
      routes.sort((a, b) => b.score - a.score || a.order - b.order);
      sorted = true;
    }
    return routes;
  }

  // match(method, pathname) -> { candidates: [{ route, params }], allowed: Set }
  function match(method, pathname) {
    const upper = method.toUpperCase();
    const candidates = [];
    const allowed = new Set();
    for (const route of ordered()) {
      const params = matchPattern(route.pattern, pathname);
      if (!params) continue;
      if (route.method === "*") {
        candidates.push({ route, params });
        continue;
      }
      allowed.add(route.method);
      if (route.method === upper || (upper === "HEAD" && route.method === "GET")) candidates.push({ route, params });
    }
    if (allowed.has("GET")) allowed.add("HEAD");
    return { candidates, allowed };
  }

  // handle(ctx) -> Response | null (null: nothing here matched this path).
  async function handle(ctx) {
    const { candidates, allowed } = match(ctx.request.method, ctx.url.pathname);
    for (const { route, params } of candidates) {
      const response = await route.handler({ ...ctx, params, route: route.meta });
      if (response) return response;
    }
    if (candidates.length === 0 && allowed.size > 0) {
      throw new HttpError(405, "That method isn't allowed here.", {
        code: "method_not_allowed", headers: { Allow: [...allowed].sort().join(", ") },
      });
    }
    return null;
  }

  const api = {
    add,
    match,
    handle,
    routes: () => ordered().map(({ method, pattern, meta }) => ({ method, pattern, meta })),
    all: (pattern, ...rest) => add("*", pattern, ...rest),
  };
  for (const method of METHODS) {
    api[method.toLowerCase()] = (pattern, ...rest) => add(method, pattern, ...rest);
  }
  api.del = api.delete;
  return api;
}

// chain(handlers): Wempo's Forum's dispatch shape, kept so forum-style route
// files (handler(request, env, url, path, method, ctx)) move over unchanged.
// The first truthy response wins; null means nobody matched.
export function chain(handlers) {
  return async (ctx) => {
    const { request, env, url } = ctx;
    for (const handler of handlers) {
      const response = await handler(request, env, url, url.pathname, request.method, ctx);
      if (response) return response;
    }
    return null;
  };
}

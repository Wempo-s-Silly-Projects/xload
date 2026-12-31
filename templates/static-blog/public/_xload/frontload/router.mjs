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

// Project Frontload: the browser router, for apps that want client-side
// navigation (a dashboard, a chat). Server-rendered sites don't need it.
//
//   const router = createRouter([
//     { name: "home", path: "/" },
//     { name: "post", path: "/posts/:id" },
//   ]);
//   router.start((route) => render(route));   // { name, params, query }
//   router.navigate("/posts/2");
//
// Links opt in with data-link: <a href="/posts/2" data-link>. A plain left
// click on one is handled in-app; ctrl/cmd/shift/middle clicks keep the
// browser's normal behaviour.
import { matchPattern, patternScore, fillPattern } from "./pattern.mjs";

export const isPlainLeftClick = (event) =>
  event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;

export function createRouter(table, { notFound = "not-found" } = {}) {
  const routes = table.map((route, order) => {
    if (!route?.name || typeof route.path !== "string") throw new TypeError("Routes look like { name, path }");
    return { ...route, order, score: patternScore(route.path) };
  }).sort((a, b) => b.score - a.score || a.order - b.order);
  const byName = new Map(routes.map((route) => [route.name, route]));
  let listener = null;

  function resolve(pathname, search = "") {
    const query = Object.fromEntries(new URLSearchParams(search));
    for (const route of routes) {
      const params = matchPattern(route.path, pathname);
      if (params) return { name: route.name, params: { ...params }, query };
    }
    return { name: notFound, params: {}, query };
  }

  const dispatch = () => listener?.(resolve(location.pathname, location.search));

  function onClick(event) {
    const link = event.target?.closest?.("a[data-link]");
    if (!link || !isPlainLeftClick(event) || link.target === "_blank") return;
    const url = new URL(link.href, location.href);
    if (url.origin !== location.origin) return;
    event.preventDefault();
    navigate(url.pathname + url.search + url.hash);
  }

  function navigate(path, { replace = false } = {}) {
    if (replace) history.replaceState({}, "", path);
    else history.pushState({}, "", path);
    dispatch();
  }

  function start(onRoute) {
    listener = onRoute;
    window.addEventListener("popstate", dispatch);
    document.addEventListener("click", onClick);
    dispatch();
    return () => {
      window.removeEventListener("popstate", dispatch);
      document.removeEventListener("click", onClick);
      listener = null;
    };
  }

  const href = (name, params = {}) => {
    const route = byName.get(name);
    if (!route) throw new Error("No route named " + name);
    return fillPattern(route.path, params);
  };

  return { resolve, start, navigate, href };
}

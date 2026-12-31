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

// Project Frontload: islands. The server renders plain HTML (fast, works
// without JavaScript); only the parts marked as islands load code.
//
// Server (Project Experience):  island("counter", { start: 3 }, html`<p>3</p>`)
// Browser:
//   hydrateIslands({
//     counter: () => import("/islands/counter.js"),   // loaded on demand
//   });
// An island module exports default (element, props) => void|cleanup.
//
// Loading strategy per island (data-load on the element, set by the
// server's island(name, props, fallback, { load })):
//   "visible" (default) when it scrolls into view, "idle" when the browser is
//   idle, "now" immediately.

export async function hydrateIsland(element, loaders) {
  const name = element.getAttribute("data-island");
  const loader = loaders[name];
  if (typeof loader !== "function") {
    console.warn(`No island loader for "${name}".`);
    return;
  }
  let props = {};
  try {
    props = JSON.parse(element.getAttribute("data-props") || "{}");
  } catch {
    console.warn(`Island "${name}" has unreadable props; using {}.`);
  }
  const loaded = await loader();
  const run = loaded?.default ?? loaded;
  if (typeof run !== "function") throw new TypeError(`Island "${name}" must export a default function.`);
  element.setAttribute("data-hydrated", "");
  return run(element, props);
}

export function hydrateIslands(loaders, root = globalThis.document) {
  const elements = [...root.querySelectorAll("[data-island]:not([data-hydrated])")];
  const now = (element) => hydrateIsland(element, loaders).catch((error) => console.error("Island failed:", error));
  const observer = typeof IntersectionObserver === "function"
    ? new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          observer.unobserve(entry.target);
          now(entry.target);
        }
      }
    }, { rootMargin: "200px" })
    : null;
  for (const element of elements) {
    const load = element.getAttribute("data-load") || "visible";
    if (load === "now" || (load === "visible" && !observer)) now(element);
    else if (load === "idle") (globalThis.requestIdleCallback ?? setTimeout)(() => now(element));
    else observer.observe(element);
  }
  return elements.length;
}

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

// Project Xload: pages.
//
//   export const post = definePage({
//     path: "/posts/:slug",
//     who: "anyone",                      // or "member", "staff", "owner"
//     title: (ctx) => ctx.data.data.title,
//     load: (ctx) => content.getEntry("posts", ctx.params.slug),   // -> ctx.data
//     render: (ctx) => html`<article>${content.render(ctx.data)}</article>`,
//     paths: () => content.getCollection("posts").map((p) => ({ slug: p.slug })),
//   });
//
// render() returns html`` (wrapped in the layout) or a Response (sent as
// is). A bare string is refused, so nothing reaches the page unescaped by
// accident. load() returning null means "not found" (the 404 page).
// prerender: true writes the page to dist/ on `xload build`. Pages with
// params need paths() to list them. Default: true when the page has no
// params or has paths(); full-stack pages set prerender: false. A page that
// isn't for everyone is never prerendered.
import { HttpError, checkWho, isSafeHtml } from "@xload/experience";
import { compilePattern } from "@xload/frontload/pattern";

export function definePage(spec) {
  if (!spec || typeof spec !== "object") throw new TypeError("definePage() needs an object");
  const { names } = compilePattern(spec.path);
  if (typeof spec.render !== "function") throw new TypeError(`page ${spec.path}: render(ctx) is required`);
  for (const field of ["load", "paths", "head"]) {
    if (spec[field] !== undefined && typeof spec[field] !== "function") throw new TypeError(`page ${spec.path}: ${field} must be a function`);
  }
  if (spec.title !== undefined && typeof spec.title !== "string" && typeof spec.title !== "function") {
    throw new TypeError(`page ${spec.path}: title is a string or (ctx) => string`);
  }
  if (spec.layout !== undefined && spec.layout !== false && typeof spec.layout !== "function") {
    throw new TypeError(`page ${spec.path}: layout is false or (ctx, parts) => html\`\``);
  }
  checkWho(spec.who, `page ${spec.path}`);
  if (spec.prerender === true && spec.who !== "anyone") {
    throw new TypeError(`page ${spec.path}: a prerendered page is a public file, so it can't be for ${spec.who} only`);
  }
  const prerender = spec.prerender ?? (spec.who === "anyone" && (names.length === 0 || typeof spec.paths === "function"));
  if (prerender && names.length > 0 && typeof spec.paths !== "function") {
    throw new TypeError(`page ${spec.path}: a prerendered page with params needs paths()`);
  }
  return Object.freeze({
    kind: "page",
    path: spec.path,
    who: spec.who,
    bypassRules: spec.bypassRules,
    title: spec.title ?? "",
    load: spec.load ?? null,
    render: spec.render,
    head: spec.head ?? null,
    paths: spec.paths ?? null,
    layout: spec.layout,
    status: spec.status ?? 200,
    prerender,
  });
}

// renderPage(page, ctx, layout, respond) -> Response
export async function renderPage(page, ctx, layout, respond) {
  if (page.load) {
    ctx.data = await page.load(ctx);
    if (ctx.data === null || ctx.data === undefined) throw new HttpError(404, "Couldn't find that page.", { code: "not_found" });
  }
  const body = await page.render(ctx);
  if (body instanceof Response) return body;
  if (!isSafeHtml(body)) {
    throw new TypeError(`page ${page.path}: render() must return html\`\` or a Response (got ${typeof body})`);
  }
  const title = typeof page.title === "function" ? await page.title(ctx) : page.title;
  const head = page.head ? await page.head(ctx) : "";
  const chosen = page.layout === undefined ? layout : page.layout;
  const document = chosen === false ? body : await chosen(ctx, { title, head, body });
  return respond(document, page.status);
}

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

// Project Xload: the default document shell. Apps replace it with
// createApp({ layout: (ctx, { title, head, body }) => html`...` }); a custom
// layout should still call ctx.shell.head() and ctx.shell.bodyEnd() so
// modules and plugins can add their tags.
import { html, raw } from "@xload/experience";
import { localeDir } from "@xload/frontload/i18n";

export const FRONTLOAD_BASE = "/_xload/frontload/";

// The import map lets browser code write `import { api } from "frontload"`
// without a bundler. Inline import maps need a CSP hash; app.mjs hashes this
// exact text, so never edit it at runtime.
export const IMPORT_MAP = JSON.stringify({
  imports: { frontload: FRONTLOAD_BASE + "index.mjs", "frontload/": FRONTLOAD_BASE },
});

// headTags(ctx): what every layout's <head> needs. Hook output comes from
// enabled plugins only.
export async function headTags(ctx) {
  const csrf = ctx.session?.csrf;
  return html`${raw('<script type="importmap">' + IMPORT_MAP + "</script>")}
${csrf ? html`<meta name="csrf-token" content="${csrf}">` : ""}
${ctx.shell.styles.map((href) => html`<link rel="stylesheet" href="${href}">`)}
${ctx.shell.scripts.map((src) => html`<script type="module" src="${src}"></script>`)}
${await ctx.hook("head")}`;
}

export async function defaultLayout(ctx, { title, head, body }) {
  const siteName = ctx.app.name;
  const fullTitle = title ? `${title} · ${siteName}` : siteName;
  const locale = ctx.locale ?? "en";
  return html`<!doctype html>
<html lang="${locale}" dir="${localeDir(locale)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${fullTitle}</title>
${await ctx.shell.head()}
${head}
</head>
<body>
<header class="site-header"><a href="/" class="site-name">${siteName}</a>${await ctx.hook("nav")}</header>
<main id="main">${body}</main>
${await ctx.shell.bodyEnd()}
</body>
</html>`;
}

// The not-found and error pages use the app's layout too.
// Xload's own English copy, used when the i18n module is off or a locale
// lacks a key.
export const XLOAD_MESSAGES = Object.freeze({
  "xload.notFound.title": "Page not found",
  "xload.notFound.body": "There's nothing at this address. Maybe it moved?",
  "xload.home": "Go home",
});

const say = (ctx, key) => {
  const value = typeof ctx.t === "function" ? ctx.t(key) : key;
  return value === key ? XLOAD_MESSAGES[key] : value;
};

export const notFoundBody = (ctx) => html`<h1>${say(ctx, "xload.notFound.title")}</h1>
<p>${say(ctx, "xload.notFound.body")}</p>
<p><a href="/">${say(ctx, "xload.home")}</a></p>`;

export const errorBody = (ctx, status, message) => html`<h1>${status}</h1><p>${message}</p>
<p><a href="/">${say(ctx, "xload.home")}</a></p>`;

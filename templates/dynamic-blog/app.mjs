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

// Dynamic blog template: posts live in D1, the owner signs in and writes
// from the browser. Server-rendered on every request (nothing prerendered).
//
// Modules (core): d1, sessions, i18n, rate-limits.
// Plugins (extras): accounts (sign in) and this app's own posts plugin.
import { createApp, d1, definePage, html, i18n, rateLimits, sessions } from "xload";
import { accounts } from "xload/plugins/accounts";
import { posts } from "./plugins/posts.mjs";
import en from "./locales/en.json" with { type: "json" };

const about = definePage({
  path: "/about",
  who: "anyone",
  title: (ctx) => ctx.t("about.title"),
  render: (ctx) => html`<h1>${ctx.t("about.title")}</h1><p>${ctx.t("about.body")}</p>`,
});

export default createApp({
  name: "My dynamic blog",
  modules: [
    d1(),
    sessions(),
    i18n({ locales: ["en"], messages: { en } }),
    rateLimits({ bindings: { signin: "SIGNIN_LIMITER", write: "WRITE_LIMITER" } }),
  ],
  plugins: [accounts(), posts()],
  pages: [about],
  styles: ["/styles.css"],
});

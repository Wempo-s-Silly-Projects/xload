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

// Static site template: a landing page plus docs from content/docs/, with
// one interactive island (the counter). Everything is prerendered; the only
// browser JavaScript is public/main.js, which wakes islands on demand.
import { createApp, defineCollections, definePage, html, island } from "xload";
import generated from "./.xload/content.mjs";

const content = defineCollections(generated);
const docs = () => content.getCollection("docs").sort((a, b) => Number(a.data.order ?? 99) - Number(b.data.order ?? 99));

const docsNav = (current) => html`<nav class="docs-nav"><ul>
${docs().map((doc) => html`<li><a href="/docs/${doc.slug}" class="${doc.slug === current ? "current" : ""}">${doc.data.title ?? doc.slug}</a></li>`)}
</ul></nav>`;

const home = definePage({
  path: "/",
  who: "anyone",
  render: () => html`<section class="hero">
<h1>Build something small and fast</h1>
<p>This page is plain HTML. The counter below is an island: its JavaScript only loads when you scroll to it.</p>
${island("counter", { start: 3 }, html`<p class="counter-fallback">Count: 3</p>`)}
<p><a class="button" href="/docs/getting-started">Read the docs</a></p>
</section>`,
});

const doc = definePage({
  path: "/docs/:slug",
  who: "anyone",
  paths: () => docs().map((entry) => ({ slug: entry.slug })),
  load: (ctx) => content.getEntry("docs", ctx.params.slug),
  title: (ctx) => ctx.data.data.title ?? ctx.data.slug,
  render: (ctx) => html`<div class="docs">${docsNav(ctx.data.slug)}<article>${content.render(ctx.data)}</article></div>`,
});

export default createApp({
  name: "My site",
  pages: [home, doc],
  styles: ["/styles.css"],
  scripts: ["/main.js"],
});

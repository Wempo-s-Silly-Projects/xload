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

// Static blog template: markdown posts in content/posts/, prerendered to
// plain HTML by `xload build`. No database, no JavaScript in the browser.
import { createApp, defineCollections, definePage, html } from "xload";
import generated from "./.xload/content.mjs";

const content = defineCollections(generated);
const posts = () => content.getCollection("posts");

const date = (value) => (value ? html`<time datetime="${value}">${value}</time>` : "");

const home = definePage({
  path: "/",
  who: "anyone",
  render: () => html`<h1>Latest posts</h1>
<ul class="post-list">
${posts().map((post) => html`<li><a href="/posts/${post.slug}">${post.data.title ?? post.slug}</a> ${date(post.data.date)}</li>`)}
</ul>`,
});

const post = definePage({
  path: "/posts/:slug",
  who: "anyone",
  paths: () => posts().map((entry) => ({ slug: entry.slug })),
  load: (ctx) => content.getEntry("posts", ctx.params.slug),
  title: (ctx) => ctx.data.data.title ?? ctx.data.slug,
  render: (ctx) => html`<article>
<h1>${ctx.data.data.title ?? ctx.data.slug}</h1>
<p class="meta">${date(ctx.data.data.date)}</p>
${content.render(ctx.data)}
</article>
<p><a href="/">Back to all posts</a></p>`,
});

const about = definePage({
  path: "/about",
  who: "anyone",
  title: "About",
  render: () => html`<h1>About</h1><p>This blog is built with Project Xload. Edit content/posts/ to write.</p>`,
});

export default createApp({
  name: "My blog",
  pages: [home, post, about],
  styles: ["/styles.css"],
});

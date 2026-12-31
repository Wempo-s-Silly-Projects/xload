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

// The dynamic blog's own plugin: posts stored in D1. Anyone can read; the
// owner writes and deletes. It's an ordinary plugin, the same shape a
// third-party one has, so it's also the worked example for the plugins guide.
import { HttpError, author, created, definePage, definePlugin, defineTable, html, json, randomToken, readJson, renderMarkdown, slugify, text } from "xload";

const PAGE_SIZE = 50;
const TITLE_MAX = 120;
const BODY_MAX = 12_000;

// Who may do what with a post, in one place. Every query carries these rules.
export const blogPosts = defineTable("blog_posts", {
  columns: {
    slug: text({ max: 80, unique: true }),
    title: text({ max: TITLE_MAX }),
    body: text({ max: BODY_MAX }),
    author_id: author(),
    created_at: created(),
  },
  read: "anyone",
  create: "owner",
  update: "owner",
  delete: "owner",
});

const dateOf = (seconds) => new Date(seconds * 1000).toISOString().slice(0, 10);

async function uniqueSlug(ctx, title) {
  const base = slugify(title).slice(0, 60) || randomToken(4);
  return (await ctx.table(blogPosts).count({ slug: base })) > 0 ? `${base}-${randomToken(3)}` : base;
}

const home = definePage({
  path: "/",
  who: "anyone",
  prerender: false,
  title: (ctx) => ctx.t("posts.title"),
  load: async (ctx) => ({
    posts: await ctx.table(blogPosts).list({ limit: PAGE_SIZE }),
  }),
  render: (ctx) => html`<h1>${ctx.t("posts.title")}</h1>
${ctx.data.posts.length === 0 ? html`<p>${ctx.t("posts.empty")}</p>` : html`<ul class="post-list">
${ctx.data.posts.map((post) => html`<li><a href="/posts/${post.slug}">${post.title}</a> <time datetime="${dateOf(post.created_at)}">${dateOf(post.created_at)}</time></li>`)}
</ul>`}`,
});

const post = definePage({
  path: "/posts/:slug",
  who: "anyone",
  prerender: false,
  title: (ctx) => ctx.data.post.title,
  load: async (ctx) => {
    const [row] = await ctx.table(blogPosts).list({ where: { slug: ctx.params.slug }, limit: 1, can: true });
    return row ? { post: row } : null;
  },
  render: (ctx) => html`<article>
<h1>${ctx.data.post.title}</h1>
<p class="post-date"><time datetime="${dateOf(ctx.data.post.created_at)}">${dateOf(ctx.data.post.created_at)}</time></p>
${renderMarkdown(ctx.data.post.body)}
</article>
${ctx.data.post.can.delete ? html`<button type="button" class="post-delete" data-delete-post="${ctx.data.post.slug}" data-confirm="${ctx.t("posts.confirmDelete")}">${ctx.t("posts.delete")}</button>` : ""}`,
});

const write = definePage({
  path: "/write",
  who: "owner",
  prerender: false,
  title: (ctx) => ctx.t("posts.write"),
  render: (ctx) => html`<h1>${ctx.t("posts.write")}</h1>
<form class="xload-form" data-write-post method="post">
<label>${ctx.t("posts.fieldTitle")} <input name="title" required maxlength="${TITLE_MAX}"></label>
<label>${ctx.t("posts.fieldBody")} <textarea name="body" rows="14" required maxlength="${BODY_MAX}"></textarea></label>
<p class="xload-form-error" role="alert" hidden></p>
<button type="submit">${ctx.t("posts.publish")}</button>
</form>`,
});

export function posts() {
  return definePlugin({
    id: "posts",
    description: "Blog posts in D1, written by the owner",
    requires: ["d1", "sessions", "i18n", "rate-limits"],
    after: ["accounts"],
    tables: [blogPosts],
    client: { scripts: ["/write.js"] },
    hooks: {
      nav(ctx) {
        return ctx.viewer?.role === "owner" ? html`<a href="/write">${ctx.t("posts.write")}</a>` : html``;
      },
    },
    pages: [home, post, write],
    routes(router) {
      router.post("/api/posts", { who: "owner" }, async (ctx) => {
        const { title, body } = await readJson(ctx.request);
        const slug = await uniqueSlug(ctx, String(title ?? ""));
        await ctx.table(blogPosts).create({ slug, title, body });
        return json({ ok: true, slug }, 201);
      });
      router.del("/api/posts/:slug", { who: "owner" }, async (ctx) => {
        const [row] = await ctx.table(blogPosts).list({ where: { slug: ctx.params.slug }, limit: 1 });
        if (!row) throw new HttpError(404, "Couldn't find that post.", { code: "not_found" });
        await ctx.table(blogPosts).remove(row.id);
        return json({ ok: true });
      });
    },
  });
}

// Copyright 2026 ItsWempo
//
// This file is part of Project Xload.
//
// Project Xload is free software: you can redistribute it and/or modify it
// under the terms of the GNU Affero General Public License as published by
// the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.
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
import { HttpError, definePage, definePlugin, html, json, nowSeconds, randomToken, readJson, renderMarkdown, requiredText, slugify } from "xload";
import { currentUser, requireUser } from "xload/plugins/accounts";

const PAGE_SIZE = 50;
const TITLE_MAX = 120;
const BODY_MAX = 12_000;

export const POSTS_MIGRATION = `CREATE TABLE IF NOT EXISTS blog_posts (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  author_id TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS blog_posts_created ON blog_posts (created_at DESC);
`;

const isOwner = (user) => user?.role === "owner";
const dateOf = (seconds) => new Date(seconds * 1000).toISOString().slice(0, 10);

async function uniqueSlug(db, title) {
  const base = slugify(title).slice(0, 60) || randomToken(4);
  const taken = await db.prepare("SELECT 1 FROM blog_posts WHERE slug = ?").bind(base).first();
  return taken ? `${base}-${randomToken(3)}` : base;
}

const home = definePage({
  path: "/",
  prerender: false,
  title: (ctx) => ctx.t("posts.title"),
  load: async (ctx) => ({
    posts: (await ctx.db.prepare(`SELECT slug, title, created_at FROM blog_posts ORDER BY created_at DESC LIMIT ${PAGE_SIZE}`).all()).results,
  }),
  render: (ctx) => html`<h1>${ctx.t("posts.title")}</h1>
${ctx.data.posts.length === 0 ? html`<p>${ctx.t("posts.empty")}</p>` : html`<ul class="post-list">
${ctx.data.posts.map((post) => html`<li><a href="/posts/${post.slug}">${post.title}</a> <time datetime="${dateOf(post.created_at)}">${dateOf(post.created_at)}</time></li>`)}
</ul>`}`,
});

const post = definePage({
  path: "/posts/:slug",
  prerender: false,
  title: (ctx) => ctx.data.post.title,
  load: async (ctx) => {
    const row = await ctx.db.prepare("SELECT slug, title, body, created_at FROM blog_posts WHERE slug = ?").bind(ctx.params.slug).first();
    return row ? { post: row, owner: isOwner(await currentUser(ctx)) } : null;
  },
  render: (ctx) => html`<article>
<h1>${ctx.data.post.title}</h1>
<p class="post-date"><time datetime="${dateOf(ctx.data.post.created_at)}">${dateOf(ctx.data.post.created_at)}</time></p>
${renderMarkdown(ctx.data.post.body)}
</article>
${ctx.data.owner ? html`<button type="button" class="post-delete" data-delete-post="${ctx.data.post.slug}" data-confirm="${ctx.t("posts.confirmDelete")}">${ctx.t("posts.delete")}</button>` : ""}`,
});

const write = definePage({
  path: "/write",
  prerender: false,
  title: (ctx) => ctx.t("posts.write"),
  load: async (ctx) => ({ user: await currentUser(ctx) }),
  render: (ctx) => {
    if (!isOwner(ctx.data.user)) return Response.redirect(new URL("/signin", ctx.url), 303);
    return html`<h1>${ctx.t("posts.write")}</h1>
<form class="xload-form" data-write-post method="post">
<label>${ctx.t("posts.fieldTitle")} <input name="title" required maxlength="${TITLE_MAX}"></label>
<label>${ctx.t("posts.fieldBody")} <textarea name="body" rows="14" required maxlength="${BODY_MAX}"></textarea></label>
<p class="xload-form-error" role="alert" hidden></p>
<button type="submit">${ctx.t("posts.publish")}</button>
</form>`;
  },
});

export function posts() {
  return definePlugin({
    id: "posts",
    description: "Blog posts in D1, written by the owner",
    requires: ["d1", "sessions", "i18n"],
    after: ["accounts"],
    migrations: [{ name: "blog_posts", sql: POSTS_MIGRATION }],
    client: { scripts: ["/write.js"] },
    hooks: {
      async nav(ctx) {
        return isOwner(await currentUser(ctx)) ? html`<a href="/write">${ctx.t("posts.write")}</a>` : html``;
      },
    },
    pages: [home, post, write],
    routes(router) {
      router.post("/api/posts", async (ctx) => {
        const user = await requireUser(ctx, "owner");
        await ctx.rateLimit("write", user.id);
        const body = await readJson(ctx.request);
        const title = requiredText(body.title, "title", TITLE_MAX);
        const text = requiredText(body.body, "body", BODY_MAX);
        const slug = await uniqueSlug(ctx.db, title);
        await ctx.db.prepare("INSERT INTO blog_posts (id, slug, title, body, author_id, created_at) VALUES (?, ?, ?, ?, ?, ?)")
          .bind(randomToken(16), slug, title, text, user.id, nowSeconds()).run();
        return json({ ok: true, slug }, 201);
      });
      router.del("/api/posts/:slug", async (ctx) => {
        const user = await requireUser(ctx, "owner");
        await ctx.rateLimit("write", user.id);
        const result = await ctx.db.prepare("DELETE FROM blog_posts WHERE slug = ?").bind(ctx.params.slug).run();
        if (Number(result.meta?.changes) !== 1) throw new HttpError(404, "Couldn't find that post.", { code: "not_found" });
        return json({ ok: true });
      });
    },
  });
}

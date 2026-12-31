# 9. Content and static sites

## Content collections

Every folder under `content/` is a collection, and every `.md` file in it is
an entry. File names are the slugs (`content/posts/hello-xload.md` →
`hello-xload`).

```md
---
title: Hello, Xload
date: 2026-12-16
tags: [intro]
draft: false
---
Markdown goes **here**.
```

`xload sync` (also run by `dev` and `build`) turns them into
`.xload/content.mjs`, a plain module, because Workers can't read files at
runtime:

```js
import { defineCollections } from "xload";
import generated from "./.xload/content.mjs";

const content = defineCollections(generated);
content.getCollection("posts");          // newest date first, drafts left out
content.getEntry("posts", "hello-xload");  // or null
content.render(entry);                   // html
```

The markdown renderer handles headings, paragraphs, emphasis, links, lists,
quotes and code blocks. Raw HTML in markdown is shown as text, and
`javascript:` links become `#`, so content from anyone is safe to render.

## Prerendering

`xload build` renders every page that can be prerendered into `dist/`:

- pages without params, unless they say `prerender: false`;
- pages with params that have `paths()`, once for each entry it returns.

```js
definePage({
  path: "/posts/:slug",
  who: "anyone",
  paths: () => content.getCollection("posts").map((entry) => ({ slug: entry.slug })),
  load: (ctx) => content.getEntry("posts", ctx.params.slug),
  render: (ctx) => content.render(ctx.data),
});
```

It also copies `public/` and writes `404.html` and `_headers` (security
headers + CSP). The build fails if any page doesn't answer 200, so a broken
page never ships quietly.

## A fully static site

With nothing dynamic, you don't need a Worker at all:

```toml
# wrangler.toml
name = "my-blog"
compatibility_date = "2026-12-08"
[assets]
directory = "dist"
not_found_handling = "404-page"
```

`pnpm build && pnpm wrangler deploy` uploads `dist/` and you're done. See
`templates/static-blog` and `templates/static-site`.

## Mixing both

Static and dynamic pages can live in one app: prerender the content pages,
keep `prerender: false` on the ones that read D1, and deploy as a Worker
(next guide).

Next: [sign-in and security](10-security.md).

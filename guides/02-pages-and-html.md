# 2. Pages and the `html` template

## definePage

```js
import { definePage, html } from "xload";

export const post = definePage({
  path: "/posts/:slug",                          // :name params, *rest for "everything after"
  title: (ctx) => ctx.data.title,                // string or (ctx) => string
  load: async (ctx) => findPost(ctx.params.slug),// null/undefined -> 404
  render: (ctx) => html`<h1>${ctx.data.title}</h1>`,
  head: (ctx) => html`<meta name="description" content="${ctx.data.summary}">`,
  paths: () => [{ slug: "hello" }],              // for prerendering pages with params
  prerender: true,                               // default: true when there are no params or there is paths()
  status: 200,
  layout: undefined,                             // undefined = the app's layout; false = none
});
```

- `load` runs first; whatever it returns is `ctx.data`. Returning `null` makes
  the page a 404, so "not found" is one line.
- `render` returns `html` or a `Response` (to redirect, say:
  `Response.redirect(new URL("/signin", ctx.url), 303)`).
- More specific paths win: `/posts/new` beats `/posts/:slug`, which beats
  `/posts/*rest`. Wrong method → 405 with an `Allow` header. `HEAD` works
  wherever `GET` does.

## The `html` template

`html` is a tagged template that escapes everything you put in it:

```js
const name = `<img src=x onerror=alert(1)>`;
html`<p>Hi ${name}</p>`   // <p>Hi &lt;img src=x onerror=alert(1)&gt;</p>
```

- Nested `html` stays markup, and arrays are joined, so lists are just `.map()`:
  ``html`<ul>${items.map((item) => html`<li>${item}</li>`)}</ul>` ``.
- URL attributes (`href`, `src`, `action`, ...) go through `safeUrl`:
  `javascript:` and friends turn into `#`.
- It **throws** rather than guess when you interpolate somewhere unsafe: into
  an `on*=` handler, into an unquoted attribute (`class=${x}`), or inside a
  `<script>` or `<style>` body. Quote your attributes and put scripts in
  files.
- `raw(string)` marks a string as trusted markup. Use it for markup you wrote
  yourself, never for anything a person typed.
- `jsonScript(id, data)` puts data in a `<script type="application/json">`
  safely, for the browser to read with Frontload's `readJson(id)`.

## Layouts

The default layout gives you `<html lang dir>`, the `<head>` (title, styles,
scripts, the import map, the CSRF meta tag), a header with the site name
plus the plugins' `nav` hook, and `<main>`. Bring your own with
`createApp({ layout })`:

```js
import { html } from "xload";

export async function layout(ctx, { title, head, body }) {
  return html`<!doctype html>
<html lang="${ctx.locale ?? "en"}">
<head><meta charset="utf-8"><title>${title}</title>${await ctx.shell.head()}${head}</head>
<body><nav>${await ctx.hook("nav")}</nav><main>${body}</main>${await ctx.shell.bodyEnd()}</body>
</html>`;
}
```

Keep `ctx.shell.head()` and `ctx.shell.bodyEnd()` in a custom layout: they
carry the import map, the CSRF token, your styles and scripts, and the
plugins' hooks.

## What's on ctx

`ctx.request`, `ctx.url`, `ctx.env`, `ctx.params`, `ctx.data` (from `load`),
`ctx.state` (a per-request scratch object), `ctx.app`, `ctx.waitUntil`, and
`ctx.viewer`, `ctx.table()`, and whatever your modules add (`ctx.session`, `ctx.t`, ...).

Next: [API routes](03-api-routes.md).

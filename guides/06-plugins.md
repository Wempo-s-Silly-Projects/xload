# 6. Plugins: extending the extras

A plugin is a feature: blog posts, sign-in, comments, a guestbook. It adds
pages, API routes, bits of layout, browser scripts, translations, tables
and CSP sources, all switchable as one unit.

## The shape

```js
import { definePlugin, definePage, html, json } from "xload";

export function guestbook() {
  return definePlugin({
    id: "guestbook",
    description: "A guestbook anyone can sign",
    requires: ["d1", "rate-limits"],       // modules it needs
    after: ["accounts"],                    // plugins it builds on (see below)
    tables: [guestbookEntries],              // from defineTable()
    pages: [definePage({ path: "/guestbook", who: "anyone", prerender: false, render: () => html`...` })],
    routes(router) {
      router.post("/api/guestbook", { who: "anyone" }, async (ctx) => { /* ... */ return json({ ok: true }, 201); });
    },
    hooks: {
      nav: () => html`<a href="/guestbook">Guestbook</a>`,
    },
    client: { scripts: ["/_xload/plugins/guestbook/guestbook.js"], styles: [] },
    assets: new URL("./guestbook/", import.meta.url),   // copied to public/_xload/plugins/guestbook/
    messages: { en: { "guestbook.title": "Guestbook" } },
    csp: { "img-src": ["https://avatars.example"] },
  });
}
```

```js
createApp({ modules: [d1(), rateLimits({ bindings: { guestbook: "GB_LIMITER" } })], plugins: [guestbook()] });
```

## What each part does

| Part | What happens |
|---|---|
| `requires` | Module ids. If one is off, the plugin is off. |
| `after` | Plugin ids. **This is a hard dependency:** the plugin loads after them and switches off when they're off. Use it when you call another plugin's code (like `requireUser` from accounts). |
| `pages`, `routes` | Mounted only while the plugin is on. Off means 404, as if it was never there. |
| `hooks` | Named slots in the layout. The default layout has `nav` (in the header), `head` and `body:end`. A hook returns `html` (or `html\`\`` for nothing). Your own layout can call `ctx.hook("anything")`. |
| `client` | Same-site script/style paths added to every page while the plugin is on. |
| `assets` | A folder of browser files that `xload sync` copies to `public/_xload/plugins/<id>/`. |
| `messages` | Translations, merged under the app's own (the app wins). |
| `csp` | Extra CSP sources, only while the plugin is on. |
| `tables` | [Tables](12-build-from-a-sentence.md#tables) with their rules. |
| `migrations` | Plain SQL, written to `migrations/` by `xload sync`. |
| `viewer` | How Xload learns who is signed in. One plugin per app has it; `accounts` does. |

The switch is `PLUGIN_<ID>=off` (`PLUGIN_GUESTBOOK=off`), and the same rules
as modules apply.

## A worked example

[`templates/dynamic-blog/plugins/posts.mjs`](../templates/dynamic-blog/plugins/posts.mjs)
is a whole plugin in about 100 lines: a table, three pages, two routes, a
nav hook and a browser script. The first-party
[`accounts`](../packages/xload/src/plugins/accounts.mjs) plugin is another.

## Rules for plugin authors

- Put who-may-what in the table rules and in `who`, never just in a hidden
  button. Writes are rate limited for you.
- Build markup with `html` and browser DOM with `h()`; never `innerHTML`.
- Put every visible string in `messages` and read it with `ctx.t`.
- Prefix your tables and your `data-` attributes with the plugin id, so two
  plugins never collide.

Next: [translations](07-i18n.md).

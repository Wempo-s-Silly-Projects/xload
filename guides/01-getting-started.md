# 1. Getting started

## What you need

- Node 22.13 or newer (for `xload dev` and tests; the deployed app runs on Workers).
- pnpm.
- A Cloudflare account only when you deploy.

## Make an app

Xload isn't published to npm yet, so you run the command from a clone:

```sh
git clone https://github.com/Wempo-s-Silly-Projects/xload
cd xload && pnpm install
alias xload="node $PWD/packages/xload/bin/xload.mjs"

xload templates                         # static-blog, static-site, dynamic-blog
xload new ../my-site                    # bare minimum
xload new ../my-blog --template static-blog
cd ../my-site && pnpm install && pnpm dev
```

`xload new` links your app to the clone (`"xload": "link:..."`), so editing
the framework shows up in your app straight away.

## The shape of an app

The bare minimum `xload new` writes is four files:

```
app.mjs          your app: pages, routes, modules, plugins
wrangler.toml    the Worker config (name, main = app.mjs, the ASSETS binding)
package.json     scripts: dev, build, sync, deploy
public/          static files, served as-is
```

`app.mjs` exports one thing, the app:

```js
import { createApp, definePage, html } from "xload";

const home = definePage({
  path: "/",
  who: "anyone",
  title: "Home",
  render: () => html`<h1>Hello!</h1>`,
});

export default createApp({ name: "my-site", pages: [home] });
```

`createApp` returns a Workers module (`{ fetch }`), so `wrangler deploy` runs
it as is. There's no compile step: the file you write is the file that runs.

## The commands

| Command | What it does |
|---|---|
| `xload sync` | Turns `content/` markdown into `.xload/content.mjs`, copies Frontload and plugin browser files into `public/_xload/`, writes `migrations/` for your modules and plugins, writes `public/_headers`. |
| `xload dev [--port 8787]` | Runs `sync`, then serves your app from Node with a local SQLite stand-in for D1 (`.xload/dev.sqlite`), env vars from `.dev.vars`, and in-memory rate limiters from `wrangler.toml`. Restart it after editing `app.mjs`. |
| `xload build` | Runs `sync`, then prerenders every prerenderable page into `dist/` (plus `404.html`). |

`xload dev` is close to Workers but it isn't Workers. Before you ship, try
`pnpm wrangler dev` once too.

## createApp options

| Option | Default | What it is |
|---|---|---|
| `name` | `"Xload site"` | Shown in the default layout's header and `<title>`. |
| `pages` | `[]` | `definePage(...)` results. |
| `routes` | `null` | `(router) => { router.get(...) }` for API routes. |
| `modules` | `[]` | Core extensions: `d1()`, `sessions()`, `i18n()`, `rateLimits()`, or your own. |
| `plugins` | `[]` | Extras: `accounts()`, or your own. |
| `layout` | `defaultLayout` | `(ctx, { title, head, body }) => html\`...\``. |
| `styles`, `scripts` | `[]` | Same-site paths added to every page's `<head>` (scripts load as modules). |
| `csp` | `{}` | Extra CSP sources, e.g. `{ "img-src": ["https://images.example"] }`. |
| `storedSwitches` | `null` | `(ctx) => Map(id → boolean)`: on/off switches kept somewhere you choose (a D1 table, say). |
| `assetsBinding` | `"ASSETS"` | The static assets binding name. |

Next: [pages and the `html` template](02-pages-and-html.md).

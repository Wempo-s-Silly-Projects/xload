# Project Xload

A bare-bones web framework for Cloudflare Workers. No starter app, no build
step, no bundler: just small ES modules you can read in one sitting, plus
guides and templates for building whatever you want on top: a static blog, a
docs site, a dynamic blog, a forum, really anything.

Xload is two halves:

| Half | Package | What it does |
|---|---|---|
| **Project Experience** | `@xload/experience` | The server side. Routing, safe `html` templates, JSON APIs, D1 helpers, sessions + CSRF, passwords, markdown, content collections, and the module/plugin system. |
| **Project Frontload** | `@xload/frontload` | The browser side. A same-site `api()` fetch wrapper (CSRF, retries, translated errors), a safe `h()` DOM builder, a client router, islands, i18n. |

The `xload` package glues them together (`createApp`, `definePage`, the
first-party modules and plugins) and ships the `xload` command.

It grew out of [Wempo's Forum](https://github.com/Wempo-s-Silly-Projects/wempos-forum):
Xload is the base, and Wempo's Forum is Xload plus a lot of forum pizazz.

## Who may see what

Every table, page and route says who it's for. Leave one out and the app
doesn't start:

```js
const notes = defineTable("notes", {
  columns: { owner_id: author(), title: text({ max: 120, search: true }) },
  read: "author", create: "member", update: "author", delete: "author",
  api: "/api/notes",
});
```

That's a private notes app with a JSON API. Lists, searches, counts, sorting
and files all follow the rules, because Xload puts them in every query.
`xload check` prints the whole "who may do what" on one page. See
[from one sentence to a safe app](guides/12-build-from-a-sentence.md).

## Modules and plugins

- **Modules extend the core.** They run on every request (middleware) and
  hand out services on `ctx` (`ctx.signIn`, `ctx.t`,
  `ctx.rateLimit`). A module can only depend on other modules.
- **Plugins extend the extras.** They add pages, API routes, layout hooks,
  browser scripts, translations, CSP sources and migrations. A plugin
  `requires` modules and can come `after` other plugins.

Every module and plugin can be switched off with an env var
(`MODULE_SESSIONS=off`, `PLUGIN_POSTS=off`), and anything that depends on it
switches off with it. See [guides/05-modules.md](guides/05-modules.md) and
[guides/06-plugins.md](guides/06-plugins.md).

## Quick start

Xload isn't on npm yet, so you run it from a clone (Node 22.13+ and pnpm):

```sh
git clone https://github.com/Wempo-s-Silly-Projects/xload
cd xload && pnpm install
node packages/xload/bin/xload.mjs templates                 # list templates
node packages/xload/bin/xload.mjs new ../my-site --template static-blog
cd ../my-site && pnpm install && pnpm dev                   # http://localhost:8787
```

Or `xload new ../my-site` with no template for the bare minimum: one page,
one `wrangler.toml`, nothing else.

## Templates

| Template | Kind | What you get |
|---|---|---|
| `static-blog` | static | Markdown posts in `content/posts/`, prerendered to `dist/`, drafts skipped. |
| `static-site` | static | A docs-style site with a sidebar and an interactive island. |
| `dynamic-blog` | full stack | Posts in D1, owner setup + sign in, writing from the browser, rate limits. |
| `full-app` | full stack | A book club: sign-up, staff, covers, reviews, private notes. The one to start from for an app with members. |

## Guides

Start at [guides/README.md](guides/README.md).

## Rules of the house

- Vanilla ES modules, no bundler, no build step for your code.
- No `innerHTML`, ever. Server HTML goes through the escaping `html`
  template; browser DOM goes through `h()` / `textContent`.
- Same-site only: the CSP is strict by default, and the one inline script
  (the import map) is allowed by its hash.
- Cloudflare Workers + D1 (+ static assets). pnpm, not npm.

## Tests

```sh
pnpm check     # license headers + the whole node:test suite
```

## License

Xload itself is AGPL-3.0-or-later, see [LICENSE.txt](LICENSE.txt). **Apps you
make with it can have any license you like**, see
[LICENSE-APPS.md](LICENSE-APPS.md). Every source file of Xload carries the
notice; `pnpm headers` adds it to new files.

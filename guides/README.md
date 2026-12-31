# Xload guides

Xload gives you no starter app on purpose. These guides walk through every
piece so you can build what you actually want. Read them in order the first
time; after that they're a reference.

1. [Getting started](01-getting-started.md): install, `xload new`, the shape of an app.
2. [Pages and the `html` template](02-pages-and-html.md): routing, `definePage`, layouts, escaping.
3. [API routes](03-api-routes.md): JSON endpoints, errors, reading bodies, rate limits.
4. [D1 and migrations](04-d1-and-migrations.md): tables, writing migrations, local vs remote.
5. [Modules](05-modules.md): extending the core (middleware + services).
6. [Plugins](06-plugins.md): extending the extras (pages, routes, hooks, browser files).
7. [Translations](07-i18n.md): `ctx.t`, plurals, locale detection, plugin messages.
8. [The browser side](08-browser.md): Frontload's `api()`, `h()`, islands, the client router.
9. [Content and static sites](09-content-and-static.md): markdown collections, prerendering.
10. [Sign-in and security](10-security.md): accounts, sessions, CSRF, the CSP.
11. [Deploying](11-deploy.md): static assets only, or a full Worker with D1.
12. [From one sentence to a safe app](12-build-from-a-sentence.md): tables, rules, files, counts, sharing. Start here for an app with accounts.

Templates to copy from live in [`templates/`](../templates/): `static-blog`,
`static-site` and `dynamic-blog`.

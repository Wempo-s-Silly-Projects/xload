# Project Xload: rules for AI agents

People: read [CONTRIBUTING.md](CONTRIBUTING.md) instead. This page is for
coding agents working in this repo.

## Layout

| Path | What's there |
|---|---|
| `packages/experience/src/` | Project Experience, the server core: `http`, `html`, `rules`, `tables`, `files`, `router`, `db`, `session`, `passwords`, `crypto`, `cookies`, `markdown`, `content`, `extensions`. |
| `packages/frontload/src/` | Project Frontload, the browser side: `api`, `dom`, `forms`, `router`, `islands`, `i18n`, `pattern`. Runs unbundled in browsers; no Node APIs. |
| `packages/xload/src/` | The glue: `app.mjs` (createApp), `page.mjs`, `layout.mjs`, `modules.mjs`, `plugins/`, and the CLI in `cli/` (`bin/xload.mjs`). |
| `templates/` | Starter apps people copy with `xload new --template`. Each one is a full example. |
| `guides/` | The docs. Update them in the same change as any behaviour they describe. |
| `tests/` | `node:test` suite. `tests/app.test.mjs` drives the dynamic-blog template end to end. |
| `scripts/license-headers.mjs` | Adds/checks the license header. |

## Rules

- **pnpm only** (never npm/npx). Node 22.13+.
- **Vanilla ES modules, no bundler, no build step**, no client-side packages.
  Workspace packages have no external runtime dependencies; keep it that way
  unless there's a very good reason.
- **No `innerHTML`** (or `outerHTML`, `insertAdjacentHTML`,
  `document.write`). Server markup goes through `html`; browser DOM through
  `h()`/`textContent`.
- **AGPL-3.0-or-later.** Every `.js`/`.mjs`/`.css` file starts with the
  license notice + SPDX lines; `pnpm headers` adds it,
  `tests/license-headers.test.mjs` enforces it. Third-party code must be
  AGPL-compatible.
- **Secrets** never go in files you commit. `.dev.vars`, `.env` and `.env.*`
  are git-ignored. Templates ship only `.dev.vars.example` with placeholders.
- **Nothing is open by default.** Every table, route and page says who it's for
  or `createApp()` throws. Rules live in `rules.mjs` (rule to SQL) and
  `tables.mjs`; a hole found in an app becomes a test in
  `tests/rules.test.mjs` first, then a fix there.
- **Security defaults stay on:** CSP without `'unsafe-inline'`, same-site
  `api()`, CSRF on writes, bound SQL parameters, rate limits that fail
  closed. Don't weaken one to make a test pass.
- **Modules vs plugins:** a module never depends on a plugin. `after` is a
  hard dependency. Keep that split; it's the point of the design.
- **Free-software browsers only** for browser testing (Playwright with
  Firefox, Chromium or WebKit).
- Commits: `type: description` (feat, fix, refactor, docs, test, chore,
  perf, ci).

## Before you finish

1. `pnpm check` is green (license headers + tests).
2. Guides and templates match the behaviour you changed.
3. New files have the header.

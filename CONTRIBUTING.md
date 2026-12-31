# Contributing to Project Xload

Hey, thanks for looking! Xload is small on purpose, so the best
contributions keep it that way.

## Setup

```sh
git clone https://github.com/Wempo-s-Silly-Projects/xload
cd xload
pnpm install
pnpm check        # license headers + tests
```

You need Node 22.13+ and pnpm. No Cloudflare account is needed for any of
the tests.

## What makes a good change

- It fixes a bug, closes a security gap, or makes something people build
  with Xload simpler.
- It comes with a test (`tests/*.test.mjs`, plain `node:test`).
- It updates the guide that describes it.
- It doesn't add a dependency or a build step. If you think it really needs
  one, open a discussion first.

New features usually belong in a **plugin** (or a **module**, if it's core
plumbing) rather than in the framework itself. See
[guides/06-plugins.md](guides/06-plugins.md).

## Code style

- Vanilla ES modules, two-space indent, double quotes, semicolons.
- Every `.js`/`.mjs`/`.css` file starts with the AGPL notice; run
  `pnpm headers` to add it.
- No `innerHTML`, ever. Use `html` on the server and `h()` in the browser.
- Comments say *why*, not *what*.

## License

By contributing you agree that your contribution is licensed under
AGPL-3.0-or-later with the permission in [LICENSE-APPS.md](LICENSE-APPS.md),
like the rest of the project.

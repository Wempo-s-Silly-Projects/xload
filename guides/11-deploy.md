# 11. Deploying to Cloudflare

## Static sites (no Worker)

```sh
pnpm build                 # xload build -> dist/
pnpm wrangler deploy       # wrangler.toml: [assets] directory = "dist"
```

## Full-stack apps (Worker + D1)

One time:

```sh
pnpm wrangler d1 create my-app                    # put the database_id in wrangler.toml
pnpm wrangler secret put PASSWORD_PEPPER          # if you use accounts (stdin)
pnpm wrangler secret put SETUP_SECRET
```

Every release:

```sh
pnpm sync                                         # migrations/, public/_xload/, _headers
pnpm wrangler d1 migrations apply DB --remote     # new tables before new code
pnpm wrangler deploy
```

The dynamic-blog template's `wrangler.toml` is a good starting point:
`main = "app.mjs"`, `[assets] directory = "public"` with
`run_worker_first = true` (so your routes win over files), the D1 binding,
and `[[ratelimits]]` blocks with unique `namespace_id`s.

## Before you ship

- `pnpm wrangler dev` once, to try the real Workers runtime locally.
- Every rate-limit binding your `rateLimits({ bindings })` names exists in
  `wrangler.toml` (a missing one answers 503).
- Run migrations before the deploy, and check them by name in
  `d1_migrations`.
- Once the owner account exists, delete `SETUP_SECRET`
  (`pnpm wrangler secret delete SETUP_SECRET`). `/setup` is already closed,
  but there's no reason to keep the secret around.

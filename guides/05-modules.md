# 5. Modules: extending the core

A module is core plumbing that pages and plugins build on: a database
handle, sessions, translations, rate limits. It runs on every request.

## The built-in ones

| Module | id | Gives you |
|---|---|---|
| `d1({ binding })` | `d1` | `ctx.db` (closed in pages and routes; see [tables](04-d1-and-migrations.md)) |
| `sessions(options)` | `sessions` (needs `d1`) | `ctx.session` (`{ userId, csrf }` or null), `ctx.signIn(userId)`, `ctx.signOut()`; checks CSRF on every write |
| `i18n({ locales, messages, fallback })` | `i18n` | `ctx.locale`, `ctx.t`, `ctx.tn` |
| `rateLimits({ bindings })` | `rate-limits` | `ctx.rateLimit(scope, actor)` |

Order in `modules: [...]` doesn't matter: Xload sorts them by dependency.

## Write your own

```js
import { HttpError, defineModule } from "xload";

export function maintenance() {
  return defineModule({
    id: "maintenance",                     // lower-case letters, digits, -
    description: "Read-only mode while MAINTENANCE=on",
    deps: [],                              // other module ids only
    default: "on",                         // or "off": then it needs a stored switch to run
    setupDone: (env) => true,              // false = off until its config exists
    services: {
      readOnly: (ctx) => ctx.env.MAINTENANCE === "on",   // becomes ctx.readOnly (computed once, lazily)
    },
    async middleware(ctx, next) {
      if (ctx.readOnly && ctx.request.method !== "GET" && ctx.request.method !== "HEAD") {
        throw new HttpError(503, "We're tidying up, back in a bit!", { code: "maintenance" });
      }
      return next();
    },
    migrations: [],                        // { name, sql } if you need tables
  });
}
```

- **Services** are factories `(ctx) => value`. Each becomes a lazy `ctx`
  property, so a service nobody touches costs nothing. Service names can't
  shadow Xload's own ctx fields.
- **Middleware** is `(ctx, next) => Response`. Call `next()` to carry on,
  or return early (throw an `HttpError` to refuse a request). It gets the open
  `ctx.db` and `ctx.env`, because modules are core plumbing.
- **Dependencies:** a module may only depend on modules. The core never
  needs the extras; that's the whole point of the split.

## Switching things off

Each module has an env switch named after its id: `MODULE_SESSIONS=off`,
`MODULE_RATE_LIMITS=off`. In order, an extension is:

1. off if its env var says `off`;
2. off if `setupDone(env)` is false (its config isn't there yet);
3. whatever the stored switch says (`createApp({ storedSwitches })`);
4. its `default`;
5. and off if anything it depends on is off.

Turning off a module also turns off every plugin that needs it. That's how
you can deploy a half-configured app safely: it simply does less.

Next: [plugins](06-plugins.md).

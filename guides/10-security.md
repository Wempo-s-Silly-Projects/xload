# 10. Sign-in and security

## Accounts

```js
import { createApp, d1, sessions, rateLimits } from "xload";
import { accounts, currentUser, requireUser } from "xload/plugins/accounts";

createApp({
  modules: [d1(), sessions(), rateLimits({ bindings: { signin: "SIGNIN_LIMITER" } })],
  plugins: [accounts()],
});
```

It needs two secrets, each 32+ random characters:

```sh
pnpm wrangler secret put PASSWORD_PEPPER   # paste on stdin; never in a file you commit
pnpm wrangler secret put SETUP_SECRET
```

Then open `/setup` once, enter the setup secret and create the **owner**
account. After the first account exists, `/setup` is a 404 for good, even if
two people race it. For `xload dev`, put both values in `.dev.vars` (copy
`.dev.vars.example`), which is git-ignored.

In your code:

```js
const user = await currentUser(ctx);           // { id, username, role } or null
const owner = await requireUser(ctx, "owner"); // or a 401/403
```

What it does for you:

- Passwords are 12–128 characters, hashed with an HMAC pepper and then PBKDF2
  (SHA-512, 100k rounds) with a per-user salt.
- A wrong username takes as long as a wrong password, and both get the same
  message, so nobody can probe for usernames.
- If you add the `rate-limits` module with a `signin` binding, sign-in
  attempts are rate limited.

## Sessions and CSRF

The `sessions` module keeps sessions in D1 (`xload_sessions`). It stores
only a SHA-256 of the token, never the token itself. The cookie is
`__Host-xload-session`: HttpOnly, Secure, SameSite=Lax and host-only.

On every non-GET request it checks that the `Origin` is your own site and,
for signed-in requests, that the `X-CSRF-Token` header matches the session
(compared in constant time). Frontload's `api()` sends that header for you
from the page's `<meta name="csrf-token">`.

## The CSP and other headers

Every response gets:

- `Content-Security-Policy: default-src 'self'; script-src 'self' 'sha256-<import map>'; ... frame-ancestors 'none'`
- `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`,
  `Referrer-Policy`, `Permissions-Policy`, `Strict-Transport-Security`,
  `Cross-Origin-Opener-Policy`, `Cross-Origin-Resource-Policy`.

There's no `'unsafe-inline'`. The one inline script, the import map, is
allowed by its hash. Need another origin (an image host, say)? Add it with
`createApp({ csp })` or a plugin's `csp`, and keep the list short.

## The checklist

- Escape on output: `html` on the server, `h()`/`textContent` in the browser.
- Bind every SQL value (`?` + `.bind()`).
- Check permissions on the server for every write.
- Rate-limit writes and sign-in.
- Secrets only through `wrangler secret put` (stdin) and `.dev.vars`. Never
  commit them, never print them.

Next: [deploying](11-deploy.md).

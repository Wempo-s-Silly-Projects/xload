# 3. API routes

```js
import { HttpError, createApp, json, readJson, requiredText } from "xload";

export default createApp({
  routes(router) {
    router.get("/api/hello/:name", { who: "anyone" }, (ctx) => json({ hello: ctx.params.name }));
    router.post("/api/notes", { who: "member" }, async (ctx) => {
      const body = await readJson(ctx.request);          // size-capped, JSON only, no __proto__
      const text = requiredText(body.text, "text", 500); // trimmed, 1..500 chars, or a 400
      if (text === "nope") throw new HttpError(422, "Not that one.", { code: "nope" });
      return json({ ok: true }, 201);
    });
  },
});
```

The router has `get`, `post`, `put`, `patch`, `delete` (also `del`),
`options` and `all`. A handler gets `ctx` and returns a `Response`.

## Who may use it

Every route says `who`: `"anyone"`, `"member"`, `"staff"` or `"owner"`. An
app with a route that doesn't say so refuses to start, and lists every one
that's missing. Guests get 401, the wrong role gets 403, before your handler
runs. Rules about single rows ("only the author") live on the
[table](12-build-from-a-sentence.md#tables).

The other things a route can say: `limit: "scope"` (another rate limit than
`write`; `limit: false` for none) and `bypassRules: "why"` (raw SQL).

## Errors

Throw `HttpError(status, message, { code, headers, payload })`. Anything
under `/api/`, or asked for with `Accept: application/json`, gets a JSON
reply: `{ "error": message, "code": code }`. Pages get the layout's error
page instead. Any other thrown error becomes a generic 500
(`internal_error`) and the details only go to the log, never to the browser.

Give every error a `code`. Frontload's `api()` turns `code` into a
translation key (`bad_credentials` → `errors.badCredentials`), so the browser
can show it in the reader's language.

## Rate limits

Every route that changes things (POST, PUT, PATCH, DELETE) uses the `write`
limit by itself, per person, or per address for guests. Set up the
`rateLimits` module with Workers rate-limit bindings:

```toml
# wrangler.toml
[[ratelimits]]
name = "WRITE_LIMITER"
namespace_id = "1002"
  [ratelimits.simple]
  limit = 20
  period = 60
```

```js
rateLimits({ bindings: { write: "WRITE_LIMITER" } })
// a second one in a handler, if you need it:
await ctx.rateLimit("write", ctx.viewer.id);   // 429 when over; 503 if the binding is missing
```

A missing binding fails closed (503) on purpose: a typo shouldn't quietly
turn your limits off. `xload dev` reads the `[[ratelimits]]` blocks and
fakes them in memory.

## Responses

`json(data, status, headers)`, `htmlResponse(body, status, headers)` and
`redirect(location, status)` (same-site paths only). Every response gets the
security headers and the CSP on the way out, so you don't add them yourself.

Next: [D1 and migrations](04-d1-and-migrations.md).

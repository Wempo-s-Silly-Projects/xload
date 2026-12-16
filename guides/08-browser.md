# 8. The browser side (Project Frontload)

Pages ship no JavaScript unless you ask for it. When you do, every page
already has an import map that points the bare name `frontload` at
`/_xload/frontload/` (copied there by `xload sync`), so browser code
just says:

```js
import { api, h, mount, hydrateIslands } from "frontload";
```

Add your script with `createApp({ scripts: ["/main.js"] })` or a plugin's
`client.scripts`. They load as modules, so they're deferred automatically.

## api(): every request goes through here

```js
const { slug } = await api("/api/posts", { method: "POST", body: { title, body } });
```

- Same-site only: anything else throws before a request leaves the page.
- Adds the CSRF token (from the `<meta name="csrf-token">` tag) and JSON
  headers.
- Retries GETs and idempotent writes (`idempotencyKey`) on network errors and
  5xx, a couple of times with backoff.
- On an error, it throws an `Error` whose message is already translated from
  the server's `code`.

Don't call `fetch` yourself in app code; one network path is easier to keep
safe.

## h(): building DOM without innerHTML

```js
const button = h("button", { type: "button", class: ["btn", active && "on"], on: { click: save } }, "Save");
mount(document.querySelector("#here"), button);
```

- Children are text unless they're nodes: strings are never parsed as HTML.
- `innerHTML`/`outerHTML` props, `on*=` attributes and `<script>` elements
  throw. Use `on: { click }` for events.
- `href`/`src` go through `safeUrl`, `data: { postId }` becomes
  `data-post-id`, and `aria: { label }` becomes `aria-label`.

## Islands

Render a placeholder on the server, then hydrate it in the browser only when
it's needed:

```js
// server (a page)
import { island } from "xload";
html`${island("counter", { start: 3 }, html`<p>Count: 3</p>`, { load: "visible" })}`
```

```js
// public/main.js
import { hydrateIslands } from "frontload";
hydrateIslands({ counter: () => import("/islands/counter.js") });

// public/islands/counter.js
export default function counter(element, props) { /* build with h(), mount() */ }
```

`load` is `visible` (when it scrolls into view), `idle` or `now`. The
fallback markup is what people see before (or without) JavaScript, so make it
useful. See `templates/static-site`.

## The client router (optional)

`createRouter(table)` gives you `navigate`, `href` and link interception
(`<a data-link>`) for single-page-style apps. Most Xload sites don't need it:
server-rendered pages are fast already.

Next: [content and static sites](09-content-and-static.md).

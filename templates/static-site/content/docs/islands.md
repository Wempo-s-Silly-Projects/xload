---
title: Islands
order: 2
---
# Islands

Most of a page should be plain HTML. When one part needs to be interactive,
make it an island: the server renders a fallback, and the browser loads that
island's code only when it scrolls into view.

```js
island("counter", { start: 3 }, html`<p>Count: 3</p>`)
```

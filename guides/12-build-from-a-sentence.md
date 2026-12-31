# 12. From one sentence to a safe app

This page is for whoever turns a request ("a book club where members keep
private notes") into an app, person or AI. It's everything you need for most
apps. A whole example is in
[`templates/full-app/app.mjs`](../templates/full-app/app.mjs), about 110 lines.

## The steps

1. `xload new my-app --template full-app`, then replace the tables and pages.
2. For every kind of thing in the request, write a table and answer four
   questions: who may **read** a row, **create** one, **update** it, **delete** it?
3. Write pages (and routes, only where the built-in API doesn't fit).
4. `xload sync` writes the migrations. Changed a table before anyone used the
   app? Delete its file in `migrations/` and sync again. `xload check` prints who may do what:
   read it next to the request.

The app doesn't start while a table, page or route hasn't said who it's for.

## Tables

```js
const recipes = defineTable("recipes", {
  columns: {
    cook_id: author(),                            // whoever made the row; Xload fills it in
    title: text({ max: 120 }),
    published: flag({ write: "staff" }),          // only staff can set it
    phone: text({ read: ["author", "staff"] }),   // others get null
    photo: file({ optional: true }),
    created_at: created(),
  },
  read: [when({ published: true }), "author", "staff"],
  create: "member", update: ["author", "staff"], delete: "author",
  api: "/api/recipes",
});
```

Every table has a text `id`. Column names are the field names in the API, so
use the ones the request uses, camelCase too (`petId`, `dueDate`). Everything
comes from one import:

```js
import { accounts } from "xload/plugins/accounts";
import { HttpError, author, createApp, d1, defineTable, definePage, html, json, rateLimits, readJson, sessions, text } from "xload";

export default createApp({
  name: "Recipes",
  modules: [d1(), sessions(), rateLimits({ bindings: { signin: "SIGNIN_LIMITER", write: "WRITE_LIMITER" } })],
  plugins: [accounts({ signup: true })],
  tables: [recipes], pages: [home, recipePage],
  routes(router) { /* only what the tables' own API can't do */ },
});
```

**Column types:** `text({ max, min })`, `link()`, `email({ read })`,
`day()` ("2027-03-09"), `time()` ("07:30"), `oneOf(["open", "done"])`, `integer({ min, max })`,
`number({ min, max })`, `flag()` (false unless set), `steps()` (a status), `ref("table")`,
`person()` (someone else), `author()`, `created()`, `updated()`, `countOf()`, `roomLeft()`,
`file({ types, maxBytes })` (png, jpeg, gif, webp, pdf; up to 1.8 MB, in D1).
All take `{ optional, default, unique, read, write }`. **A column is required
unless it says `optional: true` or has a `default`**, so something filled in
later (a grade, a staff remark) needs `optional: true`. A column's `read` and
`write` are extra rules on top of the table's.

**People as usernames:** `author({ username: true })` and
`person({ username: true })` speak usernames in the API, in `list`, in `where`
and when writing: `{ opponent: "bob" }` goes in, `"opponent": "bob"` comes out,
and an unknown name is a 400. Rules work the same. Without it the value is the
person's id, with the username beside it as `<column>_name`.

**A count in every row:** `loanCount: countOf("loans", "toolId")`, or
`countOf("loans", "toolId", { status: "out" })`, is how many rows over there
point at this one. Nothing is stored, and it sorts and filters like any number. The
other table has to allow it: `tally: { who: "anyone", by: ["toolId", "status"] }`.
To hide the number from some people: `countOf("claims", "giftId", {}, { read: among(...) })`.

**Rules:**

| Rule | Who |
|---|---|
| `"anyone"` `"member"` `"staff"` `"owner"` | everybody, signed in, staff and the owner, the site's owner |
| `"author"` | the person in the `author()` column |
| `personIn("to_id")` | the person in a `person()` column |
| `when({ published: true }, rule)` | that rule, for rows with these values (no rule = anyone) |
| `inherit("list_id", "update")` | whoever may do that to the row `list_id` points at |
| `among("list_people", { person: "person_id", match: { list_id: "id" }, where: { role: "editor" } })` | people listed in another table (`match` is their column: this table's column) |
| `parentIs("story_id", { status: "live" })` | anyone, but only while the row it points at has these values |
| `[a, b]` | either |
| `every(a, b)` | both |
| `"nobody"` | no one |

A value can be a list, here and in `room` and `countOf`: `when({ status: ["open", "late"] })`.
Staff rules include the owner. There's no "everyone except": for "not on your
own post", write the route yourself (your route wins over the built-in one
with the same path) and end it in `ctx.table(...).create(...)`, so the rules still hold.

**What you get for free:**

- A row is never more visible than the row its `ref()` points at, and nobody
  can attach something to a row they can't see. If a child really should
  outlive its parent's visibility, say so: `ref("shops", { standsAlone: "receipts stay after the shop closes" })`.
- Deleting a row deletes the rows under it. An `optional` ref is emptied instead,
  or say `whenGone: "delete"`; you have to choose when the parent isn't public.
- `update` and `delete` also need `read`. Only taking back your own row works
  without it, when the delete rule has `"author"`.
- Changing a `ref()` or `person()` needs the `create` rule for the new place or
  person too, and after it the row must still be yours to update. An approval
  or a pin only somebody else may give doesn't move along to another parent (403).

**A status** (asked, lent, back; draft, open; waiting, approved) is `steps()`:
where it starts, and every way it can move.

```js
status: steps("asked", {
  lend:  { from: "asked", to: "lent", who: "staff" },
  back:  { from: "lent", to: "back", who: "staff" },
  grade: { from: ["asked", "back"], to: "graded", who: inherit("task_id", "update"), needs: ["grade"], takes: ["remark"] },
})
```

- With `api: "/api/loans"` you get `POST /api/loans/:id/lend` and so on, so
  don't write those routes. In your own code: `await ctx.table(loans).step(id, "lend")`.
- `who` is any rule from the table above, and is separate from the table's
  `update`. The person must also be able to read the row (else 404). From the wrong status it's a 409.
- `needs` and `takes` are the fields sent along (must, may). They're usually
  `optional: true` with `write: "staff"` or so, to keep them out of a plain PATCH.
- Nobody can set a `steps()` column directly: not when making a row, not with PATCH.
- "Only while it's still asked": `update: when({ status: "asked" }, "author")`.

An on/off or a choice that matters (`flag()` or `oneOf()` called status, open,
approved, published ...) has to say who sets it: `flag({ write: "staff" })`. `oneOf` can say it per
value: `write: { draft: "author", live: "staff" }`.

**Sharing with chosen people** takes a second table:

```js
const lists = defineTable("lists", {
  columns: { owner_id: author(), name: text() },
  read: ["author", among("list_people", { person: "person_id", match: { list_id: "id" } })],
  create: "member", update: "author", delete: "author",
});
const listPeople = defineTable("list_people", {
  columns: { list_id: ref("lists"), person_id: person(), role: oneOf(["viewer", "editor"], { default: "viewer" }) },
  read: inherit("list_id"), create: inherit("list_id", "update"), update: inherit("list_id", "update"),
  delete: [inherit("list_id", "update"), personIn("person_id")],   // or leave by yourself
  unique: [["list_id", "person_id"]],
});
```

**Counts without names** ("12 people are coming", "seat 4 is taken"):

```js
tally: { who: "anyone", by: ["event_id"] }        // in the table
await ctx.table(guests).tally({ event_id: id });  // a number
await ctx.table(votes).tally({ poll_id: id }, "choice");  // { yes: 12, no: 3 }
```

`by` names every column used in a question, in the filter as well as after it.
`unique: [["event_id", "slot"]]` makes double bookings impossible (409). Only
among some rows: `unique: [{ columns: ["class_id", "member"], where: { status: "coming" } }]`.

**Only so many places:** `room` counts and writes in one step, so two people
can't both get the last one (409). `places` is a number or an `integer()`
column of the row it points at, which then can't drop below what's taken:

```js
room: { in: "slot_id", places: "places", where: { status: "booked" } }   // where is optional
```

`placesLeft: roomLeft("bookings")` in the slots table shows what's left. It's
a count, so bookings needs `tally: { who: "anyone", by: ["slot_id", "status"] }`.

## Reading and changing rows

`ctx.table(recipes)` works for the person making the request. You never add
"is it theirs?" checks yourself:

```js
const rows = ctx.table(recipes);
await rows.list({ where: { published: true }, search: "soup", order: ["-created_at", "title"], limit: 20, page: 2 });
await rows.get(id);                    // null when it's not there or not theirs to see
await rows.count({ published: true });
await rows.sum("cents", { pot_id: id });      // a number; sum("cents", {}, "pot_id") gives { [pot_id]: number }
const id = await rows.create({ title: "Soup" });
await rows.update(id, { title: "Better soup" });
await rows.remove(id);
```

- `where` values: a value, a list (any of), `null`, or `above(5)`,
  `atLeast(5)`, `below(5)`, `atMost(5)`, `not("x")`.
- `list` and `get` also take `names: true` (adds `cook_id_name`, the username)
  and `can: true` (adds `can: { update, delete }`, for showing buttons). `list` also takes
  `only: ["title"]` for just some columns; it returns at most 100 rows a page.
- Writes check every value and answer 400, 401, 403, 404 or 409 by themselves.
- `ctx.viewer` is `{ id, username, role }` or null.
  `await ctx.findPerson("ann")` gives `{ id, username }` or null.

## The built-in API

`api: "/api/recipes"` adds these, with the same rules:

| | |
|---|---|
| `GET /api/recipes` | `{ items, total }`; `?page=2&limit=20&sort=-created_at&q=soup&published=true`, newest first without `sort` |
| `GET /api/recipes/:id` | `{ item }` |
| `POST /api/recipes` | 201 `{ id }`; JSON or `multipart/form-data` |
| `PATCH /api/recipes/:id` | `{ ok: true }` |
| `DELETE /api/recipes/:id` | `{ ok: true }` |

`q` looks through every `text()` column this person may read. Mark some with
`search: true` to search only those, or one with `search: false` to skip it.
`total=0` leaves out the total and saves a count.

**One list inside another:** `api: ["/api/posts", "/api/clubs/:club_id/posts"]`
adds `GET` (the list) and `POST` for one club's posts, nothing else (`club_id` is the `ref()` column
here), with the same search, sorting and total.

Use this API whenever it fits, and write routes only for actions (lend, accept,
publish). A list of your own loses the filters, sorting, search and total.

File columns come back as a path (`/files/recipes/<id>/photo?v=...`) that only
answers people who may see the row; `/api/recipes/<id>/photo` is the same file.

## Pages and forms

```js
definePage({ path: "/recipes/:id", who: "anyone", title: ..., load: async (ctx) => ..., render: (ctx) => html`...` })
```

`load` returning null is a 404. `html` escapes every value. Forms and buttons
need no script of your own:

```js
html`<form data-api="/api/recipes" data-then="/recipes/{id}">
  <input name="title" required> <p role="alert" hidden></p> <button>Save</button></form>
<button data-api="/api/recipes/${id}" data-method="DELETE" data-confirm="Really delete?" data-then="/">Delete</button>`
```

## Your own routes

```js
// an option of createApp({ ... })
routes(router) {
  router.post("/api/recipes/:id/publish", { who: "staff" }, async (ctx) => {
    await ctx.table(recipes).update(ctx.params.id, { published: true });
    return json({ ok: true });
  });
}
```

Use `readJson(ctx.request)` or `readForm(ctx.request)` (JSON or a form with
files) for the body (up to 16 KB of JSON; `readJson(ctx.request, 200_000)` for more), `throw new HttpError(409, "Full!")` to refuse. Routes
that change things are rate limited (`WRITE_LIMITER`) by themselves; a GET
can't change data.

## The way out

Raw SQL (`ctx.db`) is closed. A route that truly needs it, or that has to act
as the app and not as the visitor, says why:

```js
router.post("/api/orders/:id/paid", { who: "staff", bypassRules: "payment status is set by the shop, not the buyer" }, async (ctx) => {
  await ctx.tableAsApp(orders).update(ctx.params.id, { paid: true });
  ...
});
```

There the rules are off, so you check everything yourself. `xload check`
lists every such route. Most apps have none.

## Accounts

`accounts({ signup: true })` gives `/signup`, `/signin`, `/setup` (once, for
the owner, with `SETUP_SECRET`) and:

| | |
|---|---|
| `POST /api/accounts/signup`, `/signin` | `{ username, password }`, 201 / 200 |
| `POST /api/accounts/setup` | `{ secret, username, password }`, 201 |
| `POST /api/accounts/signout` | |
| `GET /api/accounts/me` | `{ user: { id, username, role } }` or `{ user: null }` |
| `POST /api/accounts/role` | owner only: `{ username, role: "member" or "staff" }` |
| `POST /api/accounts/password` | `{ current, password }`; ends other sessions |

A profile for everyone: `accounts({ signup: true, profile: "profiles" })` gives
each new account a row in your `profiles` table. It needs an `author()` column,
every other column optional or with a default, and can say `create: "nobody"`.

## Up to the app's owner

Xload starts out small: it fits Cloudflare's free plan and loads nothing from
other sites. Those are starting settings, not rules. The owner can use a paid
plan, other bindings (R2, KV, queues; see [modules](05-modules.md)), statistics
or ads, and picks the app's license: any, open or not ([LICENSE-APPS.md](../LICENSE-APPS.md)).
Don't add one unasked,
and leave the notice at the top of our templates out of your files. If they ask for it, add it, without a lecture:

```js
createApp({
  scripts: ["https://stats.example/count.js"],
  csp: { "script-src": ["https://stats.example"], "connect-src": ["https://stats.example"] },
  ...
});
```

The rules about who may read and change what always stay on.

## What Xload can't check for you

- Whether a rule matches the request. `read: "anyone"` on a diary is a
  wrong answer, not a missing one. Read `xload check`.
- Routes with `bypassRules`, your own modules, and other bindings you add (R2, KV).
- Numbers that must add up across rows (stock, balances): use `unique`, `room` or a
  `bypassRules` route with one SQL statement.
- Photos keep the place they were taken if the phone wrote it into the file.
- `among()` over a table where any member may add rows lets people in by
  themselves. Xload refuses that unless the table says `openJoin: "why that's fine"`,
  for example because its `author()` is the very person who gets access.

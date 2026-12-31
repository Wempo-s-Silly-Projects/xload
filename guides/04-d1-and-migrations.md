# 4. D1 and migrations

## Wire it up

```toml
# wrangler.toml
[[d1_databases]]
binding = "DB"
database_name = "my-app"
database_id = "..."            # from: pnpm wrangler d1 create my-app
migrations_dir = "migrations"
```

```js
import { createApp, d1 } from "xload";
export default createApp({ modules: [d1(), ...], tables: [notes] });
```

`d1()` switches itself off (with every module and plugin that depends on it)
when the binding isn't there, rather than crashing on the first query.

## Tables

Describe tables with `defineTable()` and use them through `ctx.table()`.
Each one says who may read, create, update and delete its rows, or the app
doesn't start. The whole story is in
[from one sentence to a safe app](12-build-from-a-sentence.md).

`ctx.db`, the plain D1 binding, is closed in pages and routes, because raw SQL
skips those rules. A route opens it with `bypassRules: "the reason"`. There,
always use `?` placeholders and `.bind()`; never build SQL out of strings a
person typed. Your own modules get the open one: they're core plumbing.

## Migrations

`xload sync` compares `defineTable()` with the migrations you already have and
writes one file with what's new: a `CREATE TABLE`, or an `ALTER TABLE ... ADD
COLUMN` (the new column must be optional or have a default). Renaming,
dropping or changing a column you write by hand.

Modules and plugins can also carry plain SQL:

```js
definePlugin({ id: "posts", migrations: [{ name: "posts", sql: "CREATE TABLE IF NOT EXISTS posts (...)" }] });
```

`xload sync` writes each one into `migrations/` as
`NNNN_xload-<owner>-<name>.sql`, numbered after the files already there. It
never edits a file that exists, so a migration you've shipped stays exactly
as it was. Your own migrations go in the same folder, numbered by hand.

- **Locally:** `xload dev` applies new migrations to `.xload/dev.sqlite`
  every time it starts.
- **Remotely:** `pnpm wrangler d1 migrations apply DB --remote`. Check
  `d1_migrations` before and after, by name, and do it before you deploy
  code that needs the new tables.

Changing a table later means a new migration (`ALTER TABLE ...`), never an
edit to an old one.

Next: [modules](05-modules.md).

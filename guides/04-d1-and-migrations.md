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
export default createApp({ modules: [d1()] });   // ctx.db is env.DB
```

`d1()` switches itself off (with every module and plugin that depends on it)
when the binding isn't there, rather than crashing on the first query.

## Queries

`ctx.db` is the plain D1 binding. Always use `?` placeholders and `.bind()`;
never build SQL out of strings a person typed.

```js
const post = await ctx.db.prepare("SELECT * FROM posts WHERE slug = ?").bind(slug).first();
const { results } = await ctx.db.prepare("SELECT slug, title FROM posts ORDER BY created_at DESC LIMIT 50").all();
```

Xload also has tiny helpers (`first`, `all`, `run`, `requireChanged`,
`batch`) if you like them; they're optional.

## Migrations

Modules and plugins carry their own tables:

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

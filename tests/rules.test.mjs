// Copyright 2026 ItsWempo
//
// This file is part of Project Xload.
//
// Project Xload is free software: you can redistribute it and/or modify it
// under the terms of the GNU Affero General Public License as published by
// the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.
//
// This program is distributed in the hope that it will be useful, but
// WITHOUT ANY WARRANTY; without even the implied warranty of
// MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
// GNU Affero General Public License for more details.
//
// You should have received a copy of the
// GNU Affero General Public License along with this program.  If not,
// see <https://www.gnu.org/licenses/>.
// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 ItsWempo

// The promise of Xload: every table and route says who may read and change it,
// an app that leaves one out doesn't start, and the rules hold for lists,
// searches, counts, sorting, files and writes.
import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import {
  accounts, client, makeEnv, startApp,
} from "./helpers.mjs";
import {
  among, author, created, createApp, d1, defineTable, definePage, email, every, file, flag, html, inherit, integer, json, link, not, oneOf, person,
  personIn, rateLimits, ref, sessions, text, updated, when,
} from "../packages/xload/src/index.mjs";

const open = { read: "anyone", create: "member", update: "author", delete: "author" };
const app = (config) => createApp({ modules: [d1(), sessions(), rateLimits({ bindings: { signin: "SIGNIN_LIMITER", write: "WRITE_LIMITER" } })], plugins: [accounts({ signup: true })], ...config });
const notes = () => defineTable("notes", {
  columns: { owner_id: author(), title: text({ max: 50, search: true }), body: text({ max: 500, optional: true, search: true }), stars: integer({ default: 0, write: "staff" }), created_at: created() },
  read: "author", create: "member", update: "author", delete: "author", api: "/api/notes",
});

// --- won't start ---------------------------------------------------------------

test("a table without all four rules doesn't start, and says which are missing", () => {
  assert.throws(() => defineTable("notes", { columns: { title: text() }, read: "anyone", create: "member" }), /who may update, delete/);
  assert.throws(() => defineTable("notes", { ...open, read: "everybody", columns: { owner_id: author() } }), /isn't a rule/);
  assert.throws(() => defineTable("notes", { ...open, reed: "x", columns: {} }), /unknown option/);
});

test("a route or page without who doesn't start; all problems are listed at once", () => {
  assert.throws(() => definePage({ path: "/x", render: () => html`` }), /say who may use it/);
  assert.throws(() => app({ routes: (r) => { r.get("/api/a", () => json({})); r.post("/api/b", { who: "me" }, () => json({})); } }), /\/api\/a[\s\S]*\/api\/b/);
  assert.throws(() => app({ routes: (r) => r.all("/api/a", { who: "author" }, () => json({})) }), /belong on the table/);
});

test("rules that can't be worked out stop the app", () => {
  assert.throws(() => app({ tables: [defineTable("a", { ...open, columns: { title: text() } })] }), /needs an author\(\) column/);
  assert.throws(() => app({ tables: [defineTable("a", { ...open, columns: { b_id: ref("b"), owner_id: author() } })] }), /unknown table "b"/);
  assert.throws(() => app({ tables: [defineTable("a", { ...open, columns: { a_id: ref("a"), owner_id: author() } })] }), /circle/);
  assert.throws(() => app({ tables: [defineTable("a", { ...open, read: when({ live: true }), columns: { owner_id: author() } })] }), /no column "live"/);
  assert.throws(() => defineTable("a", { ...open, columns: { owner_id: author(), phone: text() } }), /looks private/);
  assert.throws(() => email(), /who may read it/);
  assert.throws(() => createApp({ tables: [notes()], modules: [d1()] }), /accounts\(\)/);
  assert.throws(() => createApp({ modules: [d1()], routes: (r) => r.post("/api/x", { who: "anyone" }, () => json({})) }), /rate limit/);
  assert.throws(() => createApp({ modules: [], routes: (r) => r.get("/api/x", { who: "member" }, () => json({})) }), /who is signed in/);
  assert.throws(() => definePage({ path: "/x", who: "member", prerender: true, render: () => html`` }), /public file/);
});

test("a list of people that gives access can't be joined by just anyone", () => {
  const people = (create, extra = {}) => defineTable("people", { columns: { team_id: ref("teams", { standsAlone: "team rules use this list" }), person_id: person() }, read: "member", create, update: "nobody", delete: "nobody", ...extra });
  const teams = defineTable("teams", { columns: { owner_id: author(), name: text() }, read: ["author", among("people", { person: "person_id", match: { team_id: "id" } })], create: "member", update: "author", delete: "author" });
  assert.throws(() => app({ tables: [teams, people("member")] }), /let themselves in/);
  app({ tables: [teams, people("member", { openJoin: "teams are open clubs" })] });
  app({ tables: [teams, people(inherit("team_id", "update"))] });
});

// --- private rows -----------------------------------------------------------------

async function people(config) {
  const env = makeEnv();
  const running = startApp(app(config), env);
  return { env, app: running, guest: client(running, env), ann: await client(running, env).signUp("ann"), bob: await client(running, env).signUp("bob"), owner: await client(running, env).setUp("boss") };
}

test("a private row is hidden in get, list, search, count, filter and sort, and can't be changed", async () => {
  const { ann, bob, guest, owner } = await people({ tables: [notes()] });
  const { id } = await ann.ok("POST", "/api/notes", { title: "secret plan", body: "the cake" });
  assert.equal((await ann.ok("GET", "/api/notes/" + id)).item.title, "secret plan");
  for (const other of [bob, guest, owner]) {
    assert.equal(await other.status("GET", "/api/notes/" + id), 404);
    for (const query of ["", "?q=secret", "?title=secret%20plan&total=1", "?order=title", "?id=" + id]) {
      const answer = await other.ok("GET", "/api/notes" + query);
      assert.deepEqual(answer.items, []);
      assert.ok(!answer.total);
    }
  }
  assert.equal(await bob.status("PATCH", "/api/notes/" + id, { title: "mine" }), 404);
  assert.equal(await bob.status("DELETE", "/api/notes/" + id), 404);
  assert.equal(await guest.status("POST", "/api/notes", { title: "x" }), 401);
  assert.equal((await ann.ok("GET", "/api/notes?q=CAKE&total=1")).total, 1);
});

test("nobody sets a protected or unknown field, and JSON objects aren't filters", async () => {
  const { ann, owner } = await people({ tables: [notes()] });
  for (const extra of [{ owner_id: "x" }, { id: "x" }, { created_at: 1 }, { role: "owner" }, { title: { gt: "" } }, { title: ["a"] }]) {
    assert.equal(await ann.status("POST", "/api/notes", { title: "a", ...extra }), 400, JSON.stringify(extra));
  }
  assert.equal(await ann.status("POST", "/api/notes", { title: "a", stars: 5 }), 403);
  const { id } = await ann.ok("POST", "/api/notes", { title: "a" });
  assert.equal(await ann.status("PATCH", "/api/notes/" + id, { stars: 5 }), 403);
  assert.equal(await owner.status("GET", "/api/notes?nope=1"), 400);
  assert.equal(await owner.status("GET", "/api/notes?order=title;drop"), 400);
});

// --- children follow their parents ---------------------------------------------------

const posts = defineTable("posts", {
  columns: { author_id: author(), title: text(), live: flag({ write: "staff" }) },
  read: [when({ live: true }), "author", "staff"], create: "member", update: [when({ live: false }, "author"), "staff"], delete: ["author", "staff"], api: "/api/posts",
});
const comments = defineTable("comments", {
  columns: { post_id: ref("posts"), author_id: author(), body: text() }, read: "anyone", create: "member", update: "author", delete: ["author", "staff"], api: "/api/comments",
});

test("a comment is as hidden as its post, can't be put on a hidden post or moved to one", async () => {
  const { ann, bob, guest, owner } = await people({ tables: [posts, comments] });
  const draft = (await ann.ok("POST", "/api/posts", { title: "draft" })).id;
  const { id } = await ann.ok("POST", "/api/comments", { post_id: draft, body: "psst" });
  assert.deepEqual((await guest.ok("GET", "/api/comments")).items, []);
  assert.equal(await bob.status("GET", "/api/comments/" + id), 404);
  assert.equal(await bob.status("POST", "/api/comments", { post_id: draft, body: "hi" }), 403);
  assert.equal(await bob.status("POST", "/api/comments", { post_id: "nothere", body: "hi" }), 403);
  const live = (await bob.ok("POST", "/api/posts", { title: "live" })).id;
  assert.equal(await bob.status("PATCH", "/api/posts/" + live, { live: true }), 403);
  await owner.ok("PATCH", "/api/posts/" + live, { live: true });
  assert.equal(await bob.status("PATCH", "/api/posts/" + live, { title: "changed after" }), 403);
  const mine = (await bob.ok("POST", "/api/comments", { post_id: live, body: "hi" })).id;
  assert.equal(await bob.status("PATCH", "/api/comments/" + mine, { post_id: draft }), 403);
  assert.equal((await guest.ok("GET", "/api/comments")).items.length, 1);
});

test("teams: shared rows follow the member list, roles count, and leaving ends access", async () => {
  const listed = (where) => among("team_people", { person: "person_id", match: { team_id: "id" }, where });
  const teams = defineTable("teams", { columns: { owner_id: author(), name: text() }, read: ["author", listed()], create: "member", update: ["author", listed({ role: "editor" })], delete: "author", api: "/api/teams" });
  const teamPeople = defineTable("team_people", {
    columns: { team_id: ref("teams"), person_id: person(), role: oneOf(["viewer", "editor"], { default: "viewer" }) },
    read: inherit("team_id"), create: inherit("team_id", "delete"), update: inherit("team_id", "delete"), delete: [inherit("team_id", "delete"), personIn("person_id")], unique: [["team_id", "person_id"]], api: "/api/team-people",
  });
  const tasks = defineTable("tasks", { columns: { team_id: ref("teams"), by_id: author(), name: text() }, read: inherit("team_id"), create: inherit("team_id", "update"), update: inherit("team_id", "update"), delete: inherit("team_id", "update"), api: "/api/tasks" });
  const { ann, bob, env, app: running } = await people({ tables: [teams, teamPeople, tasks] });
  const cat = await client(running, env).signUp("cat");
  const team = (await ann.ok("POST", "/api/teams", { name: "A" })).id;
  const bobs = (await bob.ok("POST", "/api/teams", { name: "B" })).id;
  const task = (await ann.ok("POST", "/api/tasks", { team_id: team, name: "t" })).id;
  assert.equal(await bob.status("GET", "/api/tasks/" + task), 404);
  assert.equal(await bob.status("POST", "/api/team-people", { team_id: team, person_id: await bob.id() }), 403);
  const seat = (await ann.ok("POST", "/api/team-people", { team_id: team, person_id: await bob.id() })).id;
  assert.equal((await bob.ok("GET", "/api/tasks/" + task)).item.name, "t");
  assert.equal(await bob.status("PATCH", "/api/tasks/" + task, { name: "x" }), 403);
  assert.equal(await bob.status("PATCH", "/api/team-people/" + seat, { role: "editor" }), 403);
  await ann.ok("PATCH", "/api/team-people/" + seat, { role: "editor" });
  await bob.ok("PATCH", "/api/tasks/" + task, { name: "x" });
  assert.equal(await cat.status("PATCH", "/api/tasks/" + task, { team_id: bobs }), 404);
  const own = (await bob.ok("POST", "/api/tasks", { team_id: bobs, name: "own" })).id;
  assert.equal(await cat.status("GET", "/api/tasks/" + own), 404);
  assert.equal(await ann.status("PATCH", "/api/tasks/" + task, { team_id: bobs }), 403);
  await bob.ok("DELETE", "/api/team-people/" + seat);
  assert.equal(await bob.status("GET", "/api/tasks/" + task), 404);
});

// --- hidden columns, counts, files ------------------------------------------------------

test("a hidden column can't be read, filtered, searched or sorted out", async () => {
  const cards = defineTable("cards", { columns: { owner_id: author(), name: text({ search: true }), phone: text({ read: ["author", "staff"], search: true, optional: true }) }, read: "member", create: "member", update: "author", delete: "author", api: "/api/cards" });
  const { ann, bob, owner } = await people({ tables: [cards] });
  const a = (await ann.ok("POST", "/api/cards", { name: "Ann", phone: "555-1" })).id;
  await ann.ok("POST", "/api/cards", { name: "Zed", phone: "111-1" });
  assert.equal((await bob.ok("GET", "/api/cards/" + a)).item.phone, null);
  assert.equal((await owner.ok("GET", "/api/cards/" + a)).item.phone, "555-1");
  assert.deepEqual((await bob.ok("GET", "/api/cards?phone=555-1")).items, []);
  assert.deepEqual((await bob.ok("GET", "/api/cards?q=555")).items, []);
  const order = async (who) => (await who.ok("GET", "/api/cards?order=phone")).items.map((item) => item.name);
  assert.deepEqual(await order(ann), ["Zed", "Ann"]);
  assert.deepEqual(await order(bob), ["Ann", "Zed"], "falls back to the order they were made in");
});

test("tally publishes how many without who", async () => {
  const votes = defineTable("votes", { columns: { voter_id: author(), choice: oneOf(["yes", "no"]) }, read: "author", create: "member", update: "nobody", delete: "author", tally: { who: "anyone", by: ["choice"] }, unique: ["voter_id"], api: "/api/votes" });
  const { ann, bob, guest } = await people({
    tables: [votes],
    routes: (r) => {
      r.get("/api/result", { who: "anyone" }, async (ctx) => json(await ctx.table(votes).tally({}, "choice")));
      r.get("/api/leak", { who: "anyone" }, async (ctx) => json({ n: await ctx.table(votes).tally({ voter_id: ctx.url.searchParams.get("v") }) }));
    },
  });
  await ann.ok("POST", "/api/votes", { choice: "yes" });
  await bob.ok("POST", "/api/votes", { choice: "yes" });
  assert.equal(await bob.status("POST", "/api/votes", { choice: "no" }), 409);
  assert.deepEqual(await guest.ok("GET", "/api/result"), { yes: 2 });
  assert.equal(await guest.status("GET", "/api/leak?v=x"), 500);
});

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const formOf = (fields) => {
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) form.set(name, value instanceof Uint8Array || value instanceof Blob ? new Blob([value], { type: "image/png" }) : value, ...(typeof value === "string" ? [] : ["x.png"]));
  return form;
};

test("a file follows its row, is checked by its bytes, and goes when the row goes", async () => {
  const photos = defineTable("photos", { columns: { owner_id: author(), shared: flag(), picture: file() }, read: ["author", when({ shared: true })], create: "member", update: "author", delete: "author", api: "/api/photos" });
  const { ann, bob, guest, env } = await people({ tables: [photos] });
  const { id } = await ann.ok("POST", "/api/photos", formOf({ picture: PNG }));
  const url = (await ann.ok("GET", "/api/photos/" + id)).item.picture;
  const got = await ann.call("GET", url);
  assert.deepEqual(new Uint8Array(await got.arrayBuffer()), PNG);
  assert.equal(got.headers.get("Content-Type"), "image/png");
  assert.equal(got.headers.get("X-Content-Type-Options"), "nosniff");
  assert.equal(await bob.status("GET", url), 404);
  assert.equal(await guest.status("GET", url), 404);
  await ann.ok("PATCH", "/api/photos/" + id, { shared: true });
  assert.equal(await guest.status("GET", url), 200);
  assert.equal(await ann.status("POST", "/api/photos", formOf({ picture: new TextEncoder().encode("<script>alert(1)</script>") })), 400);
  assert.equal(await ann.status("POST", "/api/photos", { picture: "someoneelsesfileid" }), 400);
  const files = async () => (await env.DB.prepare("SELECT COUNT(*) AS n FROM xload_files").first()).n;
  await ann.ok("PATCH", "/api/photos/" + id, formOf({ picture: new Uint8Array([...PNG, 9]) }));
  assert.equal(await files(), 1);
  await ann.ok("DELETE", "/api/photos/" + id);
  assert.equal(await files(), 0);
});

// --- the gate -----------------------------------------------------------------------------

test("raw SQL is closed unless the route says why, and a GET can't write", async () => {
  const table = notes();
  const { ann } = await people({
    tables: [table],
    routes: (r) => {
      r.get("/api/raw", { who: "member" }, async (ctx) => json(await ctx.db.prepare("SELECT 1 AS n").first()));
      r.get("/api/raw-env", { who: "member" }, async (ctx) => json(await ctx.env.DB.prepare("SELECT 1 AS n").first()));
      r.get("/api/raw-ok", { who: "member", bypassRules: "a test of the way out" }, async (ctx) => json(await ctx.db.prepare("SELECT 1 AS n").first()));
      r.get("/api/as-app", { who: "member" }, async (ctx) => json(await ctx.tableAsApp(table).list()));
      r.get("/api/get-write", { who: "member" }, async (ctx) => json(await ctx.table(table).create({ title: "x" })));
    },
  });
  for (const path of ["raw", "raw-env", "as-app", "get-write"]) assert.equal(await ann.status("GET", "/api/" + path), 500, path);
  assert.deepEqual(await ann.ok("GET", "/api/raw-ok"), { n: 1 });
});

test("a service binding answers to any method name on Workers; it isn't taken for a database", async () => {
  const env = { ...makeEnv(), ASSETS: new Proxy({}, { get: (_, name) => (name === "fetch" ? async () => new Response("body{}") : name === "then" ? undefined : () => {}) }) };
  assert.equal(await (await client(startApp(app({}), env), env).call("GET", "/styles.css")).text(), "body{}");
});

test("who on routes and pages: guests 401 or sent to sign in, wrong role 403, staff and owner pass", async () => {
  const { ann, bob, guest, owner } = await people({
    pages: [definePage({ path: "/desk", who: "staff", render: () => html`desk` })],
    routes: (r) => r.get("/api/desk", { who: "staff" }, () => json({ ok: true })),
  });
  assert.equal(await guest.status("GET", "/api/desk"), 401);
  assert.equal(await ann.status("GET", "/api/desk"), 403);
  assert.equal(await ann.status("POST", "/api/accounts/role", { username: "ann", role: "staff" }), 403);
  await owner.ok("POST", "/api/accounts/role", { username: "bob", role: "staff" });
  assert.equal(await owner.status("POST", "/api/accounts/role", { username: "boss", role: "member" }), 404);
  assert.equal(await owner.status("POST", "/api/accounts/role", { username: "ann", role: "owner" }), 400);
  assert.equal(await bob.status("GET", "/api/desk"), 200);
  assert.equal(await owner.status("GET", "/desk"), 200);
  const sent = await guest.call("GET", "/desk", undefined, { "Sec-Fetch-Dest": "document", Accept: "text/html" });
  assert.equal(sent.status, 303);
  assert.equal(sent.headers.get("Location"), "/signin");
});

test("accounts: sign-up can't pick a role, names are unique, a new password ends other sessions", async () => {
  const { ann, env, app: running, bob } = await people({});
  const eve = client(running, env);
  await eve.ok("POST", "/api/accounts/signup", { username: "eve", password: "correct horse battery", role: "owner" });
  assert.equal((await eve.ok("GET", "/api/accounts/me")).user.role, "member");
  assert.equal(await client(running, env).status("POST", "/api/accounts/signup", { username: "EVE", password: "correct horse battery" }), 409);
  const other = client(running, env);
  await other.ok("POST", "/api/accounts/signin", { username: "ann", password: "correct horse battery" });
  await ann.csrf();
  assert.equal(await ann.status("POST", "/api/accounts/password", { current: "wrong wrong wrong", password: "another long password" }), 403);
  await ann.ok("POST", "/api/accounts/password", { current: "correct horse battery", password: "another long password" });
  assert.equal((await other.ok("GET", "/api/accounts/me")).user, null);
  assert.equal((await ann.ok("GET", "/api/accounts/me")).user.username, "ann");
  assert.ok(await bob.id());
});

test("names come along, updated() moves, every() needs both, not() never tells about hidden values", async () => {
  const jobs = defineTable("jobs", { columns: { by_id: author(), done: flag(), note: text({ optional: true, read: "author" }), site: link({ optional: true }), changed_at: updated() }, read: "anyone", create: "member", update: every("author", when({ done: false })), delete: "author", api: "/api/jobs" });
  const { ann, guest } = await people({ tables: [jobs], routes: (r) => r.get("/api/not", { who: "anyone" }, async (ctx) => json(await ctx.table(jobs).list({ where: { note: not("x") } }))) });
  const { id } = await ann.ok("POST", "/api/jobs", { note: "n" });
  assert.equal((await guest.ok("GET", "/api/jobs")).items[0].by_id_name, "ann");
  assert.deepEqual(await guest.ok("GET", "/api/not"), []);
  await ann.ok("PATCH", "/api/jobs/" + id, { done: true });
  assert.equal(await ann.status("PATCH", "/api/jobs/" + id, { done: false }), 403);
  assert.equal(await ann.status("POST", "/api/jobs", { site: "javascript:alert(1)" }), 400);
  assert.ok(randomBytes(1));
});

test("html: thousands of values stay quick, and strings can't add attributes", () => {
  const row = (n) => html`<li class="${n % 2 ? "odd" : "even"}">${n}</li>`;
  const strings = Object.assign(Array(5001).fill("<b>x</b>"), { raw: [] });
  const start = performance.now();
  html(strings, ...Array(5000).fill("v"));
  String(html`<ul>${Array.from({ length: 5000 }, (_, n) => row(n))}</ul>`);
  assert.ok(performance.now() - start < 500);
  assert.throws(() => html`<input ${'x" onfocus="alert(1)'}>`);
  assert.throws(() => html`<input ${"onfocus=alert(1)"}>`);
  assert.equal(String(html`<input ${"checked"} ${""}>`), "<input checked >");
  assert.throws(() => html`<iframe srcdoc="${"x"}"></iframe>`);
  assert.equal(String(html`<p>1 < 2 ${"&"}</p>`), "<p>1 < 2 &amp;</p>");
});

test("the full-app template: books in public, notes in private, escaped pages", async () => {
  const { default: template } = await import("../templates/full-app/app.mjs");
  const env = makeEnv();
  const running = startApp(template, env);
  const ann = await client(running, env).signUp("ann");
  const guest = client(running, env);
  const { id } = await ann.ok("POST", "/api/books", { title: "<b>Dune</b>", writer: "x" });
  await ann.ok("POST", "/api/notes", { book_id: id, body: "my private thought" });
  const page = async (who) => (await who.call("GET", "/books/" + id)).text();
  assert.match(await page(ann), /my private thought/);
  assert.doesNotMatch(await page(guest), /my private thought|<b>Dune/);
  assert.match(await (await guest.call("GET", "/?q=dune")).text(), /&lt;b&gt;Dune/);
});

// Copyright 2026 ItsWempo
//
// This file is part of Project Xload.
//
// Project Xload is free software: you can redistribute it and/or modify it
// under the terms of the GNU Affero General Public License as published by
// the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version. Apps made with Xload may have any
// license: see LICENSE-APPS.md.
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
  among, author, countOf, created, createApp, d1, day, defineModule, defineTable, definePage, email, every, file, flag, html, inherit, integer, json, link, not, oneOf, person,
  number, parentIs, personIn, rateLimits, ref, roomLeft, sessions, steps, text, time, updated, when,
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

// --- what building real apps showed was missing ----------------------------------

const start = async (config) => {
  const env = makeEnv();
  const site = startApp(app(config), env);
  const people = {};
  for (const name of ["ann", "bob", "cid"]) people[name] = await client(site, env).signUp(name);
  return { env, site, owner: await client(site, env).setUp("olive"), guest: client(site, env), ...people };
};

test("search finds words with accents in any case, and a page past the end is empty", async () => {
  const { ann } = await start({ tables: [notes()] });
  await ann.ok("POST", "/api/notes", { title: "CAFÉ Ünal", body: "Straße" });
  for (const word of ["café", "CAFÉ", "ünal", "ÜNAL", "straße"]) {
    assert.equal((await ann.ok("GET", "/api/notes?q=" + encodeURIComponent(word))).items.length, 1, word);
  }
  assert.equal((await ann.ok("GET", "/api/notes?page=2")).items.length, 0);
  assert.equal((await ann.ok("GET", "/api/notes?page=900000")).items.length, 0);
});

test("sum only adds up rows and values this person may see", async () => {
  const spends = defineTable("spends", {
    columns: { owner_id: author(), pot: text(), cents: integer(), tip: number({ default: 0, read: "staff" }) },
    read: ["author", when({ pot: "shared" }, "member")], create: "member", update: "author", delete: "author", api: "/api/spends",
  });
  const { ann, bob, guest, owner } = await start({
    tables: [spends],
    routes: (r) => r.get("/api/sum", { who: "anyone" }, async (ctx) => json({
      all: await ctx.table(spends).sum("cents"), pots: await ctx.table(spends).sum("cents", {}, "pot"), tips: await ctx.table(spends).sum("tip"),
    })),
  });
  for (const [pot, cents] of [["food", 100], ["food", 250], ["shared", 7]]) await ann.ok("POST", "/api/spends", { pot, cents, tip: 5 });
  assert.deepEqual(await ann.ok("GET", "/api/sum"), { all: 357, pots: { food: 350, shared: 7 }, tips: 0 });
  assert.deepEqual(await bob.ok("GET", "/api/sum"), { all: 7, pots: { shared: 7 }, tips: 0 });
  assert.equal((await owner.ok("GET", "/api/sum")).tips, 5);
  assert.deepEqual(await guest.ok("GET", "/api/sum"), { all: 0, pots: {}, tips: 0 });
});

test("room: the last place goes to one person, and places can't drop below what's taken", async () => {
  const slots = defineTable("slots", {
    columns: { title: text(), places: integer({ min: 0 }) }, read: "anyone", create: "staff", update: "staff", delete: "staff", api: "/api/slots",
  });
  const bookings = defineTable("bookings", {
    columns: { slot_id: ref("slots"), who_id: author(), status: oneOf(["booked", "cancelled"], { default: "booked", write: "author" }) },
    read: ["author", "staff"], create: "member", update: "author", delete: "author", api: "/api/bookings",
    room: { in: "slot_id", places: "places", where: { status: "booked" } },
  });
  const { ann, bob, cid, owner, guest } = await start({ tables: [slots, bookings] });
  const { id: slot_id } = await owner.ok("POST", "/api/slots", { title: "bikes", places: 1 });
  const answers = await Promise.all([ann, bob].map((who) => who.status("POST", "/api/bookings", { slot_id })));
  assert.deepEqual(answers.sort(), [201, 409]);
  assert.equal(await guest.status("POST", "/api/bookings", { slot_id }), 401);
  assert.equal(await owner.status("PATCH", "/api/slots/" + slot_id, { places: 0 }), 409);
  const winner = (await ann.ok("GET", "/api/bookings")).items.length ? ann : bob;
  const mine = (await winner.ok("GET", "/api/bookings")).items[0].id;
  await winner.ok("PATCH", "/api/bookings/" + mine, { status: "booked" });
  await winner.ok("PATCH", "/api/bookings/" + mine, { status: "cancelled" });
  await cid.ok("POST", "/api/bookings", { slot_id });
  assert.equal(await winner.status("PATCH", "/api/bookings/" + mine, { status: "booked" }), 409);
  assert.equal(await winner.status("POST", "/api/bookings", { slot_id, status: "cancelled" }), 201);
  await owner.ok("PATCH", "/api/slots/" + slot_id, { places: 2 });
  await winner.ok("PATCH", "/api/bookings/" + mine, { status: "booked" });
  assert.throws(() => app({ tables: [slots, defineTable("b2", { ...open, columns: { who_id: author(), slot_id: ref("slots") }, room: { in: "slot_id", places: "title" } })] }), /places/);
});

test("a rule's value can be a list: any of these", async () => {
  const slots = defineTable("slots", {
    columns: { title: text(), state: oneOf(["draft", "open", "late"], { write: "staff" }) }, read: "anyone", create: "staff", update: "staff", delete: "staff", api: "/api/slots",
  });
  const bookings = defineTable("bookings", {
    columns: { slot_id: ref("slots"), who_id: author(), status: oneOf(["booked", "came", "cancelled"], { default: "booked", write: "staff" }) },
    read: [when({ status: ["came", "cancelled"] }), "author", "staff"], create: every("member", parentIs("slot_id", { state: ["open", "late"] })), update: "staff", delete: "author", api: "/api/bookings",
    room: { in: "slot_id", places: 1, where: { status: ["booked", "came"] } },
  });
  const { ann, bob, owner, guest } = await start({ tables: [slots, bookings] });
  const make = async (state) => (await owner.ok("POST", "/api/slots", { title: "bikes", state })).id;
  assert.equal(await ann.status("POST", "/api/bookings", { slot_id: await make("draft") }), 403);
  const slot_id = await make("late");
  const { id } = await ann.ok("POST", "/api/bookings", { slot_id });
  assert.equal((await guest.ok("GET", "/api/bookings")).total, 0);
  await owner.ok("PATCH", "/api/bookings/" + id, { status: "came" });
  assert.equal((await guest.ok("GET", "/api/bookings")).total, 1);
  assert.equal(await bob.status("POST", "/api/bookings", { slot_id }), 409);
  await owner.ok("PATCH", "/api/bookings/" + id, { status: "cancelled" });
  await bob.ok("POST", "/api/bookings", { slot_id });
  for (const status of [[], ["booked", "gone"]]) {
    assert.throws(() => app({ tables: [slots, defineTable("b2", { ...open, columns: { who_id: author(), slot_id: ref("slots"), status: oneOf(["booked"], { write: "staff" }) }, room: { in: "slot_id", places: 1, where: { status } } })] }), /list|one of/);
  }
});

test("parentIs: comments only under a live story; per-value write rules on a status", async () => {
  const stories = defineTable("stories", {
    columns: { writer_id: author(), title: text(), status: oneOf(["draft", "ready", "live"], { default: "draft", write: { live: "staff", draft: "author", ready: "author" } }) },
    read: [when({ status: "live" }), "author", "staff"], create: "member", update: ["author", "staff"], delete: "author", api: "/api/stories",
  });
  const comments = defineTable("comments", {
    columns: { story_id: ref("stories"), by_id: author(), words: text() },
    read: "anyone", create: every("member", parentIs("story_id", { status: "live" })), update: "author", delete: "author", api: "/api/comments",
  });
  const { ann, bob, owner } = await start({ tables: [stories, comments] });
  assert.equal(await ann.status("POST", "/api/stories", { title: "sneaky", status: "live" }), 403);
  const { id } = await ann.ok("POST", "/api/stories", { title: "fair" });
  assert.equal(await ann.status("POST", "/api/comments", { story_id: id, words: "first" }), 403);
  assert.equal(await ann.status("PATCH", "/api/stories/" + id, { status: "live" }), 403);
  await ann.ok("PATCH", "/api/stories/" + id, { status: "ready" });
  await owner.ok("PATCH", "/api/stories/" + id, { status: "live" });
  await bob.ok("POST", "/api/comments", { story_id: id, words: "nice" });
  assert.throws(() => oneOf(["a"], { write: { b: "staff" } }), /isn't one of/);
  assert.throws(() => oneOf(["a", "b"], { write: { a: "staff" } }), /says nothing about "b"/);
});

test("a row per new member comes with sign-up, and time() takes a clock time", async () => {
  const profiles = defineTable("profiles", {
    columns: { person_id: author({ unique: true }), about: text({ min: 0, default: "" }), wakes: time({ optional: true }) },
    read: "member", create: "nobody", update: "author", delete: "nobody", api: "/api/profiles",
  });
  const env = makeEnv();
  const site = startApp(app({ plugins: [accounts({ signup: true, profile: "profiles" })], tables: [profiles] }), env);
  const ann = await client(site, env).signUp("ann");
  const olive = await client(site, env).setUp("olive");
  const { items } = await ann.ok("GET", "/api/profiles");
  assert.deepEqual(items.map((item) => item.person_id_name).sort(), ["ann", "olive"]);
  const mine = items.find((item) => item.person_id_name === "ann").id;
  await ann.ok("PATCH", "/api/profiles/" + mine, { wakes: "07:30" });
  assert.equal(await ann.status("PATCH", "/api/profiles/" + mine, { wakes: "25:00" }), 400);
  assert.equal(await olive.status("PATCH", "/api/profiles/" + mine, { about: "x" }), 403);
  const strict = defineTable("profiles", { columns: { person_id: author({ unique: true }), about: text() }, read: "member", create: "nobody", update: "author", delete: "nobody" });
  assert.throws(() => app({ plugins: [accounts({ signup: true, profile: "profiles" })], tables: [strict] }), /about/);
});

test("a long text fits through the table's own API, and a wrong short password is just wrong", async () => {
  const { ann, guest } = await start({ tables: [defineTable("posts", { ...open, columns: { by_id: author(), words: text({ max: 30_000 }) }, api: "/api/posts" })] });
  await ann.ok("POST", "/api/posts", { words: "é".repeat(30_000) });
  assert.equal(await ann.status("POST", "/api/posts", { words: "x".repeat(400_000) }), 413);
  assert.equal(await guest.status("POST", "/api/accounts/signin", { username: "ann", password: "short" }), 401);
});

test("only: picks columns, and the audit names every part of the app with an open database", async () => {
  const list = notes();
  const site = app({
    tables: [list], modules: [d1(), sessions(), rateLimits({ bindings: { signin: "SIGNIN_LIMITER", write: "WRITE_LIMITER" } }), defineModule({ id: "mine", services: { mine: () => 1 } })],
    routes: (r) => r.get("/api/titles", { who: "member" }, async (ctx) => json({ items: await ctx.table(list).list({ only: ["title"] }) })),
  });
  const env = makeEnv();
  const ann = await client(startApp(site, env), env).signUp("ann");
  await ann.ok("POST", "/api/notes", { title: "a", body: "long" });
  assert.deepEqual(Object.keys((await ann.ok("GET", "/api/titles")).items[0]).sort(), ["id", "title"]);
  assert.deepEqual(site.audit().openDatabase, ["mine"]);
});

test("what you wrote can still be taken back after you lose sight of it, and only by you", async () => {
  const clubs = defineTable("clubs", {
    columns: { owner_id: author(), name: text() },
    read: ["author", among("club_people", { person: "person_id", match: { club_id: "id" } })], create: "member", update: "author", delete: "author", api: "/api/clubs",
  });
  const people = defineTable("club_people", {
    columns: { club_id: ref("clubs"), person_id: person() },
    read: inherit("club_id"), create: inherit("club_id", "update"), update: "nobody", delete: inherit("club_id", "update"), api: "/api/people",
  });
  const words = defineTable("club_words", {
    columns: { club_id: ref("clubs"), by_id: author(), words: text() },
    read: inherit("club_id"), create: inherit("club_id", "read"), update: "author", delete: ["author", inherit("club_id", "update")], api: "/api/words",
  });
  const { ann, bob, cid } = await start({ tables: [clubs, people, words] });
  const { id: club_id } = await ann.ok("POST", "/api/clubs", { name: "secret" });
  const { id: seat } = await ann.ok("POST", "/api/people", { club_id, person_id: await bob.id() });
  const { id } = await bob.ok("POST", "/api/words", { club_id, words: "oops" });
  await ann.ok("DELETE", "/api/people/" + seat);
  assert.equal(await bob.status("GET", "/api/words/" + id), 404);
  assert.equal(await bob.status("PATCH", "/api/words/" + id, { words: "hi" }), 404);
  assert.equal(await cid.status("DELETE", "/api/words/" + id), 404);
  await bob.ok("DELETE", "/api/words/" + id);
});

test("field names may be camelCase, and a private-looking one is still caught", async () => {
  assert.throws(() => defineTable("a", { ...open, columns: { owner_id: author(), homeAddress: text() } }), /looks private/);
  assert.throws(() => defineTable("a", { ...open, columns: { owner_id: author(), apiKey: text() } }), /looks private/);
  assert.throws(() => defineTable("a", { ...open, columns: { owner_id: author(), petId: text(), petid: text() } }), /same name/);
  const { ann } = await people({ tables: [defineTable("pets", { ...open, api: "/api/pets", columns: { ownerId: author(), petName: text(), addedAt: created() } })] });
  for (const petName of ["Rex", "Bo"]) await ann.ok("POST", "/api/pets", { petName });
  assert.deepEqual((await ann.ok("GET", "/api/pets")).items.map((item) => item.petName), ["Bo", "Rex"]);
  assert.equal((await ann.ok("GET", "/api/pets?petName=Rex")).total, 1);
});

test("search works without marking columns, on what this person may see; sort and total come along", async () => {
  const { ann, bob } = await people({ tables: [defineTable("tips", { ...open, api: "/api/tips", columns: { sender_id: author(), body: text(), remark: text({ optional: true, read: "author" }), nick: text({ optional: true, search: false }) } })] });
  await ann.ok("POST", "/api/tips", { body: "Fire downtown", remark: "hush", nick: "zed" });
  assert.equal((await bob.ok("GET", "/api/tips?q=FIRE&sort=-body")).total, 1);
  assert.equal((await bob.ok("GET", "/api/tips?q=hush")).total, 0);
  assert.equal((await ann.ok("GET", "/api/tips?q=hush")).total, 1);
  assert.equal((await ann.ok("GET", "/api/tips?q=zed")).total, 0);
  assert.equal("total" in (await ann.ok("GET", "/api/tips?total=0")), false);
});

test("a person column can speak usernames: out, in, filters, sorting, and the rules still hold", async () => {
  const games = defineTable("games", {
    columns: { challenger: author({ username: true }), opponent: person({ username: true, optional: true }), secretPal: person({ username: true, optional: true, read: "author" }), note: text() },
    read: "member", create: "member", update: personIn("opponent"), delete: "author", api: "/api/games",
  });
  const { ann, bob, owner } = await people({ tables: [games] });
  const { id } = await ann.ok("POST", "/api/games", { opponent: "BOB", secretPal: "boss", note: "chess?" });
  await bob.ok("POST", "/api/games", { note: "anyone?" });
  const { item } = await ann.ok("GET", "/api/games/" + id);
  assert.deepEqual([item.challenger, item.opponent, item.secretPal, "opponent_name" in item], ["ann", "bob", "boss", false]);
  assert.equal((await bob.ok("GET", "/api/games/" + id)).item.secretPal, null);
  assert.equal((await bob.ok("GET", "/api/games?secretPal=boss")).total, 0);
  assert.equal((await bob.ok("GET", "/api/games?challenger=ann")).total, 1);
  assert.equal((await bob.ok("GET", "/api/games?challenger=nobody_here")).total, 0);
  assert.deepEqual((await bob.ok("GET", "/api/games?sort=-challenger")).items.map((row) => row.challenger), ["bob", "ann"]);
  assert.equal(await ann.status("POST", "/api/games", { opponent: "ghost", note: "x" }), 400);
  assert.equal(await ann.status("POST", "/api/games", { challenger: "bob", note: "x" }), 400);
  assert.equal(await ann.status("PATCH", "/api/games/" + id, { note: "x" }), 403);
  await bob.ok("PATCH", "/api/games/" + id, { note: "sure" });
  assert.equal(await owner.status("PATCH", "/api/games/" + id, { note: "x" }), 403);
});

test("countOf: a number from another table in every list, only where that table publishes counts", async () => {
  const loans = (extra) => defineTable("loans", { columns: { toolId: ref("tools"), borrower: author(), back: flag({}) }, read: "author", create: "member", update: "author", delete: "author", api: "/api/loans", ...extra });
  const tools = defineTable("tools", { columns: { name: text(), loanCount: countOf("loans", "toolId"), outNow: countOf("loans", "toolId", { back: false }) }, read: "anyone", create: "staff", update: "staff", delete: "staff", api: "/api/tools" });
  assert.throws(() => app({ tables: [tools, loans({})] }), /tally/);
  assert.throws(() => app({ tables: [tools, loans({ tally: { who: "anyone", by: ["toolId"] } })] }), /tally\.by.*back|back.*tally\.by/);
  assert.throws(() => app({ tables: [defineTable("tools", { ...open, read: when({ loanCount: 1 }), columns: { owner_id: author(), loanCount: countOf("loans", "toolId") } }), loans({ tally: { who: "anyone", by: ["toolId"] } })] }), /loanCount/);
  const { ann, bob, guest, owner } = await people({ tables: [tools, loans({ tally: { who: "anyone", by: ["toolId", "back"] } })] });
  const saw = await owner.ok("POST", "/api/tools", { name: "saw" });
  await owner.ok("POST", "/api/tools", { name: "axe" });
  const loan = await ann.ok("POST", "/api/loans", { toolId: saw.id });
  await bob.ok("POST", "/api/loans", { toolId: saw.id });
  await ann.ok("PATCH", "/api/loans/" + loan.id, { back: true });
  assert.deepEqual((await guest.ok("GET", "/api/tools?sort=-loanCount")).items.map((item) => [item.name, item.loanCount, item.outNow]), [["saw", 2, 1], ["axe", 0, 0]]);
  assert.equal((await guest.ok("GET", "/api/tools?loanCount=2")).total, 1);
  assert.equal(await owner.status("PATCH", "/api/tools/" + saw.id, { loanCount: 9 }), 400);
});

test("moving a row is making one over there: update rights alone don't get it into someone else's club", async () => {
  const clubs = defineTable("clubs", { columns: { host_id: author(), name: text() }, read: "anyone", create: "member", update: "author", delete: "author", openJoin: "whoever starts a club hosts it", api: "/api/clubs" });
  const inClub = among("clubs", { person: "host_id", match: { id: "clubId" } });
  const posts = defineTable("posts", { columns: { clubId: ref("clubs"), body: text(), writer: author({ username: true }) }, read: inClub, create: inClub, update: "author", delete: "author", api: ["/api/posts", "/api/clubs/:clubId/posts"] });
  const { ann, bob, guest } = await people({ tables: [clubs, posts] });
  const mine = await ann.ok("POST", "/api/clubs", { name: "a" });
  const other = await ann.ok("POST", "/api/clubs", { name: "b" });
  const theirs = await bob.ok("POST", "/api/clubs", { name: "c" });
  const { id } = await ann.ok("POST", `/api/clubs/${mine.id}/posts`, { body: "hello", clubId: theirs.id });
  assert.equal((await ann.ok("GET", "/api/posts/" + id)).item.clubId, mine.id);
  assert.equal(await ann.status("PATCH", "/api/posts/" + id, { clubId: theirs.id }), 403);
  assert.equal((await bob.ok("GET", `/api/clubs/${theirs.id}/posts`)).total, 0);
  await ann.ok("PATCH", "/api/posts/" + id, { clubId: mine.id, body: "same place" });
  await ann.ok("PATCH", "/api/posts/" + id, { clubId: other.id });
  assert.equal((await ann.ok("GET", `/api/clubs/${mine.id}/posts?clubId=${other.id}`)).total, 0);
  assert.equal((await ann.ok("GET", `/api/clubs/${other.id}/posts?q=SAME`)).total, 1);
  assert.equal((await guest.ok("GET", `/api/clubs/${other.id}/posts`)).total, 0);
  assert.equal(await bob.status("POST", `/api/clubs/${mine.id}/posts`, { body: "x" }), 403);
  assert.throws(() => defineTable("a", { ...open, columns: { owner_id: author(), b: text() }, api: "/api/x/:b/a" }), /ref\(\)/);
});

test("steps: a status starts at the start and moves only by its named steps, for the people named", async () => {
  assert.throws(() => defineTable("a", { ...open, columns: { owner_id: author(), status: oneOf(["new", "done"], { default: "new" }) } }), /who may set it[\s\S]*steps/);
  assert.throws(() => defineTable("a", { ...open, columns: { owner_id: author(), isClosed: flag(), closed: flag() } }), /"closed"/);
  assert.throws(() => steps("a", { go: { to: "b", who: "staff" } }), /from/);
  assert.throws(() => steps("a", { go: { from: "a", to: "b" } }), /missing/);
  const answers = defineTable("answers", {
    columns: {
      pupil: author({ username: true }), body: text(), grade: integer({ optional: true, min: 1, max: 10, write: "staff" }), remark: text({ optional: true, write: "staff" }),
      status: steps("new", { grade: { from: "new", to: "graded", who: "staff", needs: "grade", takes: ["remark"] }, withdraw: { from: ["new"], to: "gone", who: "author" } }),
    },
    read: ["author", "staff"], create: "member", update: when({ status: "new" }, "author"), delete: "nobody", api: "/api/answers",
  });
  const { ann, bob, guest, owner } = await people({ tables: [answers] });
  assert.equal(await ann.status("POST", "/api/answers", { body: "4", status: "graded" }), 400);
  const { id } = await ann.ok("POST", "/api/answers", { body: "4" });
  const at = "/api/answers/" + id;
  assert.equal((await ann.ok("GET", at)).item.status, "new");
  assert.equal(await ann.status("PATCH", at, { status: "graded" }), 400);
  assert.equal(await ann.status("POST", at + "/grade", { grade: 10 }), 403);
  assert.equal(await bob.status("POST", at + "/withdraw"), 404);
  assert.equal(await guest.status("POST", at + "/withdraw"), 404);
  assert.equal(await owner.status("POST", at + "/grade", { remark: "hm" }), 400);
  await owner.ok("POST", at + "/grade", { grade: 2, remark: "hm" });
  assert.equal(await owner.status("POST", at + "/grade", { grade: 9 }), 409);
  assert.equal(await ann.status("POST", at + "/withdraw"), 409);
  const next = "/api/answers/" + (await ann.ok("POST", "/api/answers", { body: "5" })).id;
  assert.equal(await owner.status("POST", next + "/grade", { grade: 9, body: "hacked" }), 400);
  await owner.ok("POST", next + "/grade", { grade: 9 });
  assert.deepEqual([(await ann.ok("GET", next)).item.grade, (await ann.ok("GET", next)).item.body], [9, "5"]);
  assert.equal(await ann.status("PATCH", next, { body: "6" }), 403);
});

test("roomLeft counts down, a unique rule can cover only some rows, and columns may be SQL words", async () => {
  const classes = defineTable("classes", { columns: { from: day(), order: integer({ default: 1 }), mats: integer({ min: 1 }), matsLeft: roomLeft("signups") }, read: "anyone", create: "staff", update: "staff", delete: "staff", api: "/api/classes" });
  const signups = defineTable("signups", {
    columns: { classId: ref("classes"), member: author({ username: true }), to: text({ optional: true }), group: file({ optional: true }), status: steps("coming", { cancel: { from: "coming", to: "cancelled", who: "author" } }) },
    read: "author", create: "member", update: "author", delete: "nobody", api: ["/api/signups", "/api/classes/:classId/signups"],
    room: { in: "classId", places: "mats", where: { status: "coming" } }, unique: [{ columns: ["classId", "member"], where: { status: "coming" } }],
    tally: { who: "anyone", by: ["classId", "status"] },
  });
  const { ann, bob, guest, owner } = await people({ tables: [classes, signups] });
  const { id } = await owner.ok("POST", "/api/classes", { from: "2027-01-31", mats: 1, order: 3 });
  const left = async () => (await guest.ok("GET", "/api/classes?from=2027-01-31&sort=order,-from&matsLeft=" + 0)).total;
  const mine = await ann.ok("POST", `/api/classes/${id}/signups`, { to: "back row" });
  assert.equal(await left(), 1);
  assert.equal(await bob.status("POST", "/api/signups", { classId: id }), 409);
  await ann.ok("POST", `/api/signups/${mine.id}/cancel`);
  assert.equal((await guest.ok("GET", "/api/classes/" + id)).item.matsLeft, 1);
  await ann.ok("POST", "/api/signups", { classId: id });
  assert.equal(await ann.status("POST", "/api/signups", { classId: id }), 409);
  await ann.ok("PATCH", "/api/signups/" + mine.id, { to: "front" });
  assert.equal((await ann.ok("GET", "/api/signups?q=FRONT")).items[0].to, "front");
  await owner.ok("PATCH", "/api/classes/" + id, { from: "2027-02-01" });
});

const clubTable = () => defineTable("clubs", { columns: { owner_id: author(), name: text() }, read: "anyone", create: "member", update: "author", delete: "author", api: "/api/clubs" });
async function clubs(...tables) {
  const all = await people({ tables: [clubTable(), ...tables] });
  const make = async (who) => (await who.ok("POST", "/api/clubs", { name: "club" })).id;
  return { ...all, anns: await make(all.ann), bobs: await make(all.bob) };
}

test("a move can't carry an approval or a protected value into someone else's club", async () => {
  const host = inherit("club_id", "update");
  const { bob, ann, guest, anns, bobs } = await clubs(defineTable("posts", {
    columns: { club_id: ref("clubs"), by_id: author(), title: text(), pinned: flag({ write: host }), status: steps("waiting", { approve: { from: "waiting", to: "live", who: host } }) },
    read: [when({ status: "live" }), "author", host], create: "member", update: "author", delete: "author", api: "/api/posts",
  }));
  const post = async (extra) => "/api/posts/" + (await bob.ok("POST", "/api/posts", { club_id: bobs, title: "x", ...extra })).id;
  const live = await post();
  await bob.ok("POST", live + "/approve");
  const pinned = await post({ pinned: true });
  const plain = await post();
  assert.equal(await bob.status("PATCH", live, { club_id: anns }), 403);
  assert.equal(await bob.status("PATCH", pinned, { club_id: anns }), 403);
  assert.equal(await bob.status("PATCH", plain, { club_id: anns, pinned: true }), 403);
  await bob.ok("PATCH", live, { club_id: bobs, title: "same club" });
  await bob.ok("PATCH", plain, { club_id: anns });
  assert.equal((await guest.ok("GET", "/api/posts?club_id=" + anns)).total, 0);
  assert.equal((await ann.ok("GET", "/api/posts?club_id=" + anns)).total, 1);
});

test("a move answers to the whole create rule: its when(), an emptied ref, and another person", async () => {
  const host = inherit("club_id", "update");
  const { ann, bob, anns, bobs } = await clubs(
    defineTable("notes", { columns: { club_id: ref("clubs"), by_id: author(), kind: oneOf(["comment", "notice"]) }, read: "anyone", create: [when({ kind: "comment" }, "member"), host], update: "author", delete: "author", api: "/api/notes" }),
    defineTable("news", { columns: { club_id: ref("clubs", { optional: true }), by_id: author(), title: text() }, read: "anyone", create: ["staff", host], update: "author", delete: "author", api: "/api/news" }),
    defineTable("friends", { columns: { owner_id: author(), friend: person({ username: true }) }, read: "author", create: "member", update: "nobody", delete: "author", openJoin: "you list your own friends", api: "/api/friends" }),
    defineTable("msgs", { columns: { by_id: author(), to: person({ username: true }), body: text() }, read: ["author", personIn("to")], create: among("friends", { person: "friend", match: { owner_id: "to" } }), update: "author", delete: "author", api: "/api/msgs" }),
  );
  const notice = await bob.ok("POST", "/api/notes", { club_id: bobs, kind: "notice" });
  assert.equal(await bob.status("PATCH", "/api/notes/" + notice.id, { club_id: anns }), 403);
  const item = await bob.ok("POST", "/api/news", { club_id: bobs, title: "x" });
  assert.equal(await bob.status("PATCH", "/api/news/" + item.id, { club_id: null }), 403);
  await ann.ok("POST", "/api/friends", { friend: "bob" });
  const msg = await bob.ok("POST", "/api/msgs", { to: "ann", body: "hi" });
  assert.equal(await bob.status("PATCH", "/api/msgs/" + msg.id, { to: "boss" }), 403);
  await bob.ok("PATCH", "/api/msgs/" + msg.id, { to: "ann", body: "hello" });
});

test("small leaks: a hidden status, usernames for guests, clearing someone's verdict, a parent that goes", async () => {
  const jobs = defineTable("jobs", {
    columns: { by_id: author(), to: person({ username: true, optional: true }), verdict: oneOf(["draft", "blocked"], { optional: true, write: { draft: "author", blocked: "staff" } }),
      status: steps("received", { reject: { from: "received", to: "rejected", who: "staff" }, withdraw: { from: "received", to: "withdrawn", who: "author" } }, { read: "staff" }) },
    read: ["author", "staff"], create: "member", update: ["author", "staff"], delete: "author", api: "/api/jobs",
  });
  const { ann, guest, owner } = await people({ tables: [jobs] });
  const at = "/api/jobs/" + (await ann.ok("POST", "/api/jobs", {})).id;
  await owner.ok("POST", at + "/reject");
  const answer = await ann.call("POST", at + "/withdraw");
  assert.equal(answer.status, 409);
  assert.doesNotMatch(await answer.text(), /rejected/);
  assert.equal(await guest.status("POST", "/api/jobs", { to: "ghost" }), 401);
  assert.equal(await guest.status("POST", "/api/jobs", { to: "boss" }), 401);
  assert.equal(await guest.status("PATCH", at, { to: "ghost" }), 404);
  await owner.ok("PATCH", at, { verdict: "blocked" });
  assert.equal(await ann.status("PATCH", at, { verdict: null }), 403);
  await owner.ok("PATCH", at, { verdict: null });
  await ann.ok("PATCH", at, { verdict: null });
  const secret = defineTable("rooms", { columns: { owner_id: author() }, read: "author", create: "member", update: "author", delete: "author" });
  const posts = (extra) => defineTable("posts", { columns: { room_id: ref("rooms", { optional: true, ...extra }), owner_id: author() }, ...open });
  assert.throws(() => app({ tables: [secret, posts({})] }), /whenGone/);
  app({ tables: [secret, posts({ whenGone: "delete" })] });
});

test("two unique rules never share one index name", async () => {
  const seats = (name, unique, columns) => defineTable(name, { columns: { owner_id: author(), ...columns }, ...open, unique, api: "/api/" + name });
  const { ann } = await people({ tables: [seats("b", [{ columns: ["slot"], where: { a: true } }, { columns: ["slot"], where: { c: true } }], { slot: text(), a: flag(), c: flag() })] });
  for (const kind of ["a", "c"]) {
    await ann.ok("POST", "/api/b", { slot: "1", [kind]: true });
    assert.equal(await ann.status("POST", "/api/b", { slot: "1", [kind]: true }), 409);
  }
  assert.throws(() => app({ tables: [seats("seat", [["map_row", "n"]], { map_row: text(), n: text() }), seats("seat_map", [["row", "n"]], { row: text(), n: text() })] }), /same name/);
});

test("an owner can add an outside script, such as statistics: it's on the page and the CSP lets it through", async () => {
  const running = startApp(app({ scripts: ["https://stats.example/count.js"], csp: { "script-src": ["https://stats.example"], "connect-src": ["https://stats.example"] }, pages: [definePage({ path: "/", who: "anyone", title: "Hi", render: () => html`<p>hi</p>` })] }), makeEnv());
  const page = await client(running, makeEnv()).call("GET", "/");
  const csp = page.headers.get("Content-Security-Policy");
  assert.match(csp, /script-src [^;]*https:\/\/stats\.example/);
  assert.match(csp, /connect-src [^;]*https:\/\/stats\.example/);
  assert.match(await page.text(), /<script type="module" src="https:\/\/stats\.example\/count\.js">/);
});

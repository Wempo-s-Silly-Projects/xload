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

// Project Experience core: html escaping and guards, routing, extensions.
import test from "node:test";
import assert from "node:assert/strict";
import {
  HttpError, checkRegistry, createRouter, defineModule, definePlugin, html, island, parseJsonSafely,
  raw, readJson, renderMarkdown, resolveExtensions, safeUrl, REASONS,
} from "../packages/experience/src/index.mjs";

test("html escapes interpolated text", () => {
  const name = `<img src=x onerror=alert(1)>"'&`;
  assert.equal(String(html`<p>${name}</p>`), "<p>&lt;img src=x onerror=alert(1)&gt;&quot;&#39;&amp;</p>");
});

test("html keeps nested html and raw() as markup, joins arrays", () => {
  const items = ["a", "<b>"].map((item) => html`<li>${item}</li>`);
  assert.equal(String(html`<ul>${items}${raw("<hr>")}</ul>`), "<ul><li>a</li><li>&lt;b&gt;</li><hr></ul>");
});

test("html rewrites unsafe URLs in URL attributes", () => {
  assert.equal(String(html`<a href="${"javascript:alert(1)"}">x</a>`), '<a href="#">x</a>');
  assert.equal(String(html`<a href="${"/ok?a=1&b=2"}">x</a>`), '<a href="/ok?a=1&amp;b=2">x</a>');
  assert.equal(safeUrl(" JaVaScRiPt:alert(1)"), "#");
  assert.equal(safeUrl("https://example.com/"), "https://example.com/");
});

test("html refuses interpolation into event handlers, unquoted attributes and script bodies", () => {
  assert.throws(() => html`<button onclick="${"x"}">`);
  assert.throws(() => html`<div class=${"x"}>`);
  assert.throws(() => html`<script>let a = ${"x"}</script>`);
  assert.throws(() => html`<style>a { color: ${"red"} }</style>`);
});

test("html allows script src and text that merely contains =", () => {
  assert.equal(String(html`<script type="module" src="${"/a.js"}"></script>`), '<script type="module" src="/a.js"></script>');
  assert.equal(String(html`<p>2 + 2 = ${4}</p>`), "<p>2 + 2 = 4</p>");
});

test("island() serialises props into an escaped attribute", () => {
  const out = String(island("counter", { start: 3, label: `"<x>` }));
  assert.match(out, /data-island="counter"/);
  assert.match(out, /data-props="\{&quot;start&quot;:3,&quot;label&quot;:&quot;\\&quot;&lt;x&gt;&quot;\}"/);
  assert.match(out, /data-load="visible"/);
  assert.throws(() => island("Bad Name", {}));
});

test("markdown renders a safe subset and shows raw HTML as text", () => {
  const out = String(renderMarkdown("# Hi\n\n**b** <script>x</script> [l](javascript:alert(1)) [ok](/a)"));
  assert.match(out, /<h1 id="hi">Hi<\/h1>|<h1>Hi<\/h1>/);
  assert.match(out, /<strong>b<\/strong>/);
  assert.match(out, /&lt;script&gt;/);
  assert.doesNotMatch(out, /javascript:/);
  assert.match(out, /<a href="\/a">ok<\/a>/);
});

test("readJson turns prototype keys into a 400", async () => {
  const request = new Request("https://x.test/", { method: "POST", headers: { "Content-Type": "application/json" }, body: '{"__proto__":{}}' });
  await assert.rejects(readJson(request), (error) => error instanceof HttpError && error.status === 400);
});

test("parseJsonSafely rejects prototype keys", () => {
  assert.throws(() => parseJsonSafely('{"__proto__":{"x":1}}'), /Forbidden key/);
  assert.throws(() => parseJsonSafely('{"a":{"constructor":1}}'), /Forbidden key/);
  assert.deepEqual(parseJsonSafely('{"a":1}'), { a: 1 });
});

test("router: params, specificity, 405 with Allow, HEAD falls back to GET", async () => {
  const router = createRouter();
  router.get("/posts/new", () => "new");
  router.get("/posts/:slug", (ctx) => "post:" + ctx.params.slug);
  router.post("/posts/:slug", () => "posted");
  const first = router.match("GET", "/posts/new").candidates[0];
  assert.equal(await first.route.handler({ params: first.params }), "new");
  const slug = router.match("GET", "/posts/hello").candidates[0];
  assert.equal(slug.params.slug, "hello");
  assert.ok(router.match("HEAD", "/posts/hello").candidates.length >= 1);
  const wrong = router.match("DELETE", "/posts/hello");
  assert.equal(wrong.candidates.length, 0);
  assert.deepEqual([...wrong.allowed].sort(), ["GET", "HEAD", "POST"]);
});

const mod = (id, deps = [], extra = {}) => defineModule({ id, deps, ...extra });
const plug = (id, requires = [], after = [], extra = {}) => definePlugin({ id, requires, after, ...extra });

test("checkRegistry orders by dependency and rejects bad graphs", () => {
  const ordered = checkRegistry({ modules: [mod("sessions", ["d1"]), mod("d1")], plugins: [plug("posts", ["d1"], ["accounts"]), plug("accounts", ["sessions"])] });
  assert.deepEqual(ordered.modules.map((m) => m.id), ["d1", "sessions"]);
  assert.deepEqual(ordered.plugins.map((p) => p.id), ["accounts", "posts"]);
  assert.throws(() => checkRegistry({ modules: [mod("a", ["b"]), mod("b", ["a"])] }), /cycle/);
  assert.throws(() => checkRegistry({ modules: [mod("a", ["x"])], plugins: [] }), /unknown module/);
  assert.throws(() => checkRegistry({ modules: [mod("a", ["p"])], plugins: [plug("p")] }), /can't depend on plugin/);
  assert.throws(() => checkRegistry({ modules: [mod("a"), mod("a")] }), /Two extensions/);
  assert.throws(() => checkRegistry({ modules: [], plugins: [plug("p", [], ["ghost"])] }), /unknown plugin/);
});

test("resolveExtensions: env off wins, stored beats default, dependents switch off", () => {
  const ordered = checkRegistry({ modules: [mod("d1"), mod("sessions", ["d1"])], plugins: [plug("accounts", ["sessions"]), plug("posts", ["d1"], ["accounts"])] });
  const base = resolveExtensions(ordered, {});
  assert.ok([...base.values()].every((state) => state.enabled));

  const envOff = resolveExtensions(ordered, { MODULE_SESSIONS: "off" });
  assert.deepEqual(envOff.get("sessions"), { kind: "module", enabled: false, reason: REASONS.ENV, stored: null });
  assert.equal(envOff.get("accounts").reason, REASONS.DEP);
  assert.equal(envOff.get("posts").enabled, false, "after is a hard dependency");
  assert.equal(envOff.get("d1").enabled, true);

  const stored = resolveExtensions(ordered, {}, new Map([["posts", false]]));
  assert.equal(stored.get("posts").enabled, false);
  assert.equal(stored.get("posts").reason, REASONS.STORED);
});

test("setupDone switches an extension off until its config exists", () => {
  const ordered = checkRegistry({ modules: [mod("mail", [], { setupDone: (env) => Boolean(env.MAIL_KEY) })] });
  assert.equal(resolveExtensions(ordered, {}).get("mail").reason, REASONS.SETUP);
  assert.equal(resolveExtensions(ordered, { MAIL_KEY: "k" }).get("mail").enabled, true);
});

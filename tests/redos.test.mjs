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

// Regression tests for the CodeQL alerts fixed on 2026-12-17: polynomial
// regexes (js/polynomial-redos) in html``, markdown and fillPattern, and
// check-then-use file races (js/file-system-race) in `xload dev` / `sync`.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { html, renderInline, renderMarkdown, slugify } from "../packages/experience/src/index.mjs";
import { fillPattern } from "../packages/frontload/src/pattern.mjs";
import { folderAssets } from "../packages/xload/src/cli/dev.mjs";
import { writeHeaders } from "../packages/xload/src/cli/sync.mjs";

const N = 50_000;
// The old regexes took seconds to minutes on these; linear code takes ms.
const fast = (label, fn) => {
  const start = performance.now();
  fn();
  const ms = performance.now() - start;
  assert.ok(ms < 1000, `${label} took ${Math.round(ms)}ms`);
};

async function tempDir(t) {
  const dir = await mkdtemp(join(tmpdir(), "xload-redos-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

test("hostile inputs stay linear", () => {
  fast("markdown [[[", () => renderMarkdown("[".repeat(N) + "]x"));
  fast("markdown ![", () => renderMarkdown("![".repeat(N)));
  fast("markdown *a", () => renderInline("*a ".repeat(N)));
  fast("markdown _a", () => renderInline("_a ".repeat(N)));
  fast("markdown backticks", () => renderInline("`a``b```c".repeat(N / 10)));
  fast("markdown ](", () => renderInline("[a](" + "x".repeat(N)));
  fast("slugify dashes", () => slugify("-".repeat(N) + "a" + "!".repeat(N)));
  fast("html handler spaces", () => assert.throws(() => html([`<b onclick=${" ".repeat(N)}x${"=".repeat(N)}`, ">"], "v")));
  fast("html handler then quote", () => html([`<b onx=${" ".repeat(2 * N)}""`, ">"], "v"));
  fast("html spaces, no handler", () => html([`<b title="${" =".repeat(N)}x`, '">'], "v"));
  fast("fillPattern slashes", () => fillPattern("/*rest", { rest: "/".repeat(N) + "x" + "/".repeat(N) }));
});

test("inline markdown keeps its old output", () => {
  assert.equal(renderInline("``a`"), "<code>&#96;a</code>");
  assert.equal(renderInline("`` a ` b ``"), "<code>a &#96; b</code>");
  assert.equal(renderInline("``x"), "&#96;&#96;x");
  assert.equal(renderInline("[a [b](/c)"), '<a href="/c">a [b</a>');
  assert.equal(renderInline("![x](/i.png) **b** *e* _u_ [l](javascript:x)"),
    '<img src="/i.png" alt="x" loading="lazy"> <strong>b</strong> <em>e</em> <em>u</em> <a href="#">l</a>');
  assert.equal(renderInline("* no * [](x) [a] (b) __u__"), "* no * [](x) [a] (b) _<em>u</em>_");
  assert.equal(slugify("--Hello, World!--"), "hello-world");
});

test("html still refuses every on* handler form", () => {
  assert.throws(() => html`<b onclick=${"x"}>`);
  assert.throws(() => html`<b ONCLICK = '${"x"}'>`);
  assert.throws(() => html`<b data-x="1" onmouseover="a=1;${"x"}">`);
  assert.equal(String(html`<b title="on=1" data-x="${"y"}">`), '<b title="on=1" data-x="y">');
  assert.equal(String(html`<b class="x" title="${"onclick="}">`), '<b class="x" title="onclick=">');
});

test("fillPattern trims trailing slashes", () => {
  assert.equal(fillPattern("/files/*rest", { rest: "a/b//" }), "/files/a/b");
  assert.equal(fillPattern("/*rest", { rest: "//" }), "/");
});

test("writeHeaders writes a missing _headers and leaves a hand-written one", async (t) => {
  const root = await tempDir(t);
  const app = { extensions: { plugins: [] } };
  assert.equal(await writeHeaders(root, app), true);
  assert.match(await readFile(join(root, "public", "_headers"), "utf8"), /content-security-policy/i);
  await writeFile(join(root, "public", "_headers"), "/*\n  X-Mine: 1\n");
  assert.equal(await writeHeaders(root, app), false);
  assert.equal(await readFile(join(root, "public", "_headers"), "utf8"), "/*\n  X-Mine: 1\n");
});

test("folderAssets 404s a folder without index.html", async (t) => {
  const root = await tempDir(t);
  await mkdir(join(root, "empty"));
  await writeFile(join(root, "a.txt"), "hi");
  const assets = folderAssets(root);
  assert.equal((await assets.fetch(new Request("http://x/empty"))).status, 404);
  assert.equal(await (await assets.fetch(new Request("http://x/a.txt"))).text(), "hi");
});

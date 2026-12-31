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

// The xload CLI: dev helpers, build (prerender) and `xload new`.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { folderAssets, memoryLimiter, parseDevVars, parseRateLimits } from "../packages/xload/src/cli/dev.mjs";
import { build, outputFile } from "../packages/xload/src/cli/build.mjs";
import { create, listTemplates } from "../packages/xload/src/cli/new.mjs";

const templateDir = (name) => fileURLToPath(new URL("../templates/" + name, import.meta.url));

async function tempDir(t) {
  const dir = await mkdtemp(join(tmpdir(), "xload-test-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

test("parseDevVars reads KEY=value lines and strips quotes", () => {
  assert.deepEqual(parseDevVars('A=1\n# c\nB = "two"\nbad line\nC=\'x=y\''), { A: "1", B: "two", C: "x=y" });
});

test("parseRateLimits reads [[ratelimits]] blocks only", () => {
  const toml = `name = "app"\n[[ratelimits]]\nname = "SIGNIN"\nnamespace_id = "1"\n  [ratelimits.simple]\n  limit = 3 # per window\n  period = 10\n[[d1_databases]]\nname = "NOT_A_LIMITER"\n[[ratelimits]]\nname = "WRITE"\n`;
  assert.deepEqual(parseRateLimits(toml), [{ name: "SIGNIN", limit: 3, period: 10 }, { name: "WRITE", limit: 10, period: 60 }]);
});

test("memoryLimiter allows `limit` calls per key per window", async () => {
  let now = 0;
  const limiter = memoryLimiter({ limit: 2, period: 10 }, () => now);
  const tries = async (key) => (await limiter.limit({ key })).success;
  assert.deepEqual([await tries("a"), await tries("a"), await tries("a"), await tries("b")], [true, true, false, true]);
  now = 10_000;
  assert.equal(await tries("a"), true);
});

test("folderAssets serves files and refuses traversal and _headers", async () => {
  const assets = folderAssets(join(templateDir("static-blog"), "public"));
  const get = (path) => assets.fetch(new Request("http://x.test" + path));
  const css = await get("/styles.css");
  assert.equal(css.status, 200);
  assert.match(css.headers.get("Content-Type"), /text\/css/);
  for (const path of ["/../app.mjs", "/%2e%2e/app.mjs", "/%2E%2E%2Fapp.mjs", "/_headers", "/%E0%A4%A"]) {
    assert.equal((await get(path)).status, 404, path);
  }
});

test("outputFile maps paths into dist and refuses escapes", () => {
  assert.equal(outputFile("/out", "/"), join("/out", "index.html"));
  assert.equal(outputFile("/out", "/posts/hi"), join("/out", "posts", "hi", "index.html"));
  for (const path of ["posts", "/..", "/%2e%2e/x", "/a/%2F/b", "/a//b", "/a%5C..", "/a%00"]) {
    assert.throws(() => outputFile("/out", path), /outside dist/, path);
  }
});

test("build prerenders the static blog, skips drafts and writes a 404 page", async (t) => {
  const outDir = await tempDir(t);
  await build(templateDir("static-blog"), { outDir, quiet: true });
  assert.ok(existsSync(join(outDir, "index.html")));
  assert.ok(existsSync(join(outDir, "posts", "hello-xload", "index.html")));
  assert.ok(existsSync(join(outDir, "404.html")));
  assert.ok(!existsSync(join(outDir, "posts", "a-draft")), "drafts aren't published");
  const home = await readFile(join(outDir, "index.html"), "utf8");
  assert.doesNotMatch(home, /a-draft/);
  const headers = await readFile(join(outDir, "_headers"), "utf8");
  assert.match(headers, /Content-Security-Policy: .*script-src 'self' 'sha256-/i);
});

test("xload new: empty app and from a template, refuses non-empty dirs and unknown templates", async (t) => {
  const dir = await tempDir(t);
  assert.ok((await listTemplates()).includes("dynamic-blog"));
  const empty = await create(join(dir, "My App"));
  assert.deepEqual((await readdir(empty)).sort(), [".gitignore", "app.mjs", "package.json", "public", "wrangler.toml"]);
  assert.equal(JSON.parse(await readFile(join(empty, "package.json"), "utf8")).name, "my-app");
  const blog = await create(join(dir, "blog"), { template: "dynamic-blog" });
  assert.ok(existsSync(join(blog, "plugins", "posts.mjs")));
  assert.ok(!existsSync(join(blog, "node_modules")));
  assert.match(JSON.parse(await readFile(join(blog, "package.json"), "utf8")).dependencies.xload, /^link:/);
  // Whoever made the app picks its license: ours isn't left behind in it.
  for (const made of [empty, blog]) assert.equal("license" in JSON.parse(await readFile(join(made, "package.json"), "utf8")), false);
  for (const file of ["app.mjs", "public/styles.css", "plugins/posts.mjs", "public/write.js"]) {
    const text = await readFile(join(blog, file), "utf8");
    assert.doesNotMatch(text, /SPDX|Affero|Copyright/, file);
    assert.ok(text.length > 100 && !text.startsWith("\n"), file);
  }
  await assert.rejects(create(blog), /isn't empty/);
  await assert.rejects(create(join(dir, "x"), { template: "../escape" }), /No template/);
});

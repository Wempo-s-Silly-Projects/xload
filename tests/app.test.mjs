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

// The whole stack through app.fetch: the dynamic-blog template on an
// in-memory node:sqlite D1 (setup, sign-in, CSRF, posts, rate limits, CSP).
import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import app from "../templates/dynamic-blog/app.mjs";
import { NodeD1 } from "../packages/xload/src/cli/d1-node.mjs";
import { folderAssets, memoryLimiter } from "../packages/xload/src/cli/dev.mjs";

const ORIGIN = "https://blog.test";
const template = (path) => fileURLToPath(new URL("../templates/dynamic-blog/" + path, import.meta.url));

function makeEnv(extra = {}) {
  const db = new NodeD1(":memory:");
  db.applyMigrations(template("migrations"));
  return {
    DB: db,
    ASSETS: folderAssets(template("public")),
    PASSWORD_PEPPER: randomBytes(32).toString("hex"),
    SETUP_SECRET: randomBytes(32).toString("hex"),
    SIGNIN_LIMITER: memoryLimiter({ limit: 10, period: 60 }),
    WRITE_LIMITER: memoryLimiter({ limit: 20, period: 60 }),
    ...extra,
  };
}

// A tiny cookie-keeping client.
function client(env) {
  let cookie = "";
  let csrf = "";
  const call = async (path, { method = "GET", body, headers = {} } = {}) => {
    const response = await app.fetch(new Request(ORIGIN + path, {
      method,
      redirect: "manual",
      headers: {
        Origin: ORIGIN,
        ...(cookie ? { Cookie: cookie } : {}),
        ...(csrf ? { "X-CSRF-Token": csrf } : {}),
        ...(body ? { "Content-Type": "application/json" } : {}),
        ...headers,
      },
      body: body ? JSON.stringify(body) : undefined,
    }), env, { waitUntil() {} });
    const setCookie = response.headers.getSetCookie()[0];
    if (setCookie) cookie = setCookie.split(";")[0];
    return response;
  };
  return {
    call,
    async refreshCsrf() {
      const page = await (await call("/")).text();
      csrf = /name="csrf-token" content="([^"]*)"/.exec(page)?.[1] ?? "";
      return csrf;
    },
    dropCsrf() { csrf = ""; },
  };
}

async function setUpOwner(env) {
  const browser = client(env);
  const response = await browser.call("/api/accounts/setup", {
    method: "POST", body: { secret: env.SETUP_SECRET, username: "wempo", password: "correct horse battery" },
  });
  assert.equal(response.status, 201);
  await browser.refreshCsrf();
  return browser;
}

test("home renders with the empty state, security headers and the import-map hash in the CSP", async () => {
  const response = await client(makeEnv()).call("/");
  assert.equal(response.status, 200);
  const body = await response.text();
  assert.match(body, /Nothing here yet/);
  assert.match(body, /<script type="importmap">/);
  const csp = response.headers.get("Content-Security-Policy");
  assert.match(csp, /script-src 'self' 'sha256-[A-Za-z0-9+/=]+'/);
  assert.match(csp, /frame-ancestors 'none'/);
  assert.equal(response.headers.get("X-Content-Type-Options"), "nosniff");
});

test("setup creates exactly one owner, then /setup is gone", async () => {
  const env = makeEnv();
  const wrong = await client(env).call("/api/accounts/setup", { method: "POST", body: { secret: "x".repeat(64), username: "eve", password: "correct horse battery" } });
  assert.equal(wrong.status, 403);
  await setUpOwner(env);
  assert.equal((await client(env).call("/setup")).status, 404);
  const again = await client(env).call("/api/accounts/setup", { method: "POST", body: { secret: env.SETUP_SECRET, username: "eve", password: "correct horse battery" } });
  assert.equal(again.status, 404);
});

test("/setup is 404 when SETUP_SECRET is missing or short", async () => {
  assert.equal((await client(makeEnv({ SETUP_SECRET: "short" })).call("/setup")).status, 404);
});

test("sign in: wrong password and unknown user give the same 401, right one sets a __Host- cookie", async () => {
  const env = makeEnv();
  await setUpOwner(env);
  const browser = client(env);
  const bad = await browser.call("/api/accounts/signin", { method: "POST", body: { username: "wempo", password: "wrong wrong wrong" } });
  const ghost = await browser.call("/api/accounts/signin", { method: "POST", body: { username: "nobody", password: "wrong wrong wrong" } });
  assert.equal(bad.status, 401);
  assert.deepEqual(await bad.json(), await ghost.json());
  const good = await browser.call("/api/accounts/signin", { method: "POST", body: { username: "WEMPO", password: "correct horse battery" } });
  assert.equal(good.status, 200);
  assert.match(good.headers.get("Set-Cookie"), /^__Host-xload-session=[^;]+;.*HttpOnly.*Secure.*SameSite=Lax/i);
});

test("posts: owner writes with CSRF, readers see escaped markdown, cross-site and token-less writes fail", async () => {
  const env = makeEnv();
  const owner = await setUpOwner(env);
  const body = { title: "Hi <b>there</b>", body: "**bold** <script>alert(1)</script> [x](javascript:alert(1))" };

  owner.dropCsrf();
  assert.equal((await owner.call("/api/posts", { method: "POST", body })).status, 403);
  await owner.refreshCsrf();
  assert.equal((await owner.call("/api/posts", { method: "POST", body, headers: { Origin: "https://evil.test" } })).status, 403);

  const created = await owner.call("/api/posts", { method: "POST", body });
  assert.equal(created.status, 201);
  const { slug } = await created.json();
  assert.equal(slug, "hi-b-there-b");

  const page = await (await client(env).call("/posts/" + slug)).text();
  assert.match(page, /<h1>Hi &lt;b&gt;there&lt;\/b&gt;<\/h1>/);
  assert.match(page, /<strong>bold<\/strong>/);
  assert.match(page, /&lt;script&gt;/);
  assert.doesNotMatch(page, /javascript:/);
  assert.doesNotMatch(page, /data-delete-post/, "readers don't get the delete button");

  const second = await (await owner.call("/api/posts", { method: "POST", body })).json();
  assert.notEqual(second.slug, slug, "same title gets a fresh slug");
});

test("posts: anonymous writes are 401, /write redirects to /signin, delete works for the owner", async () => {
  const env = makeEnv();
  const owner = await setUpOwner(env);
  assert.equal((await client(env).call("/api/posts", { method: "POST", body: { title: "x", body: "y" } })).status, 401);
  const write = await client(env).call("/write");
  assert.equal(write.status, 303);
  assert.equal(write.headers.get("Location"), "/signin");
  const { slug } = await (await owner.call("/api/posts", { method: "POST", body: { title: "Bye", body: "soon" } })).json();
  assert.equal((await owner.call("/api/posts/" + slug, { method: "DELETE" })).status, 200);
  assert.equal((await client(env).call("/posts/" + slug)).status, 404);
  assert.equal((await owner.call("/api/posts/" + slug, { method: "DELETE" })).status, 404);
});

test("sign-in is rate limited, and a missing limiter fails closed with 503", async () => {
  const env = makeEnv();
  const browser = client(env);
  const statuses = [];
  for (let i = 0; i < 11; i += 1) {
    statuses.push((await browser.call("/api/accounts/signin", { method: "POST", body: { username: "wempo", password: "wrong wrong wrong" } })).status);
  }
  assert.deepEqual(statuses.slice(-2), [401, 429]);
  const noLimiter = makeEnv({ SIGNIN_LIMITER: undefined });
  const response = await client(noLimiter).call("/api/accounts/signin", { method: "POST", body: { username: "wempo", password: "wrong wrong wrong" } });
  assert.equal(response.status, 503);
});

test("PLUGIN_POSTS=off removes the plugin's pages and routes", async () => {
  const env = makeEnv({ PLUGIN_POSTS: "off" });
  assert.equal((await client(env).call("/")).status, 404);
  assert.equal((await client(env).call("/api/posts", { method: "POST", body: {} })).status, 404);
  assert.equal((await client(env).call("/about")).status, 200);
});

test("unknown API paths are JSON 404s, unknown pages are HTML 404s, wrong methods are 405", async () => {
  const browser = client(makeEnv());
  const api = await browser.call("/api/nope");
  assert.equal(api.status, 404);
  assert.equal((await api.json()).code, "not_found");
  const page = await browser.call("/nope", { headers: { Accept: "text/html", "Sec-Fetch-Dest": "document" } });
  assert.equal(page.status, 404);
  assert.match(page.headers.get("Content-Type"), /text\/html/);
  const wrong = await browser.call("/about", { method: "PUT", body: {} });
  assert.equal(wrong.status, 405);
  assert.match(wrong.headers.get("Allow"), /GET/);
});

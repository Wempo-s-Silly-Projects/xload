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

// Test helpers: an app on an in-memory database, and people using it.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NodeD1 } from "../packages/xload/src/cli/d1-node.mjs";
import { memoryLimiter } from "../packages/xload/src/cli/dev.mjs";
import { writeMigrations, writeTableMigrations } from "../packages/xload/src/cli/sync.mjs";
export { accounts } from "../packages/xload/src/plugins/accounts.mjs";

const ORIGIN = "https://app.test";
const PASSWORD = "correct horse battery";

export const makeEnv = () => ({
  DB: new NodeD1(":memory:"),
  PASSWORD_PEPPER: randomBytes(32).toString("hex"),
  SETUP_SECRET: randomBytes(32).toString("hex"),
  SIGNIN_LIMITER: memoryLimiter({ limit: 100, period: 60 }),
  WRITE_LIMITER: memoryLimiter({ limit: 500, period: 60 }),
});

// The same path a real app takes: `xload sync` writes migrations, they run.
export function startApp(app, env) {
  const ready = (async () => {
    const root = mkdtempSync(join(tmpdir(), "xload-"));
    try {
      await writeMigrations(root, app);
      await writeTableMigrations(root, app);
      env.DB.applyMigrations(join(root, "migrations"));
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  })();
  return { fetch: async (...args) => (await ready, app.fetch(...args)) };
}

export function client(app, env) {
  let cookie = "";
  let token = "";
  const self = {
    async call(method, path, body, headers = {}) {
      const isForm = body instanceof FormData;
      const response = await app.fetch(new Request(ORIGIN + path, {
        method, redirect: "manual", body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
        headers: {
          Origin: ORIGIN, ...(cookie ? { Cookie: cookie } : {}), ...(token ? { "X-CSRF-Token": token } : {}),
          ...(body !== undefined && !isForm ? { "Content-Type": "application/json" } : {}), ...headers,
        },
      }), env, { waitUntil() {} });
      const set = response.headers.getSetCookie()[0];
      if (set) {
        cookie = set.split(";")[0];
        token = "";
        await self.csrf();
      }
      return response;
    },
    async csrf() {
      const page = await (await self.call("GET", "/signin")).text();
      token = /name="csrf-token" content="([^"]*)"/.exec(page)?.[1] ?? "";
    },
    status: async (...args) => (await self.call(...args)).status,
    async ok(...args) {
      const response = await self.call(...args);
      const text = await response.text();
      assert.ok(response.ok, `${args[0]} ${args[1]} answered ${response.status}: ${text}`);
      return JSON.parse(text);
    },
    id: async () => (await self.ok("GET", "/api/accounts/me")).user.id,
    async signUp(username) {
      await self.ok("POST", "/api/accounts/signup", { username, password: PASSWORD });
      return self;
    },
    async setUp(username) {
      await self.ok("POST", "/api/accounts/setup", { secret: env.SETUP_SECRET, username, password: PASSWORD });
      return self;
    },
  };
  return self;
}

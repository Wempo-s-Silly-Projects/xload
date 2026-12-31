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

// Every .js/.mjs/.css file carries the AGPL notice + SPDX lines
// (`pnpm headers` adds any that are missing).
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { extname, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { hasHeader, headerFor, sourceFiles, withHeader } from "../scripts/license-headers.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));

test("every source file has the license header", async () => {
  const missing = [];
  for (const file of await sourceFiles()) {
    if (!hasHeader(await readFile(file, "utf8"), extname(file))) missing.push(relative(ROOT, file));
  }
  assert.deepEqual(missing, [], "run `pnpm headers`");
});

test("withHeader keeps a #! line first and doesn't double up", () => {
  const fixed = withHeader("#!/usr/bin/env node\nconsole.log(1);\n", ".mjs");
  assert.ok(fixed.startsWith("#!/usr/bin/env node\n// Copyright 2026 ItsWempo\n"));
  assert.equal(withHeader(fixed, ".mjs"), fixed);
  assert.ok(headerFor(".css").startsWith("/*\n * Copyright"));
  assert.match(headerFor(".js"), /SPDX-License-Identifier: AGPL-3\.0-or-later/);
});

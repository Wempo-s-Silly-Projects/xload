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

// Every .js/.mjs/.css file in Project Xload starts with the AGPL notice and
// two SPDX lines. `node scripts/license-headers.mjs` lists files missing it
// (exit 1); `--fix` adds it (after a #! line when there is one).
import { readdir, readFile, writeFile } from "node:fs/promises";
import { extname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const SKIP = new Set(["node_modules", "dist", ".xload", ".wrangler", ".git", "_xload"]);
const EXTENSIONS = new Set([".js", ".mjs", ".css"]);

export const NOTICE = [
  "Copyright 2026 ItsWempo",
  "",
  "This file is part of Project Xload.",
  "",
  "Project Xload is free software: you can redistribute it and/or modify it",
  "under the terms of the GNU Affero General Public License as published by",
  "the Free Software Foundation, either version 3 of the License, or",
  "(at your option) any later version. Apps made with Xload may have any",
  "license: see LICENSE-APPS.md.",
  "",
  "This program is distributed in the hope that it will be useful, but",
  "WITHOUT ANY WARRANTY; without even the implied warranty of",
  "MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the",
  "GNU Affero General Public License for more details.",
  "",
  "You should have received a copy of the",
  "GNU Affero General Public License along with this program.  If not,",
  "see <https://www.gnu.org/licenses/>.",
  "SPDX-License-Identifier: AGPL-3.0-or-later",
  "SPDX-FileCopyrightText: 2026 ItsWempo",
];

export function headerFor(extension) {
  if (extension === ".css") return "/*\n" + NOTICE.map((line) => (line ? " * " + line : " *")).join("\n") + "\n */\n\n";
  return NOTICE.map((line) => (line ? "// " + line : "//")).join("\n") + "\n\n";
}

export function hasHeader(text, extension) {
  const body = text.startsWith("#!") ? text.slice(text.indexOf("\n") + 1) : text;
  return body.startsWith(headerFor(extension));
}

export function withHeader(text, extension) {
  if (hasHeader(text, extension)) return text;
  if (text.startsWith("#!")) {
    const cut = text.indexOf("\n") + 1;
    return text.slice(0, cut) + headerFor(extension) + text.slice(cut);
  }
  return headerFor(extension) + text;
}

export async function sourceFiles(dir = ROOT) {
  const found = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (SKIP.has(entry.name)) continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) found.push(...await sourceFiles(path));
    else if (EXTENSIONS.has(extname(entry.name))) found.push(path);
  }
  return found.sort();
}

async function main() {
  const fix = process.argv.includes("--fix");
  const missing = [];
  for (const file of await sourceFiles()) {
    const extension = extname(file);
    const text = await readFile(file, "utf8");
    if (hasHeader(text, extension)) continue;
    if (fix) await writeFile(file, withHeader(text, extension));
    missing.push(relative(ROOT, file));
  }
  for (const file of missing) console.log((fix ? "added: " : "missing: ") + file);
  if (!fix && missing.length) process.exitCode = 1;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main();

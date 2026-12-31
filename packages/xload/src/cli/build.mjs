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

// `xload build`: prerender every page with prerender: true into dist/,
// next to a copy of public/. The result is a plain static folder: deploy it
// with Workers static assets, or any static host. Full-stack apps still
// deploy the Worker (wrangler deploy); prerendered pages then load faster.
import { cp, mkdir, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fillPattern } from "@xload/frontload/pattern";
import { resolveExtensions } from "@xload/experience";
import { sync } from "./sync.mjs";

const ORIGIN = "http://localhost";

// outputFile("/posts/hello") -> dist/posts/hello/index.html
// Segments are checked AFTER decoding, so "%2e%2e" or "%2F" can't climb out.
export function outputFile(outDir, path) {
  if (!path.startsWith("/")) throw new Error("Refusing to write outside dist/: " + path);
  if (path === "/") return join(outDir, "index.html");
  const segments = path.slice(1).split("/").map((segment) => {
    const decoded = decodeURIComponent(segment);
    if (!decoded || decoded === "." || decoded === ".." || /[/\\\0]/.test(decoded)) {
      throw new Error("Refusing to write outside dist/: " + path);
    }
    return decoded;
  });
  return join(outDir, ...segments, "index.html");
}

export async function prerenderPaths(app, env = {}) {
  const states = resolveExtensions(app.extensions, env);
  const paths = [];
  for (const { page, owner } of app.pages()) {
    if (!page.prerender || (owner && !states.get(owner).enabled)) continue;
    if (!page.paths) {
      paths.push(page.path);
      continue;
    }
    for (const params of await page.paths()) paths.push(fillPattern(page.path, params));
  }
  return [...new Set(paths)];
}

export async function build(root = process.cwd(), { outDir = join(root, "dist"), env = {}, quiet = false } = {}) {
  const log = quiet ? () => {} : (...args) => console.log(...args);
  const app = await sync(root, { quiet });
  await rm(outDir, { recursive: true, force: true });
  await mkdir(outDir, { recursive: true });
  if (existsSync(join(root, "public"))) await cp(join(root, "public"), outDir, { recursive: true });
  const buildEnv = { XLOAD_BUILD: "1", ...env };
  const failures = [];
  const written = [];
  for (const path of await prerenderPaths(app, buildEnv)) {
    const response = await app.fetch(new Request(ORIGIN + path, { headers: { "Sec-Fetch-Dest": "document" } }), buildEnv);
    if (response.status !== 200) {
      failures.push(`${path} answered ${response.status}`);
      continue;
    }
    const file = outputFile(outDir, path);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, await response.text());
    written.push(path);
    log(`page: ${path}`);
  }
  const missing = await app.fetch(new Request(ORIGIN + "/__xload_not_found__", { headers: { "Sec-Fetch-Dest": "document" } }), buildEnv);
  await writeFile(join(outDir, "404.html"), await missing.text());
  if (failures.length) throw new Error("Some pages didn't build:\n  " + failures.join("\n  "));
  log(`built ${written.length} page(s) into ${outDir}`);
  return written;
}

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

// `xload dev`: a local server that runs your app.mjs in Node, no Cloudflare
// account needed. env comes from .dev.vars (KEY=value lines), the DB binding
// is a node:sqlite file at .xload/dev.sqlite with migrations/ applied, and
// ASSETS serves public/. For exact Workers behaviour use `pnpm wrangler dev`.
// Restart after changing app.mjs (no watcher, on purpose: no magic).
import { createServer } from "node:http";
import { existsSync, readFileSync } from "node:fs";
import { mkdir, readFile } from "node:fs/promises";
import { extname, join, normalize, sep } from "node:path";
import { Readable } from "node:stream";
import { sync } from "./sync.mjs";
import { NodeD1 } from "./d1-node.mjs";

const TYPES = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png",
  ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp", ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8", ".xml": "application/xml", ".woff2": "font/woff2",
};

export function parseDevVars(text) {
  const vars = {};
  for (const line of String(text).split(/\r?\n/)) {
    const match = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/.exec(line);
    if (match) vars[match[1]] = match[2].replace(/^(["'])(.*)\1$/, "$2");
  }
  return vars;
}

// Reads the [[ratelimits]] blocks of wrangler.toml: name, plus limit and
// period from [ratelimits.simple]. A tiny reader for this one shape, not TOML.
export function parseRateLimits(toml) {
  const blocks = [];
  let current = null;
  for (const rawLine of String(toml).split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, "").trim();
    if (!line) continue;
    if (line.startsWith("[")) {
      if (line === "[[ratelimits]]") blocks.push((current = {}));
      else if (line !== "[ratelimits.simple]") current = null;
      continue;
    }
    const match = current && /^([A-Za-z_]+)\s*=\s*"?([^"]*)"?$/.exec(line);
    if (match) current[match[1]] = match[2];
  }
  return blocks
    .filter((block) => block.name)
    .map((block) => ({ name: block.name, limit: Number(block.limit) || 10, period: Number(block.period) || 60 }));
}

// A Workers-rate-limit-shaped binding kept in memory: `limit` calls per key
// per `period` seconds (a fixed window; close enough for local dev).
export function memoryLimiter({ limit, period }, now = () => Date.now()) {
  const windows = new Map();
  return {
    async limit({ key }) {
      const time = now();
      const window = windows.get(key);
      if (!window || time - window.start >= period * 1000) {
        windows.set(key, { start: time, count: 1 });
        return { success: true };
      }
      window.count += 1;
      return { success: window.count <= limit };
    },
  };
}

// A Workers-ASSETS-shaped binding over a folder. Paths can't leave it.
export function folderAssets(dir) {
  return {
    async fetch(request) {
      let pathname;
      try {
        pathname = decodeURIComponent(new URL(request.url).pathname);
      } catch {
        return new Response("Not found", { status: 404 });
      }
      const file = normalize(join(dir, pathname));
      if (!file.startsWith(normalize(dir) + sep) || pathname.split("/").includes("_headers")) {
        return new Response("Not found", { status: 404 });
      }
      const candidates = [file, join(file, "index.html")];
      // Read straight away (no stat first): a folder or a missing file just
      // fails the read, so there is no check-then-use race.
      for (const candidate of candidates) {
        const body = await readFile(candidate).catch(() => null);
        if (body) {
          return new Response(body, {
            headers: { "Content-Type": TYPES[extname(candidate).toLowerCase()] ?? "application/octet-stream" },
          });
        }
      }
      return new Response("Not found", { status: 404 });
    },
  };
}

export async function dev(root = process.cwd(), { port = 8787, binding = "DB" } = {}) {
  const app = await sync(root);
  const vars = existsSync(join(root, ".dev.vars")) ? parseDevVars(readFileSync(join(root, ".dev.vars"), "utf8")) : {};
  await mkdir(join(root, ".xload"), { recursive: true });
  const db = new NodeD1(join(root, ".xload", "dev.sqlite"));
  for (const file of db.applyMigrations(join(root, "migrations"))) console.log(`dev db: applied ${file}`);
  const wranglerToml = join(root, "wrangler.toml");
  const limiters = existsSync(wranglerToml) ? parseRateLimits(readFileSync(wranglerToml, "utf8")) : [];
  const env = {
    ...vars,
    ...Object.fromEntries(limiters.map((spec) => [spec.name, memoryLimiter(spec)])),
    [binding]: db,
    ASSETS: folderAssets(join(root, "public")),
  };
  const server = createServer(async (req, res) => {
    try {
      const url = `http://${req.headers.host ?? "localhost"}${req.url}`;
      const hasBody = !["GET", "HEAD"].includes(req.method);
      const request = new Request(url, {
        method: req.method,
        headers: Object.entries(req.headers).flatMap(([key, value]) => (Array.isArray(value) ? value.map((v) => [key, v]) : [[key, value]])),
        body: hasBody ? Readable.toWeb(req) : undefined,
        duplex: hasBody ? "half" : undefined,
      });
      const response = await app.fetch(request, env, { waitUntil: () => {} });
      const headers = [...response.headers].filter(([key]) => key !== "set-cookie");
      for (const cookie of response.headers.getSetCookie()) headers.push(["set-cookie", cookie]);
      res.writeHead(response.status, headers.flat());
      if (response.body) Readable.fromWeb(response.body).pipe(res);
      else res.end();
    } catch (error) {
      console.error(error);
      if (res.headersSent) res.destroy(error);
      else res.writeHead(500).end("xload dev: " + error.message);
    }
  });
  await new Promise((resolve) => server.listen(port, resolve));
  console.log(`xload dev: http://localhost:${port}`);
  return server;
}

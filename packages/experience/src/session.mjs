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

// Project Experience: D1-backed sessions with a per-session CSRF token.
//
// The browser holds a random token in an HttpOnly, Secure, SameSite=Lax,
// __Host- cookie. The database holds only its SHA-256, so a leaked table
// cannot sign anyone in. Every session row carries its own CSRF token; the
// page shell exposes it in <meta name="csrf-token"> and Frontload's api()
// sends it back as X-CSRF-Token on every write.
//
// Table (Xload's own migration, written by `xload sync`):
//   xload_sessions(token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL,
//                  csrf TEXT NOT NULL, created_at INTEGER, expires_at INTEGER)
import { cookieValue, serializeCookie } from "./cookies.mjs";
import { equalConstantTime, nowSeconds, randomToken, sha256Hex } from "./crypto.mjs";
import { HttpError } from "./http.mjs";

export const SESSION_COOKIE = "__Host-xload-session";
export const SESSION_TTL_SECONDS = 30 * 24 * 60 * 60;
const TOKEN_SHAPE = /^[A-Za-z0-9_-]{43}$/;
const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

export const SESSIONS_MIGRATION = `CREATE TABLE IF NOT EXISTS xload_sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  csrf TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS xload_sessions_user ON xload_sessions(user_id);
CREATE INDEX IF NOT EXISTS xload_sessions_expiry ON xload_sessions(expires_at);
`;

export function createSessions({ cookieName = SESSION_COOKIE, ttl = SESSION_TTL_SECONDS } = {}) {
  async function read(request, db) {
    const token = cookieValue(request, cookieName);
    if (!token || !TOKEN_SHAPE.test(token)) return null;
    const row = await db.prepare(
      "SELECT user_id, csrf, expires_at FROM xload_sessions WHERE token_hash = ? AND expires_at > ?",
    ).bind(await sha256Hex(token), nowSeconds()).first();
    return row ? { userId: row.user_id, csrf: row.csrf, expiresAt: row.expires_at } : null;
  }

  // start(db, userId) -> { cookie, csrf }: put cookie on the response.
  async function start(db, userId) {
    if (typeof userId !== "string" || !userId) throw new TypeError("start() needs a user id string");
    const token = randomToken(32);
    const csrf = randomToken(32);
    const now = nowSeconds();
    await db.prepare(
      "INSERT INTO xload_sessions (token_hash, user_id, csrf, created_at, expires_at) VALUES (?, ?, ?, ?, ?)",
    ).bind(await sha256Hex(token), userId, csrf, now, now + ttl).run();
    return { cookie: serializeCookie(cookieName, token, { maxAge: ttl }), csrf };
  }

  // end(request, db) -> the clearing cookie (also deletes the row).
  async function end(request, db) {
    const token = cookieValue(request, cookieName);
    if (token && TOKEN_SHAPE.test(token)) {
      await db.prepare("DELETE FROM xload_sessions WHERE token_hash = ?").bind(await sha256Hex(token)).run();
    }
    return serializeCookie(cookieName, "", { maxAge: 0 });
  }

  const prune = (db) => db.prepare("DELETE FROM xload_sessions WHERE expires_at <= ?").bind(nowSeconds()).run();

  return { cookieName, read, start, end, prune };
}

// sameOrigin(request): a browser write must come from this site. A request
// without Origin (curl, server-to-server) is allowed here; CSRF tokens still
// gate session writes.
export function sameOrigin(request) {
  const origin = request.headers.get("Origin");
  if (!origin) return true;
  return origin === new URL(request.url).origin;
}

// checkCsrf(request, session): writes need the session's token in
// X-CSRF-Token. Safe methods and anonymous requests pass.
export function checkCsrf(request, session) {
  if (SAFE_METHODS.has(request.method.toUpperCase())) return;
  if (!sameOrigin(request)) throw new HttpError(403, "That request came from another site.", { code: "cross_origin" });
  if (!session) return;
  if (!equalConstantTime(request.headers.get("X-CSRF-Token") ?? "", session.csrf)) {
    throw new HttpError(403, "Your session token is out of date. Reload the page and try again.", { code: "csrf_failed" });
  }
}

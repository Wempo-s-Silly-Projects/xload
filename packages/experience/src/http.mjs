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

// Project Experience: the response, error and request-body vocabulary.
// Lifted from Wempo's Forum (api/core/http-base.mjs + http.mjs) and made
// app-agnostic: no forum CSP origins, no forum limiter map, no packages.
//
// House rules this module enforces by construction:
//   - every response it builds carries the security header set;
//   - errors are thrown (HttpError), never returned, and ONE classifier
//     (errorReply) turns them into the single { error, code? } shape;
//   - an unexpected error answers one generic 500 that never echoes
//     internals (the detail goes to the console only);
//   - a rate-limited route without its limiter binding is a hard 503,
//     never a silently unlimited route.

export class HttpError extends Error {
  // `code` is a stable snake_case id the browser can translate
  // (Frontload's api() maps it to errors.<camelCase>). `payload` replaces the
  // JSON body when a route needs a richer answer.
  constructor(status, message, { headers = {}, code = "", payload = null } = {}) {
    super(message);
    this.name = "HttpError";
    this.status = status;
    this.headers = headers;
    this.code = code;
    this.payload = payload;
  }
}

export const MAX_JSON_BYTES = 16 * 1024;

// The default Content-Security-Policy: same-origin everything. Apps widen it
// with securityHeaders(headers, { csp: { "img-src": ["https://images.example"] } }).
export const DEFAULT_CSP = Object.freeze({
  "default-src": ["'self'"],
  "script-src": ["'self'"],
  "style-src": ["'self'"],
  "img-src": ["'self'", "data:"],
  "font-src": ["'self'"],
  "connect-src": ["'self'"],
  "object-src": ["'none'"],
  "base-uri": ["'self'"],
  "form-action": ["'self'"],
  "frame-ancestors": ["'none'"],
});

// buildCsp({ "img-src": ["https://x"] }) -> the policy string with the extra
// sources appended to (or creating) each named directive.
export function buildCsp(extra = {}) {
  const directives = new Map(Object.entries(DEFAULT_CSP).map(([name, sources]) => [name, [...sources]]));
  for (const [name, sources] of Object.entries(extra)) {
    if (!/^[a-z-]+$/.test(name)) throw new TypeError("Bad CSP directive name: " + name);
    const list = directives.get(name) ?? [];
    for (const source of sources) {
      if (/[;,\s]/.test(source)) throw new TypeError("Bad CSP source: " + source);
      if (!list.includes(source)) list.push(source);
    }
    directives.set(name, list);
  }
  return [...directives].map(([name, sources]) => name + " " + sources.join(" ")).join("; ");
}

// securityHeaders(headers, { csp }) -> a NEW Headers with the house set.
export function securityHeaders(headers = new Headers(), { csp = {} } = {}) {
  const result = new Headers(headers);
  result.set("X-Content-Type-Options", "nosniff");
  result.set("Strict-Transport-Security", "max-age=31536000");
  result.set("X-Frame-Options", "DENY");
  result.set("Referrer-Policy", "strict-origin-when-cross-origin");
  result.set("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  result.set("Cross-Origin-Resource-Policy", "same-origin");
  result.set("Cross-Origin-Opener-Policy", "same-origin");
  if (!result.has("Content-Security-Policy")) result.set("Content-Security-Policy", buildCsp(csp));
  return result;
}

export function json(data, status = 200, headers = {}) {
  const result = securityHeaders(new Headers(headers));
  result.set("Content-Type", "application/json; charset=utf-8");
  if (!result.has("Cache-Control")) result.set("Cache-Control", "no-store");
  return new Response(JSON.stringify(data), { status, headers: result });
}

// htmlResponse(body, status, headers): body is a string (a SafeHtml from
// html`` stringifies to its escaped text).
export function htmlResponse(body, status = 200, headers = {}) {
  const result = securityHeaders(new Headers(headers));
  result.set("Content-Type", "text/html; charset=utf-8");
  return new Response(String(body), { status, headers: result });
}

export function redirect(location, status = 303) {
  if (typeof location !== "string" || !location.startsWith("/") || location.startsWith("//")) {
    throw new TypeError("redirect() only takes same-site paths like /posts/1");
  }
  return new Response(null, { status, headers: securityHeaders(new Headers({ Location: location })) });
}

export const GENERIC_ERROR = "Something went wrong. Please try again.";

// The ONE error classifier.
export function errorReply(error, consoleLabel = "Request failed:") {
  if (error instanceof HttpError) {
    const body = error.payload || { error: error.message, ...(error.code ? { code: error.code } : {}) };
    return json(body, error.status, error.headers);
  }
  console.error(consoleLabel, error);
  return json({ error: GENERIC_ERROR, code: "internal_error" }, 500);
}

// --- bodies ------------------------------------------------------------------

export async function readLimitedBody(request, maximum) {
  const declared = Number(request.headers.get("Content-Length") || 0);
  if (declared > maximum) throw new HttpError(413, "That upload is too big.", { code: "too_large" });
  const reader = request.body?.getReader ? request.body.getReader() : null;
  if (!reader) return new Uint8Array();
  const chunks = [];
  let total = 0;
  for (;;) {
    const part = await reader.read();
    if (part.done) break;
    total += part.value.byteLength;
    if (total > maximum) {
      await reader.cancel().catch(() => {});
      throw new HttpError(413, "That upload is too big.", { code: "too_large" });
    }
    chunks.push(part.value);
  }
  const output = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    output.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return output;
}

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

// parseJsonSafely(text): JSON.parse that refuses prototype-shaped keys at any
// depth, so request data can never reach an object prototype however a route
// later copies it.
export function parseJsonSafely(text) {
  return JSON.parse(text, (key, value) => {
    if (FORBIDDEN_KEYS.has(key)) throw new SyntaxError("Forbidden key: " + key);
    return value;
  });
}

// mediaType(header) -> { type, charset } lower-cased, or null.
export function mediaType(header) {
  if (typeof header !== "string" || !header.trim()) return null;
  const [rawType, ...params] = header.split(";");
  const type = rawType.trim().toLowerCase();
  if (!/^[!#$%&'*+.^_`|~0-9a-z-]+\/[!#$%&'*+.^_`|~0-9a-z-]+$/.test(type)) return null;
  let charset = "";
  for (const param of params) {
    const [name, value = ""] = param.split("=");
    if (name.trim().toLowerCase() === "charset") charset = value.trim().replace(/^"|"$/g, "").toLowerCase();
  }
  return { type, charset };
}

export async function readJson(request, maximum = MAX_JSON_BYTES) {
  const parsed = mediaType(request.headers.get("Content-Type"));
  if (!parsed || parsed.type !== "application/json" || !["", "utf-8", "utf8"].includes(parsed.charset)) {
    throw new HttpError(415, "Send this as JSON.", { code: "json_required" });
  }
  const bytes = await readLimitedBody(request, maximum);
  let value;
  try {
    value = parseJsonSafely(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    throw new HttpError(400, "The request body is not valid JSON.", { code: "bad_json" });
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new HttpError(400, "The request body must be a JSON object.", { code: "bad_json" });
  }
  return value;
}

// readForm(request): the fields of a JSON or multipart/form-data body as one
// plain object. Files arrive as File objects.
export async function readForm(request, maximum = 2_000_000, jsonMaximum = MAX_JSON_BYTES) {
  const type = request.headers.get("Content-Type") ?? "";
  if (mediaType(type)?.type !== "multipart/form-data") return readJson(request, jsonMaximum);
  const bytes = await readLimitedBody(request, maximum);
  let form;
  try {
    form = await new Response(bytes, { headers: { "Content-Type": type } }).formData();
  } catch {
    throw new HttpError(400, "That form couldn't be read.", { code: "bad_form" });
  }
  const fields = {};
  for (const [name, value] of form) {
    if (FORBIDDEN_KEYS.has(name) || Object.hasOwn(fields, name)) throw new HttpError(400, "That form has a field twice.", { code: "bad_form" });
    fields[name] = value;
  }
  return fields;
}

export function requiredText(value, field, maximum) {
  if (typeof value !== "string") throw new HttpError(400, "Enter a valid " + field + ".", { code: "bad_field" });
  const result = value.trim();
  if (!result || result.length > maximum) {
    throw new HttpError(400, field + " needs to be between 1 and " + maximum + " characters.", { code: "bad_field" });
  }
  return result;
}

// --- rate limits -------------------------------------------------------------

async function sha256Hex(value) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

// rateLimit(request, limiter, scope, actor): limiter is a Workers rate-limit
// binding ({ limit({ key }) }). The key is a hash of scope + actor (or IP).
export async function rateLimit(request, limiter, scope, actor = "") {
  if (!limiter || typeof limiter.limit !== "function") {
    throw new HttpError(503, "Rate limiting isn't set up for this endpoint.", { code: "rate_limit_missing" });
  }
  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  const key = await sha256Hex(scope + ":" + (actor || ip));
  const { success } = await limiter.limit({ key });
  if (!success) {
    throw new HttpError(429, "Whoa, slow down a little! Wait a sec and try again.", {
      code: "rate_limited", headers: { "Retry-After": "60" },
    });
  }
}

// --- the static leg ------------------------------------------------------------

const DOCUMENT_DESTS = new Set(["document", "iframe", "frame"]);

export function isDocumentRequest(request) {
  const dest = request.headers.get("Sec-Fetch-Dest");
  if (dest) return DOCUMENT_DESTS.has(dest.toLowerCase());
  const path = new URL(request.url).pathname;
  if (/\.html?$/i.test(path)) return true;
  const last = path.split("/").pop();
  return last === "" || !last.includes(".");
}

// Document requests drop their conditional headers so the asset pipeline
// cannot answer a bare 304 that skips the security headers.
export function unconditional(request) {
  if (!isDocumentRequest(request)) return request;
  const headers = new Headers(request.headers);
  headers.delete("If-None-Match");
  headers.delete("If-Modified-Since");
  return new Request(request.url, { method: request.method, headers });
}

export function secureResponse(response, options = {}) {
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers: securityHeaders(response.headers, options),
  });
}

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

// Project Frontload: the ONE network path. Lifted from Wempo's Forum
// (public/js/api.js) minus the forum-only bits (Anubis, vendor pins, early
// fetch). Every request goes through api():
//   - same-origin credentials, JSON in and out;
//   - writes carry the session's CSRF token (from <meta name="csrf-token">);
//   - idempotent requests (GET/HEAD/OPTIONS, or a write with an
//     idempotencyKey) retry with backoff on a network error or a 5xx;
//     a plain POST is sent exactly once;
//   - an error answer becomes an Error whose message is translated from the
//     server's `code` (errors.<camelCase>) when a translation exists, else
//     the server's own text. Extra JSON fields ride on the error.

const SAFE = new Set(["GET", "HEAD", "OPTIONS"]);
export const RETRY_ATTEMPTS = 2;
const RETRY_BASE_MS = 300;

let csrfOverride = null;
export const setCsrfToken = (token) => {
  csrfOverride = typeof token === "string" ? token : null;
};

function csrfToken() {
  if (csrfOverride !== null) return csrfOverride;
  const meta = globalThis.document?.querySelector?.('meta[name="csrf-token"]');
  return meta?.getAttribute("content") ?? "";
}

let translate = (key) => key;
// useTranslator(t): let api() paint error codes in the reader's language.
export const useTranslator = (t) => {
  translate = typeof t === "function" ? t : (key) => key;
};

export const errorKeyFor = (code) => `errors.${code.replace(/_([a-z0-9])/g, (whole, next) => next.toUpperCase())}`;

export function errorMessageFor(result, status, t = translate) {
  const code = typeof result?.code === "string" ? result.code : "";
  if (/^[a-z][a-z0-9_]*$/.test(code)) {
    const key = errorKeyFor(code);
    const translated = t(key);
    if (translated && translated !== key) return translated;
  }
  if (typeof result?.error === "string" && result.error) return result.error;
  const fallback = t("errors.requestFailed", { status });
  return fallback === "errors.requestFailed" ? `Request failed (${status}).` : fallback;
}

let sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
export const setRetrySleep = (fn) => {
  const previous = sleep;
  sleep = fn;
  return previous;
};

async function send(path, { method, body, idempotencyKey, signal }) {
  const headers = { Accept: "application/json" };
  const isForm = typeof FormData !== "undefined" && body instanceof FormData;
  if (body !== undefined && !isForm) headers["Content-Type"] = "application/json";
  if (!SAFE.has(method)) {
    const token = csrfToken();
    if (token) headers["X-CSRF-Token"] = token;
    if (idempotencyKey) headers["Idempotency-Key"] = idempotencyKey;
  }
  return fetch(path, {
    method,
    headers,
    credentials: "same-origin",
    signal,
    body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
  });
}

export async function api(path, { method = "GET", body, idempotencyKey, signal, retry = true, as } = {}) {
  if (typeof path !== "string" || !path.startsWith("/") || path.startsWith("//")) {
    throw new TypeError("api() takes same-site paths like /api/posts");
  }
  const upper = method.toUpperCase();
  const attempts = retry && (SAFE.has(upper) || idempotencyKey) ? RETRY_ATTEMPTS : 0;
  let response;
  for (let attempt = 0; ; attempt++) {
    try {
      response = await send(path, { method: upper, body, idempotencyKey, signal });
      if (response.status < 500 || attempt >= attempts) break;
    } catch (error) {
      if (error?.name === "AbortError" || attempt >= attempts) throw error;
    }
    await sleep(RETRY_BASE_MS * 2 ** attempt);
  }
  if (as === "blob" && response.ok) return response.blob();
  if (as === "text" && response.ok) return response.text();
  if (response.status === 204) return null;
  let result;
  try {
    result = await response.json();
  } catch {
    const error = new Error(errorMessageFor(null, response.status));
    error.status = response.status;
    throw error;
  }
  if (!response.ok) {
    const error = new Error(errorMessageFor(result, response.status));
    error.status = response.status;
    if (result && typeof result === "object") {
      for (const [key, value] of Object.entries(result)) {
        if (key !== "error" && key !== "message" && key !== "status") error[key] = value;
      }
    }
    throw error;
  }
  return result;
}

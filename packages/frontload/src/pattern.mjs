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

// Project Frontload: path patterns, shared by the browser router and
// Project Experience's server router (one matcher, no twins).
//
//   "/posts/:id"      matches /posts/12          -> { id: "12" }
//   "/docs/*path"     matches /docs/a/b          -> { path: "a/b" }
//   "/"               matches only /
// A segment like ":id" matches one non-empty path segment. A "*name" tail
// matches the rest (possibly empty). Params are URI-decoded; a malformed
// escape makes the pattern not match (never a thrown URIError).

const cache = new Map();

function checkName(name, pattern) {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) throw new TypeError("Bad param name in " + pattern);
  return name;
}

export function compilePattern(pattern) {
  if (cache.has(pattern)) return cache.get(pattern);
  if (typeof pattern !== "string" || !pattern.startsWith("/")) {
    throw new TypeError("Route patterns start with /: " + pattern);
  }
  const names = [];
  let source = "";
  const segments = pattern === "/" ? [] : pattern.slice(1).split("/");
  segments.forEach((segment, index) => {
    if (segment.startsWith("*")) {
      if (index !== segments.length - 1) throw new TypeError("A *tail must be last: " + pattern);
      names.push(checkName(segment.slice(1), pattern));
      source += "(?:/(.*))?";
    } else if (segment.startsWith(":")) {
      names.push(checkName(segment.slice(1), pattern));
      source += "/([^/]+)";
    } else {
      source += "/" + segment.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    }
  });
  const regex = pattern === "/" ? /^\/$/ : new RegExp("^" + source + "/?$");
  const compiled = Object.freeze({ pattern, names, regex });
  cache.set(pattern, compiled);
  return compiled;
}

// matchPattern(pattern, pathname) -> params object (no prototype) or null.
export function matchPattern(pattern, pathname) {
  const { names, regex } = compilePattern(pattern);
  const found = regex.exec(pathname);
  if (!found) return null;
  const params = Object.create(null);
  try {
    names.forEach((name, index) => {
      params[name] = found[index + 1] === undefined ? "" : decodeURIComponent(found[index + 1]);
    });
  } catch (error) {
    if (error instanceof URIError) return null;
    throw error;
  }
  return params;
}

// Specific patterns win over general ones: more static segments first, then
// fewer params, and a *tail last.
export function patternScore(pattern) {
  const segments = pattern === "/" ? [] : pattern.slice(1).split("/");
  let score = 0;
  for (const segment of segments) {
    if (segment.startsWith("*")) score -= 1000;
    else if (segment.startsWith(":")) score += 1;
    else score += 10;
  }
  return score;
}

// fillPattern("/posts/:id", { id: 3 }) -> "/posts/3" (for links and prerender).
export function fillPattern(pattern, params = {}) {
  if (pattern === "/") return "/";
  const filled = pattern.slice(1).split("/").map((segment) => {
    if (!segment.startsWith(":") && !segment.startsWith("*")) return segment;
    const name = segment.slice(1);
    if (!Object.hasOwn(params, name)) throw new TypeError(`fillPattern: missing "${name}" for ${pattern}`);
    const value = String(params[name]);
    return segment.startsWith("*") ? value.split("/").map(encodeURIComponent).join("/") : encodeURIComponent(value);
  });
  // Trailing slashes trimmed with a loop: /\/+$/ is polynomial on long
  // runs of "/" (CodeQL js/polynomial-redos).
  const path = "/" + filled.join("/");
  let end = path.length;
  while (end > 0 && path[end - 1] === "/") end--;
  return path.slice(0, end) || "/";
}

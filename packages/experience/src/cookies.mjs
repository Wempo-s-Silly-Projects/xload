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

// Project Experience: cookie parse + serialize, no packages.
// Same contract as Wempo's Forum (api/core/cookies.mjs, which used
// cookie-es): the FIRST of duplicate names wins, the jar has no prototype,
// and serialize refuses values that are not valid cookie octets.

const NAME = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;
// RFC 6265 cookie-octet: no controls, whitespace, DQUOTE, comma, ; or \.
const VALUE = /^[\x21\x23-\x2B\x2D-\x3A\x3C-\x5B\x5D-\x7E]*$/;

export function parseCookies(header) {
  const jar = Object.create(null);
  if (typeof header !== "string") return jar;
  for (const part of header.split(";")) {
    const index = part.indexOf("=");
    if (index < 1) continue;
    const name = part.slice(0, index).trim();
    if (!NAME.test(name) || name in jar) continue;
    let value = part.slice(index + 1).trim();
    if (value.startsWith('"') && value.endsWith('"') && value.length >= 2) value = value.slice(1, -1);
    jar[name] = value;
  }
  return jar;
}

export function cookieValue(request, name) {
  const jar = parseCookies(request.headers.get("Cookie"));
  return name in jar ? jar[name] : null;
}

// serializeCookie(name, value, options) -> one Set-Cookie value. Defaults are
// the safe session set: Path=/, HttpOnly, SameSite=Lax, Secure, no Domain.
export function serializeCookie(name, value, {
  maxAge, path = "/", httpOnly = true, secure = true, sameSite = "Lax",
} = {}) {
  if (!NAME.test(name)) throw new TypeError("Bad cookie name: " + name);
  if (typeof value !== "string" || !VALUE.test(value)) throw new TypeError("Bad cookie value for " + name);
  if (!["Strict", "Lax", "None"].includes(sameSite)) throw new TypeError("Bad SameSite: " + sameSite);
  const parts = [name + "=" + value, "Path=" + path];
  if (maxAge !== undefined) parts.push("Max-Age=" + Math.max(0, Math.floor(maxAge)));
  if (httpOnly) parts.push("HttpOnly");
  if (secure) parts.push("Secure");
  parts.push("SameSite=" + sameSite);
  return parts.join("; ");
}

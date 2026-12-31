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

// Project Experience: password hashing, lifted from Wempo's Forum
// (api/core/passwords.mjs): HMAC-peppered PBKDF2, capped at the Workers Web
// Crypto iteration ceiling. Unlike the forum (SHA-256), Xload derives with
// PBKDF2-HMAC-SHA-512, so hashes are NOT interchangeable between the two. Plaintext passwords are never stored
// and the pepper (a secret, set with `wrangler secret put PASSWORD_PEPPER`)
// never leaves this derivation path.
import { equalConstantTime, fromHex, hex } from "./crypto.mjs";
import { HttpError } from "./http.mjs";

export const PBKDF2_ITERATIONS = 100_000;
const encoder = new TextEncoder();

export const isValidPassword = (value) => typeof value === "string" && value.length >= 12 && value.length <= 128;
export const isValidPepper = (value) => typeof value === "string" && value.length >= 32 && value.length <= 256;
const isHex = (value, length) => typeof value === "string" && value.length === length && /^[0-9a-fA-F]+$/.test(value);

async function derive(password, saltHex, pepper) {
  if (!isValidPepper(pepper)) {
    throw new HttpError(503, "Password security isn't set up. Set PASSWORD_PEPPER (32+ characters) as a secret.", {
      code: "pepper_missing",
    });
  }
  const pepperKey = await crypto.subtle.importKey("raw", encoder.encode(pepper), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const peppered = await crypto.subtle.sign("HMAC", pepperKey, encoder.encode(password));
  const key = await crypto.subtle.importKey("raw", peppered, "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt: fromHex(saltHex), iterations: PBKDF2_ITERATIONS, hash: "SHA-512" }, key, 256,
  );
  return hex(new Uint8Array(bits));
}

export async function hashPassword(password, pepper) {
  const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
  return { salt, hash: await derive(password, salt, pepper) };
}

// A malformed stored row verifies as false (a failed sign-in), never throws.
export async function verifyPassword(password, salt, expectedHash, pepper) {
  if (typeof password !== "string" || !isHex(salt, 32) || !isHex(expectedHash, 64)) return false;
  return equalConstantTime(await derive(password, salt, pepper), expectedHash);
}

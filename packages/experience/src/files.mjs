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

// Project Experience: uploaded files. What a file IS comes from its first
// bytes, never from the name or the type the sender claims. HTML and SVG are
// not on the list on purpose: a browser would run them as a page.

const starts = (bytes, ...codes) => codes.every((code, index) => bytes[index] === code);
const word = (bytes, from, text) => [...text].every((char, index) => bytes[from + index] === char.charCodeAt(0));

const SIGNS = [
  ["image/png", (b) => starts(b, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)],
  ["image/jpeg", (b) => starts(b, 0xff, 0xd8, 0xff)],
  ["image/gif", (b) => word(b, 0, "GIF87a") || word(b, 0, "GIF89a")],
  ["image/webp", (b) => word(b, 0, "RIFF") && word(b, 8, "WEBP")],
  ["application/pdf", (b) => word(b, 0, "%PDF-")],
];
export const FILE_TYPES = new Set(SIGNS.map(([type]) => type));

export const fileType = (bytes) => SIGNS.find(([, test]) => test(bytes))?.[0] ?? null;

export async function sniffFile(value, { types, maxBytes }, refuse) {
  const isBlob = typeof Blob !== "undefined" && value instanceof Blob;
  if (!isBlob && !(value instanceof Uint8Array) && !(value instanceof ArrayBuffer)) throw refuse("send a file");
  if ((isBlob ? value.size : value.byteLength) > maxBytes) throw refuse(`the file can be up to ${Math.floor(maxBytes / 1000)} KB`);
  const bytes = isBlob ? new Uint8Array(await value.arrayBuffer()) : value instanceof ArrayBuffer ? new Uint8Array(value) : new Uint8Array(value);
  const type = fileType(bytes);
  if (!type || !types.includes(type)) throw refuse("the file needs to be one of: " + types.map((item) => item.split("/")[1]).join(", "));
  return { type, bytes: bytes.buffer };
}

export const fileHeaders = (type) => ({
  "Content-Type": type,
  "Content-Disposition": type.startsWith("image/") ? "inline" : "attachment",
  "Cache-Control": "private, no-cache",
});

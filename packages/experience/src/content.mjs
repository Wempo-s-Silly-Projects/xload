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

// Project Experience: content collections (the static-site half).
//
// A collection is a folder of markdown files: content/posts/hello.md.
// `xload sync` reads them at build time and writes .xload/content.mjs, a
// plain module the Worker (or the prerenderer) imports, because Workers have
// no file system. Each entry is { slug, data, body }:
//   - slug: the file name without .md
//   - data: the frontmatter (simple `key: value` lines between --- fences)
//   - body: the markdown after the frontmatter
import { renderMarkdown } from "./markdown.mjs";

// parseFrontmatter(text) -> { data, body }. Values: "true"/"false" become
// booleans, plain numbers become numbers, [a, b] becomes a list, quotes are
// trimmed. Anything fancier belongs in a real YAML file you import yourself.
export function parseFrontmatter(text) {
  const source = String(text ?? "").replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const match = /^---\n([\s\S]*?)\n---\n?/.exec(source);
  const data = Object.create(null);
  if (!match) return { data, body: source };
  for (const line of match[1].split("\n")) {
    if (!line.trim() || line.trim().startsWith("#")) continue;
    const index = line.indexOf(":");
    if (index < 1) throw new SyntaxError("Frontmatter lines look like `key: value`, got: " + line);
    const key = line.slice(0, index).trim();
    if (!/^[A-Za-z_][\w-]*$/.test(key)) throw new SyntaxError("Bad frontmatter key: " + key);
    data[key] = parseValue(line.slice(index + 1).trim());
  }
  return { data, body: source.slice(match[0].length) };
}

function parseValue(value) {
  if (value === "true") return true;
  if (value === "false") return false;
  if (/^-?\d+(\.\d+)?$/.test(value)) return Number(value);
  if (value.startsWith("[") && value.endsWith("]")) {
    return value.slice(1, -1).split(",").map((part) => parseValue(part.trim())).filter((part) => part !== "");
  }
  return value.replace(/^(["'])(.*)\1$/, "$2");
}

// defineCollections(generated) -> { getCollection, getEntry, render }.
// `generated` is the default export of .xload/content.mjs.
export function defineCollections(generated = {}) {
  const collections = new Map(Object.entries(generated));

  function getCollection(name, { includeDrafts = false } = {}) {
    if (!collections.has(name)) throw new Error(`No content collection "${name}" (looked in content/${name}/).`);
    const entries = collections.get(name).filter((entry) => includeDrafts || entry.data.draft !== true);
    // Newest first when entries have dates; otherwise by slug.
    return [...entries].sort((a, b) => String(b.data.date ?? "").localeCompare(String(a.data.date ?? ""))
      || a.slug.localeCompare(b.slug));
  }

  const getEntry = (name, slug) => getCollection(name, { includeDrafts: true }).find((entry) => entry.slug === slug) ?? null;

  return { getCollection, getEntry, render: (entry) => renderMarkdown(entry.body) };
}

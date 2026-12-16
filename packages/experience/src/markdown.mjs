// Copyright 2026 ItsWempo
//
// This file is part of Project Xload.
//
// Project Xload is free software: you can redistribute it and/or modify it
// under the terms of the GNU Affero General Public License as published by
// the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.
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

// Project Experience: a small, safe markdown renderer for content pages.
//
// Supports: # headings, paragraphs, - / * / 1. lists, > quotes, ``` fenced
// code, --- rules, and inline `code`, **bold**, *italic* / _italic_,
// [links](url) and ![images](url). Raw HTML in the source is NOT passed
// through: it shows up as text. Every URL goes through safeUrl(), so
// javascript: links become "#". Output is a SafeHtml you can drop into html``.
import { escapeHtml, raw, safeUrl } from "./html.mjs";

// heading ids: lower-case words joined by "-".
export const slugify = (text) => String(text).toLowerCase().normalize("NFKD")
  .replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80);

const INLINE = /(`+)([\s\S]*?[^`])\1(?!`)|!\[([^\]]*)\]\(([^)\s]*)\)|\[([^\]]+)\]\(([^)\s]*)\)|\*\*([^*]+)\*\*|\*([^*\s][^*]*)\*|_([^_\s][^_]*)_/g;

export function renderInline(text) {
  let out = "";
  let last = 0;
  for (const match of String(text).matchAll(INLINE)) {
    out += escapeHtml(text.slice(last, match.index));
    last = match.index + match[0].length;
    const [, ticks, code, alt, src, label, href, strong, em1, em2] = match;
    if (ticks) out += `<code>${escapeHtml(code.trim())}</code>`;
    else if (src !== undefined) out += `<img src="${escapeHtml(safeUrl(src))}" alt="${escapeHtml(alt)}" loading="lazy">`;
    else if (label !== undefined) out += `<a href="${escapeHtml(safeUrl(href))}">${renderInline(label)}</a>`;
    else if (strong !== undefined) out += `<strong>${renderInline(strong)}</strong>`;
    else out += `<em>${renderInline(em1 ?? em2)}</em>`;
  }
  return out + escapeHtml(String(text).slice(last));
}

const LIST_ITEM = /^\s{0,3}([-*]|\d{1,9}\.)\s+(.*)$/;

export function renderMarkdown(source) {
  const lines = String(source ?? "").replace(/\r\n?/g, "\n").split("\n");
  const out = [];
  let i = 0;
  const flushParagraph = (buffer) => {
    if (buffer.length) out.push(`<p>${renderInline(buffer.join(" "))}</p>`);
    buffer.length = 0;
  };
  const paragraph = [];
  while (i < lines.length) {
    const line = lines[i];
    const fence = /^\s{0,3}(```+|~~~+)\s*([\w+-]*)\s*$/.exec(line);
    if (fence) {
      flushParagraph(paragraph);
      const body = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith(fence[1])) body.push(lines[i++]);
      i++;
      const lang = fence[2] ? ` class="language-${escapeHtml(fence[2])}"` : "";
      out.push(`<pre><code${lang}>${escapeHtml(body.join("\n"))}</code></pre>`);
      continue;
    }
    const heading = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);
    if (heading) {
      flushParagraph(paragraph);
      const level = heading[1].length;
      out.push(`<h${level} id="${escapeHtml(slugify(heading[2]))}">${renderInline(heading[2])}</h${level}>`);
      i++;
      continue;
    }
    if (/^\s{0,3}([-*_])(\s*\1){2,}\s*$/.test(line)) {
      flushParagraph(paragraph);
      out.push("<hr>");
      i++;
      continue;
    }
    if (/^\s{0,3}>/.test(line)) {
      flushParagraph(paragraph);
      const quoted = [];
      while (i < lines.length && /^\s{0,3}>/.test(lines[i])) quoted.push(lines[i++].replace(/^\s{0,3}>\s?/, ""));
      out.push(`<blockquote>${renderMarkdown(quoted.join("\n"))}</blockquote>`);
      continue;
    }
    const item = LIST_ITEM.exec(line);
    if (item) {
      flushParagraph(paragraph);
      const ordered = /\d/.test(item[1]);
      const items = [];
      while (i < lines.length) {
        const next = LIST_ITEM.exec(lines[i]);
        if (!next || /\d/.test(next[1]) !== ordered) break;
        items.push(`<li>${renderInline(next[2])}</li>`);
        i++;
      }
      out.push(ordered ? `<ol>${items.join("")}</ol>` : `<ul>${items.join("")}</ul>`);
      continue;
    }
    if (line.trim() === "") flushParagraph(paragraph);
    else paragraph.push(line.trim());
    i++;
  }
  flushParagraph(paragraph);
  return raw(out.join("\n"));
}

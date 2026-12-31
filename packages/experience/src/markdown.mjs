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
  .replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 80);

// Inline spans, scanned left to right in one pass. Same spans as the old
// single INLINE regex, but every "where does this close?" question is
// answered from a table built once, so hostile input like "[[[[...]x" or
// "![![![..." can't make it rescan the text (that regex was polynomial:
// CodeQL js/polynomial-redos).
const isSpace = (ch) => /\s/.test(ch);

// next[i] = index of the first `char` at or after i, or -1.
function nextIndexTable(text, char) {
  const next = new Int32Array(text.length + 1).fill(-1);
  for (let i = text.length - 1; i >= 0; i--) next[i] = text[i] === char ? i : next[i + 1];
  return next;
}

// Code spans. For each maximal run of r backticks: the longest k <= r such
// that a later run of exactly k backticks exists, and where that run starts
// (the old regex picked the same span: it shrank the opener until it found a
// closer). Built right to left in one pass, O(total backticks).
function codeSpans(text) {
  const runs = [];
  for (let i = 0; i < text.length;) {
    if (text[i] !== "`") { i++; continue; }
    let j = i;
    while (text[j] === "`") j++;
    runs.push([i, j - i]);
    i = j;
  }
  const spans = new Map();
  const nextOfLength = new Map();
  for (let r = runs.length - 1; r >= 0; r--) {
    const [start, length] = runs[r];
    for (let k = length; k >= 1; k--) {
      if (nextOfLength.has(k)) { spans.set(start, { ticks: k, close: nextOfLength.get(k) }); break; }
    }
    nextOfLength.set(length, start);
  }
  return spans;
}

// Scans "(url)" right after the "]" at index close: [^)\s]* then ")".
// Returns { href, end } or null. Memoized per "]" so repeated openers that
// share one "]" don't rescan the url.
function linkTarget(text, close, cache) {
  if (cache.has(close)) return cache.get(close);
  let result = null;
  if (text[close + 1] === "(") {
    let k = close + 2;
    while (k < text.length && text[k] !== ")" && !isSpace(text[k])) k++;
    if (text[k] === ")") result = { href: text.slice(close + 2, k), end: k + 1 };
  }
  cache.set(close, result);
  return result;
}

export function renderInline(text) {
  text = String(text);
  const nextBracket = nextIndexTable(text, "]");
  const nextStar = nextIndexTable(text, "*");
  const nextUnderscore = nextIndexTable(text, "_");
  const spans = codeSpans(text);
  const targets = new Map();
  let out = "";
  let plain = 0;
  let i = 0;
  const emit = (start, end, html) => {
    out += escapeHtml(text.slice(plain, start)) + html;
    plain = i = end;
  };
  while (i < text.length) {
    const ch = text[i];
    if (ch === "`") {
      const span = spans.get(i);
      if (span) emit(i, span.close + span.ticks, `<code>${escapeHtml(text.slice(i + span.ticks, span.close).trim())}</code>`);
      else while (text[i] === "`") i++;
      continue;
    }
    if (ch === "!" && text[i + 1] === "[") {
      const close = nextBracket[i + 2];
      const target = close >= 0 ? linkTarget(text, close, targets) : null;
      if (target) {
        emit(i, target.end, `<img src="${escapeHtml(safeUrl(target.href))}" alt="${escapeHtml(text.slice(i + 2, close))}" loading="lazy">`);
        continue;
      }
    } else if (ch === "[") {
      const close = nextBracket[i + 1];
      const target = close > i + 1 ? linkTarget(text, close, targets) : null;
      if (target) {
        emit(i, target.end, `<a href="${escapeHtml(safeUrl(target.href))}">${renderInline(text.slice(i + 1, close))}</a>`);
        continue;
      }
    } else if (ch === "*") {
      if (text[i + 1] === "*") {
        const close = nextStar[i + 2];
        if (close > i + 2 && text[close + 1] === "*") {
          emit(i, close + 2, `<strong>${renderInline(text.slice(i + 2, close))}</strong>`);
          continue;
        }
      } else if (i + 1 < text.length && !isSpace(text[i + 1])) {
        const close = nextStar[i + 1];
        if (close > i + 1) {
          emit(i, close + 1, `<em>${renderInline(text.slice(i + 1, close))}</em>`);
          continue;
        }
      }
    } else if (ch === "_" && i + 1 < text.length && text[i + 1] !== "_" && !isSpace(text[i + 1])) {
      const close = nextUnderscore[i + 1];
      if (close > i + 1) {
        emit(i, close + 1, `<em>${renderInline(text.slice(i + 1, close))}</em>`);
        continue;
      }
    }
    i++;
  }
  return out + escapeHtml(text.slice(plain));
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

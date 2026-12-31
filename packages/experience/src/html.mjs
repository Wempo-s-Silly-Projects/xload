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

// Project Experience: server-side HTML that is escaped by default.
//
//   html`<h1>${post.title}</h1>`        -> title is escaped
//   html`<ul>${items.map((i) => html`<li>${i}</li>`)}</ul>`
//   raw(trustedString)                  -> inserted as-is (you vouch for it)
//
// Guards (they throw while you develop, never silently render something
// unsafe):
//   - an interpolation right after `=` (an unquoted attribute) throws: quote it;
//   - an interpolation inside an on*="" handler throws (CSP blocks them anyway);
//   - an interpolation inside <script> or <style> throws: pass data through a
//     data-* attribute or jsonScript() instead;
//   - a plain string inside href/src/action/formaction/poster goes through
//     safeUrl(), so javascript: and data: links become "#".

const ESCAPES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;", "`": "&#96;" };

export function escapeHtml(value) {
  return String(value).replace(/[&<>"'`]/g, (char) => ESCAPES[char]);
}

export class SafeHtml {
  constructor(text) {
    this.text = text;
  }

  toString() {
    return this.text;
  }
}

export const raw = (text) => new SafeHtml(String(text));
export const isSafeHtml = (value) => value instanceof SafeHtml;

const SAFE_SCHEMES = new Set(["http:", "https:", "mailto:", "tel:"]);

// safeUrl(url) -> the url when it is relative or uses a safe scheme, else "#".
export function safeUrl(value) {
  const text = String(value ?? "").trim();
  if (text === "") return "#";
  // Strip characters browsers ignore inside a scheme ("java\tscript:").
  const probe = text.replace(/[\u0000-\u0020\u007f]/g, "");
  const scheme = /^([a-zA-Z][a-zA-Z0-9+.-]*):/.exec(probe);
  if (!scheme) return text.startsWith("//") ? "#" : text;
  return SAFE_SCHEMES.has(scheme[1].toLowerCase() + ":") ? text : "#";
}

const URL_NAMES = new Set(["href", "src", "action", "formaction", "poster", "cite", "srcset"]);
const RISKY_FRAGMENT = /(?:^|[\s"'])(?:on\w+|href|src|srcset|srcdoc|action|formaction|poster)\s*=/i;
const isSpace = (ch) => ch === " " || ch === "\n" || ch === "\t" || ch === "\r" || ch === "\f";

// Where each ${...} of a template sits: "text", "tag" (between attributes),
// "attr", "url", or a reason it can't be there. Worked out from the fixed
// parts in one pass and kept per template, so a page with thousands of values
// costs no more per value than a page with ten.
function scan(strings) {
  const holes = [];
  let state = "text"; // text, comment, tag, value (quoted), bare (unquoted), rawtext
  let tag = "";
  let name = "";
  let quote = "";
  let afterEquals = false;
  let valueStart = false;
  for (let s = 0; s < strings.length; s++) {
    const text = strings[s];
    let i = 0;
    while (i < text.length) {
      const ch = text[i];
      if (state === "text") {
        const open = text.indexOf("<", i);
        if (open < 0) break;
        if (text.startsWith("<!--", open)) {
          state = "comment";
          i = open + 4;
        } else {
          const found = /^<\/?([a-zA-Z][a-zA-Z0-9-]*)?/.exec(text.slice(open, open + 40));
          // "a < b" in running text isn't a tag.
          if (!found[1] && open + found[0].length < text.length && !text.startsWith("<!", open)) {
            i = open + 1;
            continue;
          }
          state = "tag";
          tag = text[open + 1] === "/" ? "" : (found[1] ?? "").toLowerCase();
          name = "";
          afterEquals = false;
          i = open + found[0].length;
        }
      } else if (state === "comment") {
        const end = text.indexOf("-->", i);
        if (end < 0) break;
        state = "text";
        i = end + 3;
      } else if (state === "rawtext") {
        const end = text.toLowerCase().indexOf("</" + tag, i);
        if (end < 0) break;
        state = "tag";
        i = end + 2 + tag.length;
        tag = "";
      } else if (state === "value") {
        const end = text.indexOf(quote, i);
        valueStart = false;
        if (end < 0) break;
        state = "tag";
        name = "";
        i = end + 1;
      } else if (state === "bare" && !isSpace(ch) && ch !== ">") i++;
      else {
        state = "tag";
        if (ch === ">") {
          state = tag === "script" || tag === "style" ? "rawtext" : "text";
          afterEquals = false;
        } else if (ch === "=") afterEquals = true;
        else if (afterEquals && (ch === '"' || ch === "'")) {
          state = "value";
          quote = ch;
          afterEquals = false;
          valueStart = true;
        } else if (afterEquals && !isSpace(ch)) {
          state = "bare";
          afterEquals = false;
        } else if (!isSpace(ch)) name = i > 0 && !isSpace(text[i - 1]) && text[i - 1] !== '"' && text[i - 1] !== "'" ? name + ch.toLowerCase() : ch.toLowerCase();
        i++;
      }
    }
    if (s === strings.length - 1) break;
    if (state === "text" || state === "comment") holes.push("text");
    else if (state === "rawtext") holes.push(`no interpolation inside <${tag}>. Use jsonScript() or a data-* attribute.`);
    else if ((state === "value" || state === "bare" || afterEquals) && /^on[a-z]+$/.test(name)) holes.push("no interpolation inside on* event handler attributes.");
    else if (state === "bare" || afterEquals) holes.push('quote attribute values, like attr="${value}".');
    else if (state === "value" && name === "srcdoc") holes.push("no interpolation inside srcdoc.");
    else if (state === "value") holes.push(valueStart && URL_NAMES.has(name) ? "url" : "attr");
    else holes.push("tag");
    valueStart = false;
  }
  return holes;
}
const scanned = new WeakMap();

function render(value) {
  if (value === null || value === undefined || value === false) return "";
  if (value instanceof SafeHtml) return value.text;
  if (Array.isArray(value)) return value.map(render).join("");
  return escapeHtml(value);
}

// Between attributes only a bare word ("checked") or a finished piece of
// html`` fits; a string with anything else could add attributes of its own.
function renderInTag(value) {
  const text = render(value);
  if (value instanceof SafeHtml || Array.isArray(value) ? RISKY_FRAGMENT.test(text) : text !== "" && !/^(?!on)[a-zA-Z0-9-]+$/i.test(text)) {
    throw new Error('html``: only a word like checked fits there. Write attributes out, like class="${value}".');
  }
  return text;
}

export function html(strings, ...values) {
  let holes = scanned.get(strings);
  if (!holes) scanned.set(strings, (holes = scan(strings)));
  let out = strings[0];
  for (let i = 0; i < values.length; i++) {
    const hole = holes[i];
    const value = values[i];
    if (hole === "text" || hole === "attr") out += render(value);
    else if (hole === "url") out += value instanceof SafeHtml ? value.text : escapeHtml(safeUrl(value));
    else if (hole === "tag") out += renderInTag(value);
    else throw new Error("html``: " + hole);
    out += strings[i + 1];
  }
  return new SafeHtml(out);
}

// jsonScript(id, data): a <script type="application/json"> block the browser
// reads with JSON.parse(el.textContent). "<" is escaped so the data can never
// close the script element.
export function jsonScript(id, data) {
  if (!/^[a-zA-Z][\w-]*$/.test(id)) throw new TypeError("Bad jsonScript id: " + id);
  const body = JSON.stringify(data ?? null).replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
  return raw(`<script type="application/json" id="${id}">${body}</script>`);
}

// island(name, props, fallback): server-rendered fallback markup that
// Frontload's hydrateIslands() swaps for the live component in the browser.
// load: "visible" (default, hydrate when scrolled into view), "idle", "now".
export const ISLAND_LOADS = Object.freeze(["visible", "idle", "now"]);

export function island(name, props = {}, fallback = "", { load = "visible" } = {}) {
  if (!/^[a-z][a-z0-9-]*$/.test(name)) throw new TypeError("Bad island name: " + name);
  if (!ISLAND_LOADS.includes(load)) throw new TypeError(`island load is one of ${ISLAND_LOADS.join(", ")}`);
  return html`<div data-island="${name}" data-props="${JSON.stringify(props)}" data-load="${load}">${fallback}</div>`;
}

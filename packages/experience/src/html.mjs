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

const URL_ATTRIBUTE = /\s(?:href|src|action|formaction|poster|cite|srcset)\s*=\s*["']$/i;
const HANDLER_ATTRIBUTE = /\son[a-z]+\s*=\s*["']?[^"']*$/i;
const UNQUOTED_ATTRIBUTE = /=\s*$/;

// Inside raw text = after a <script ...> / <style ...> opening tag has CLOSED
// (its ">") and before the matching end tag. Attributes of the opening tag
// itself (<script src="${x}">) are ordinary attributes.
function insideRawText(prefix) {
  const lower = prefix.toLowerCase();
  for (const tag of ["script", "style"]) {
    const open = lower.lastIndexOf("<" + tag);
    if (open < 0 || open < lower.lastIndexOf("</" + tag)) continue;
    if (lower.indexOf(">", open) >= 0) return tag;
  }
  return null;
}

// True while the template text so far ends inside an open tag (<a href="...).
const insideTag = (prefix) => prefix.lastIndexOf("<") > prefix.lastIndexOf(">");

function render(value) {
  if (value === null || value === undefined || value === false) return "";
  if (value instanceof SafeHtml) return value.text;
  if (Array.isArray(value)) return value.map(render).join("");
  return escapeHtml(value);
}

export function html(strings, ...values) {
  let out = strings[0];
  for (let i = 0; i < values.length; i++) {
    const value = values[i];
    const rawTag = insideRawText(out);
    if (rawTag) throw new Error(`html\`\`: no interpolation inside <${rawTag}>. Use jsonScript() or a data-* attribute.`);
    const inTag = insideTag(out);
    if (inTag && HANDLER_ATTRIBUTE.test(out)) throw new Error("html``: no interpolation inside on* event handler attributes.");
    if (inTag && UNQUOTED_ATTRIBUTE.test(out)) throw new Error('html``: quote attribute values, like attr="${value}".');
    if (inTag && URL_ATTRIBUTE.test(out) && !(value instanceof SafeHtml)) out += escapeHtml(safeUrl(value));
    else out += render(value);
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

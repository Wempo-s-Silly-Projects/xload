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

// Project Frontload: building DOM safely. No innerHTML anywhere: text goes
// in through text nodes, attributes are checked, and event handlers are
// real listeners (never on* attribute strings).
//
//   h("a", { href: "/posts/1", class: "card", data: { id: 1 } }, "Read more")
//   h("button", { on: { click: save } }, t("save"))
//   mount(document.querySelector("#app"), view())

const URL_ATTRIBUTES = new Set(["href", "src", "action", "formaction", "poster", "cite", "xlink:href"]);
const BLOCKED_PROPS = new Set(["innerHTML", "outerHTML", "insertAdjacentHTML", "srcdoc"]);
const SAFE_SCHEMES = new Set(["http:", "https:", "mailto:", "tel:"]);

// safeUrl: same rule as Project Experience's html``: relative URLs and
// http(s)/mailto/tel pass, everything else (javascript:, data:) becomes "#".
export function safeUrl(value) {
  const text = String(value ?? "").trim();
  if (text === "") return "#";
  const probe = text.replace(/[\u0000-\u0020\u007f]/g, "");
  const scheme = /^([a-zA-Z][a-zA-Z0-9+.-]*):/.exec(probe);
  if (!scheme) return text.startsWith("//") ? "#" : text;
  return SAFE_SCHEMES.has(scheme[1].toLowerCase() + ":") ? text : "#";
}

function setAttribute(element, name, value) {
  if (BLOCKED_PROPS.has(name)) throw new Error(`h(): "${name}" is not allowed; pass children instead.`);
  if (/^on/i.test(name)) throw new Error(`h(): use { on: { ${name.slice(2).toLowerCase()}: fn } } instead of ${name}.`);
  if (value === false || value === null || value === undefined) return;
  if (value === true) {
    element.setAttribute(name, "");
    return;
  }
  element.setAttribute(name, URL_ATTRIBUTES.has(name.toLowerCase()) ? safeUrl(value) : String(value));
}

function append(element, child, doc) {
  if (child === null || child === undefined || child === false) return;
  if (Array.isArray(child)) {
    for (const item of child) append(element, item, doc);
    return;
  }
  if (typeof child === "object" && typeof child.nodeType === "number") {
    element.appendChild(child);
    return;
  }
  element.appendChild(doc.createTextNode(String(child)));
}

// h(tag, props, ...children). props: plain attributes, plus
//   class: "a b" | ["a", cond && "b"]   style: { color: "red" }
//   data: { id: 1 } -> data-id          on: { click: fn }
//   aria: { label: "x" } -> aria-label  doc: a Document (tests, iframes)
export function h(tag, props = {}, ...children) {
  if (typeof tag !== "string" || !/^[a-zA-Z][a-zA-Z0-9-]*$/.test(tag)) throw new TypeError("h(): bad tag " + tag);
  if (tag.toLowerCase() === "script") throw new Error("h(): build scripts as files, not elements.");
  const doc = props?.doc ?? globalThis.document;
  const element = doc.createElement(tag);
  for (const [name, value] of Object.entries(props ?? {})) {
    if (name === "doc") continue;
    if (name === "class") {
      const names = Array.isArray(value) ? value.filter(Boolean).join(" ") : value;
      if (names) element.setAttribute("class", String(names));
    } else if (name === "style" && value && typeof value === "object") {
      for (const [property, styleValue] of Object.entries(value)) element.style.setProperty(property, String(styleValue));
    } else if (name === "data" || name === "aria") {
      for (const [key, item] of Object.entries(value ?? {})) {
        setAttribute(element, `${name}-${key.replace(/[A-Z]/g, (c) => "-" + c.toLowerCase())}`, item);
      }
    } else if (name === "on") {
      for (const [event, listener] of Object.entries(value ?? {})) element.addEventListener(event, listener);
    } else {
      setAttribute(element, name, value);
    }
  }
  append(element, children, doc);
  return element;
}

// mount(target, ...nodes): replace target's children (no innerHTML).
export function mount(target, ...nodes) {
  const doc = target.ownerDocument ?? globalThis.document;
  const fragment = doc.createDocumentFragment();
  append(fragment, nodes, doc);
  target.replaceChildren(fragment);
  return target;
}

export const text = (target, value) => {
  target.textContent = String(value ?? "");
  return target;
};

// readJson(id): the data a server page put in jsonScript(id, data).
export function readJson(id, doc = globalThis.document) {
  const element = doc.getElementById(id);
  if (!element) return null;
  try {
    return JSON.parse(element.textContent);
  } catch {
    return null;
  }
}

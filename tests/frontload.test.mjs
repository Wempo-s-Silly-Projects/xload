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

// Project Frontload, the browser side: patterns, i18n, and the safe h().
import test from "node:test";
import assert from "node:assert/strict";
import {
  createTranslator, detectLocale, errorKeyFor, fillPattern, h, localeDir, matchPattern, parseAcceptLanguage, patternScore,
} from "../packages/frontload/src/index.mjs";

test("matchPattern decodes params, rejects bad escapes and has no prototype", () => {
  const params = matchPattern("/posts/:slug", "/posts/h%C3%A9llo");
  assert.equal(params.slug, "héllo");
  assert.equal(Object.getPrototypeOf(params), null);
  assert.equal(matchPattern("/posts/:slug", "/posts/%E0%A4%A"), null);
  assert.equal(matchPattern("/posts/:slug", "/posts/a/b"), null);
  assert.deepEqual({ ...matchPattern("/files/*rest", "/files/a/b") }, { rest: "a/b" });
});

test("static segments outrank params, params outrank wildcards", () => {
  assert.ok(patternScore("/posts/new") > patternScore("/posts/:slug"));
  assert.ok(patternScore("/posts/:slug") > patternScore("/posts/*rest"));
});

test("fillPattern encodes params", () => {
  assert.equal(fillPattern("/posts/:slug", { slug: "a b/c" }), "/posts/a%20b%2Fc");
});

test("translator: fallback, interpolation, plurals, unknown keys show the key", () => {
  const { t, tn } = createTranslator("en", { hi: "hi {name}", "posts.one": "{count} post", "posts.other": "{count} posts" }, { bye: "bye" });
  assert.equal(t("hi", { name: "Wempo" }), "hi Wempo");
  assert.equal(t("hi"), "hi {name}");
  assert.equal(t("bye"), "bye");
  assert.equal(t("missing.key"), "missing.key");
  assert.equal(tn("posts", 1), "1 post");
  assert.equal(tn("posts", 3), "3 posts");
});

test("locale helpers", () => {
  assert.equal(localeDir("ar"), "rtl");
  assert.equal(localeDir("en-GB"), "ltr");
  assert.deepEqual(parseAcceptLanguage("fr-CA;q=0.5, de, en;q=0.8").slice(0, 3), ["de", "en", "fr-CA"]);
  assert.equal(detectLocale(null, ["de-AT", "en"], ["en", "de"]), "de");
  assert.equal(detectLocale("en", ["de"], ["en", "de"]), "en");
  assert.equal(detectLocale(null, ["zz"], ["en"]), "en");
  assert.equal(errorKeyFor("bad_credentials"), "errors.badCredentials");
});

// Just enough DOM for h(): records attributes, listeners and children.
function fakeDocument() {
  const node = (tag) => ({
    nodeType: 1, tag, attributes: {}, children: [], listeners: {}, styles: {},
    style: { setProperty(name, value) { this.owner.styles[name] = value; } },
    setAttribute(name, value) { this.attributes[name] = value; },
    addEventListener(type, fn) { this.listeners[type] = fn; },
    appendChild(child) { this.children.push(child); return child; },
  });
  return {
    createElement(tag) { const el = node(tag); el.style.owner = el; return el; },
    createTextNode(text) { return { nodeType: 3, text }; },
  };
}

test("h() builds elements with safe attributes and text children", () => {
  const doc = fakeDocument();
  const click = () => {};
  const el = h("a", { doc, href: "javascript:alert(1)", class: ["a", false, "b"], data: { postId: 7 }, on: { click }, hidden: true },
    "<b>not html</b>", [h("span", { doc }, "x")]);
  assert.equal(el.attributes.href, "#");
  assert.equal(el.attributes.class, "a b");
  assert.equal(el.attributes["data-post-id"], "7");
  assert.equal(el.attributes.hidden, "");
  assert.equal(el.listeners.click, click);
  assert.deepEqual(el.children[0], { nodeType: 3, text: "<b>not html</b>" });
  assert.equal(el.children[1].tag, "span");
});

test("h() refuses innerHTML, inline handlers and script elements", () => {
  const doc = fakeDocument();
  assert.throws(() => h("div", { doc, innerHTML: "<b>x</b>" }));
  assert.throws(() => h("div", { doc, onclick: "alert(1)" }));
  assert.throws(() => h("script", { doc }));
  assert.throws(() => h("not a tag", { doc }));
});

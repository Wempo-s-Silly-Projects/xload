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

// Project Frontload: translations. Lifted from Wempo's Forum
// (public/js/i18n.js) without the forum's 65-locale table or branding: the
// app passes its own locale list. Runs in the browser and on the server
// (Project Experience's i18n module uses the same translator).
//
//   const tr = createTranslator("fr", frMessages, enMessages);
//   tr.t("nav.home")                       -> "Accueil"
//   tr.t("hello", { name: "Wempo" })       -> "Salut Wempo"
//   tr.tn("comments", 3)                   -> uses comments.one / .other / .few / .many

export const DEFAULT_LOCALE = "en";
const EXTRA_PLURALS = new Set(["few", "many"]);
const RTL = new Set(["ar", "fa", "he", "ur", "ps", "sd", "ug", "yi", "dv", "ckb"]);

export const localeDir = (code) => (RTL.has(String(code).split("-")[0].toLowerCase()) ? "rtl" : "ltr");

export function interpolate(template, vars) {
  if (!vars || typeof vars !== "object") return template;
  return template.replace(/\{(\w+)\}/g, (whole, name) => (Object.hasOwn(vars, name) ? String(vars[name]) : whole));
}

// Intl.PluralRules silently resolves locales it has no data for to the
// runtime default; keep the rules only when they resolved to the requested
// language, otherwise use English's n = 1 rule.
function pluralRulesFor(locale) {
  const language = String(locale).split("-")[0].toLowerCase();
  try {
    const rules = new Intl.PluralRules(locale);
    if (rules.resolvedOptions().locale.split("-")[0].toLowerCase() === language) return rules;
  } catch {
    // An invalid tag falls through to English rules.
  }
  return new Intl.PluralRules(DEFAULT_LOCALE);
}

// createTranslator(locale, messages, fallback, baseVars) -> { locale, t, tn }
// Lookup: the locale's table, then the fallback (usually English), then the
// key itself (so a missing string is visible, never blank).
export function createTranslator(locale = DEFAULT_LOCALE, messages = {}, fallback = {}, baseVars = {}) {
  const rules = pluralRulesFor(locale);
  const lookup = (key) => {
    if (typeof messages[key] === "string") return messages[key];
    if (typeof fallback[key] === "string") return fallback[key];
    return null;
  };
  const t = (key, vars) => interpolate(lookup(key) ?? key, { ...baseVars, ...vars });
  const tn = (key, count, vars = {}) => {
    const category = rules.select(Number(count));
    let template = null;
    if (EXTRA_PLURALS.has(category) && typeof messages[`${key}.${category}`] === "string") template = messages[`${key}.${category}`];
    template ??= lookup(`${key}.${category === "one" ? "one" : "other"}`) ?? lookup(`${key}.other`) ?? key;
    return interpolate(template, { ...baseVars, ...vars, count });
  };
  return { locale, t, tn };
}

// matchLocale(tag, available) -> the best code from `available`, or null.
// Exact match first, then the base language (fr-CA -> fr).
export function matchLocale(tag, available) {
  const lower = String(tag || "").trim().toLowerCase().replace(/_/g, "-");
  if (!lower) return null;
  const byLower = new Map(available.map((code) => [code.toLowerCase(), code]));
  if (byLower.has(lower)) return byLower.get(lower);
  return byLower.get(lower.split("-")[0]) ?? null;
}

// detectLocale(stored, preferred, available): stored choice, then the
// browser/Accept-Language list, then the first available locale.
export function detectLocale(stored, preferred = [], available = [DEFAULT_LOCALE]) {
  const fromStored = matchLocale(stored, available);
  if (fromStored) return fromStored;
  for (const tag of Array.isArray(preferred) ? preferred : []) {
    const match = matchLocale(tag, available);
    if (match) return match;
  }
  return available[0] ?? DEFAULT_LOCALE;
}

// parseAcceptLanguage("fr-CA,fr;q=0.9,en;q=0.5") -> ["fr-CA", "fr", "en"]
export function parseAcceptLanguage(header) {
  return String(header ?? "").split(",").map((part) => {
    const [tag, ...params] = part.trim().split(";");
    const q = params.map((param) => /^\s*q=([0-9.]+)\s*$/.exec(param)).find(Boolean);
    return { tag: tag.trim(), q: q ? Number(q[1]) : 1 };
  }).filter(({ tag, q }) => /^[A-Za-z]{1,8}(-[A-Za-z0-9]{1,8})*$/.test(tag) && q > 0)
    .sort((a, b) => b.q - a.q).map(({ tag }) => tag);
}

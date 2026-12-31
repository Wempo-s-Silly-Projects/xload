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

// Project Experience: tables that say who may read and change them.
//
//   export const notes = defineTable("notes", {
//     columns: { owner_id: author(), title: text({ max: 120 }), body: text({ max: 5000 }) },
//     read: "author", create: "member", update: "author", delete: "author",
//   });
//
// A table without all four rules throws as soon as it is defined, so the app
// doesn't start. Handlers reach rows through ctx.table(notes): get, list,
// count, sum, tally, create, update, remove. Each one adds the rules to its SQL.
import { randomToken, nowSeconds } from "./crypto.mjs";
import { HttpError } from "./http.mjs";
import { FILE_TYPES, sniffFile } from "./files.mjs";
import { ACTIONS, Binder, FALSE, RuleCompiler, SQL_WORDS, andSql, checkRuleColumns, checkValue, describeRule, isRule, openToMembers, orSql, parseRule, sqlName } from "./rules.mjs";

const NAME = /^[a-z][a-z0-9_]{0,40}$/;
const COLUMN = /^[a-z][A-Za-z0-9_]{0,40}$/;
const PRIVATE_NAMES = /(^|_)(pass(word|code)?|secret|token|api_?key|pin|email|phone|mobile|address|birth(day|date)?|dob|iban|card|ssn|salary|ip)(_|$)/;
// Names of columns that decide what a row may do or who sees it.
const STATE_NAMES = /^(status|state|stage|phase|approved|published|public|shown|visible|verified|accepted|paid|closed|open|featured|locked)$/;
const snake = (name) => name.replace(/[A-Z]+/g, (big) => "_" + big.toLowerCase());
const MAX_LIMIT = 100;
const MAX_OFFSET = 10_000;

const bad = (name, wants) => new HttpError(400, `${name}: ${wants}`, { code: "bad_field" });

// --- column types ------------------------------------------------------------------

const COMMON = ["optional", "default", "unique", "read", "write"];

function column(type, sql, options, extra, own = []) {
  for (const key of Object.keys(options)) {
    if (!COMMON.includes(key) && !own.includes(key)) throw new TypeError(`${type}(): unknown option "${key}"`);
  }
  return Object.freeze({
    type, sql, optional: options.optional === true, hasDefault: options.default !== undefined, default: options.default,
    unique: options.unique === true, search: options.search ?? null, username: options.username === true, virtual: false,
    read: options.read === undefined ? null : parseRule(options.read, `${type}() read`),
    write: options.write === undefined || extra.writeFor ? null : parseRule(options.write, `${type}() write`),
    writeFor: null, fixed: false, standsAlone: false, fromDb: (value) => value, toDb: (value) => value, ...extra,
  });
}

function textColumn(type, options, { max, min, wants, test = () => true, clean = (value) => value.trim() }) {
  return column(type, "TEXT", options, {
    max,
    parse(value, name) {
      if (typeof value !== "string") throw bad(name, "send text");
      const result = clean(value);
      if (result.length < min || result.length > max || !test(result)) throw bad(name, wants);
      return result;
    },
    toDb(value) {
      if (typeof value !== "string") throw bad(type, "text expected");
      return value;
    },
  }, ["max", "min", "search", "multiline"]);
}

export function text(options = {}) {
  const { max = 200, min = 1 } = options;
  if (!Number.isInteger(max) || max < 1 || max > 500_000) throw new TypeError("text({ max }) is 1 to 500000");
  return textColumn("text", options, { max, min, wants: `needs ${min} to ${max} characters` });
}

export function link(options = {}) {
  return textColumn("link", options, {
    max: options.max ?? 2000, min: 1, wants: "needs a web address that starts with https:// or http://",
    test: (value) => /^https?:\/\/[^\s"'<>\\]+$/i.test(value) && URL.canParse(value),
  });
}

export function email(options = {}) {
  if (options.read === undefined) throw new TypeError('email(): say who may read it, like email({ read: "author" })');
  return textColumn("email", options, { max: 254, min: 3, wants: "needs an email address", test: (value) => /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(value) });
}

// A clock time, "07:30".
export function time(options = {}) {
  return textColumn("time", options, { max: 5, min: 5, wants: "needs a time like 07:30", test: (value) => /^([01]\d|2[0-3]):[0-5]\d$/.test(value) });
}

// A calendar day, "2027-03-09".
export function day(options = {}) {
  return textColumn("day", options, {
    max: 10, min: 10, wants: "needs a date like 2027-03-09",
    test: (value) => /^\d{4}-\d\d-\d\d$/.test(value) && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().startsWith(value),
  });
}

// oneOf(["draft", "live"], { write: { draft: "author", live: "staff" } }): write
// can also say per value who may set it. Every value has to be there.
export function oneOf(choices, options = {}) {
  if (!Array.isArray(choices) || choices.length === 0 || choices.some((item) => typeof item !== "string")) throw new TypeError('oneOf(["open", "done"]) needs a list of words');
  const list = Object.freeze([...choices]);
  const check = (value, name) => {
    if (!list.includes(value)) throw bad(name, "needs to be one of: " + list.join(", "));
    return value;
  };
  let writeFor = null;
  if (options.write !== null && typeof options.write === "object" && !Array.isArray(options.write) && !isRule(options.write)) {
    for (const value of Object.keys(options.write)) if (!list.includes(value)) throw new TypeError(`oneOf() write: "${value}" isn't one of ${list.join(", ")}`);
    for (const value of list) if (!Object.hasOwn(options.write, value)) throw new TypeError(`oneOf() write says nothing about "${value}"`);
    writeFor = Object.freeze(Object.fromEntries(list.map((value) => [value, parseRule(options.write[value], `oneOf() write ${value}`)])));
  }
  return column("oneOf", "TEXT", options, { choices: list, writeFor, parse: check, toDb: (value) => check(value, "value") });
}

function numberColumn(type, sql, options, isRight, wants) {
  const { min = -Number.MAX_SAFE_INTEGER, max = Number.MAX_SAFE_INTEGER } = options;
  const check = (value, name) => {
    const number = typeof value === "string" && /^-?\d+(\.\d+)?$/.test(value.trim()) ? Number(value) : value;
    if (typeof number !== "number" || !isRight(number) || number < min || number > max) {
      throw bad(name, `needs ${wants}${options.min !== undefined || options.max !== undefined ? ` from ${options.min ?? "any"} to ${options.max ?? "any"}` : ""}`);
    }
    return number;
  };
  return column(type, sql, options, { parse: check, toDb: (value) => check(value, "value") }, ["min", "max"]);
}
export const integer = (options = {}) => numberColumn("integer", "INTEGER", options, Number.isSafeInteger, "a whole number");
export const number = (options = {}) => numberColumn("number", "REAL", options, Number.isFinite, "a number");

const YES = new Set([true, "true", "on", "1", 1]);
const NO = new Set([false, "false", "off", "0", 0]);
export function flag(options = {}) {
  const check = (value, name) => {
    if (YES.has(value)) return 1;
    if (NO.has(value)) return 0;
    throw bad(name, "needs true or false");
  };
  return column("flag", "INTEGER", { default: false, ...options }, { parse: check, toDb: (value) => check(value, "value"), fromDb: (value) => value === 1 });
}

const plain = (value) => value !== null && typeof value === "object" && !Array.isArray(value) && Object.keys(value).length > 0;
const ID = /^[A-Za-z0-9_-]{1,64}$/;
const parseId = (value, name) => {
  const id = typeof value === "number" && Number.isSafeInteger(value) ? String(value) : value;
  if (typeof id !== "string" || !ID.test(id)) throw bad(name, "needs an id");
  return id;
};

// ref("projects"): the row belongs to a row in another table. Two things come
// with it: you can't attach to a row you can't read, and a row is hidden from
// everyone its parent is hidden from. standsAlone: "why" turns off the second.
export function ref(table, options = {}) {
  if (typeof table !== "string" || !NAME.test(table)) throw new TypeError('ref("projects") needs a table name');
  if (options.standsAlone !== undefined && (typeof options.standsAlone !== "string" || options.standsAlone.length < 5)) {
    throw new TypeError(`ref("${table}"): standsAlone is the reason, like standsAlone: "an order stays after the product goes"`);
  }
  const { whenGone = null } = options;
  if (whenGone !== null && (options.optional !== true || !["empty", "delete"].includes(whenGone))) throw new TypeError(`ref("${table}"): whenGone is "empty" or "delete", for an optional ref`);
  return column("ref", "TEXT", options, { table, whenGone, standsAlone: options.standsAlone ?? false, parse: parseId, toDb: (value) => parseId(value, table) }, ["standsAlone", "whenGone"]);
}

// person(): some other person's id. author(): whoever made the row; Xload
// fills it in and it never changes. With { username: true } the column speaks
// usernames everywhere (values, filters, answers); the id stays underneath.
const parseUsername = (value, name) => {
  if (typeof value !== "string" || value.length < 1 || value.length > 64) throw bad(name, "needs a username");
  return value;
};
const personColumn = (type, options, extra) => column(type, "TEXT", options,
  { ...extra, parse: options.username === true ? parseUsername : parseId, toDb: (value) => parseId(value, type) }, ["username"]);
export const person = (options = {}) => personColumn("person", options, {});
export const author = (options = {}) => personColumn("author", options, { fixed: true });

// countOf("loans", "tool_id", { back: false }): how many rows over there point
// at this one. Nothing is stored. The other table has to publish those counts
// with its tally, so a count never tells more than that table's owner said.
export function countOf(table, by, where = {}, options = {}) {
  if (typeof table !== "string" || typeof by !== "string") throw new TypeError('countOf("loans", "tool_id") needs a table and its ref() column');
  return countColumn({ table, by, where: Object.freeze({ ...where }), left: false }, options);
}

// roomLeft("signups"): places minus rows, for a table over there with room.
export function roomLeft(table, options = {}) {
  if (typeof table !== "string") throw new TypeError('roomLeft("signups") needs the table that has room: {...}');
  return countColumn({ table, by: null, where: null, left: true }, options);
}

function countColumn(extra, options) {
  return column(extra.left ? "roomLeft" : "countOf", "INTEGER", options, { ...extra, virtual: true, fixed: true, toDb: (value) => {
    const number = Number(value);
    if (!Number.isSafeInteger(number)) throw bad("count", "needs a whole number");
    return number;
  } });
}

// created() / updated(): seconds since 1970, filled in by Xload.
export const created = (options = {}) => column("created", "INTEGER", options, { fixed: true, toDb: Number });
export const updated = (options = {}) => column("updated", "INTEGER", options, { fixed: true, toDb: Number });

// file({ types, maxBytes }): a picture or PDF, kept in D1 (no credit card
// needed, unlike R2) and served only to people who may read this column.
export function file(options = {}) {
  const { types = ["image/png", "image/jpeg", "image/gif", "image/webp"], maxBytes = 1_000_000 } = options;
  for (const type of types) if (!FILE_TYPES.has(type)) throw new TypeError(`file(): "${type}" isn't one of ${[...FILE_TYPES].join(", ")}`);
  if (!Number.isInteger(maxBytes) || maxBytes < 1 || maxBytes > 1_800_000) throw new TypeError("file({ maxBytes }) is 1 to 1800000 (a D1 row holds 2 MB)");
  return column("file", "TEXT", options, { types, maxBytes, toDb: String }, ["types", "maxBytes"]);
}

// steps("asked", { lend: { from: "asked", to: "lent", who: "staff" } }): a status
// that starts at the first word and moves only by its named steps. Nobody can
// set it any other way. The table's API gets POST /api/loans/:id/lend for it.
// needs: ["grade"] and takes: ["remark"] are columns filled in on the way.
export function steps(start, moves, options = {}) {
  if (typeof start !== "string" || !plain(moves)) throw new TypeError('steps("asked", { lend: { from: "asked", to: "lent", who: "staff" } })');
  const list = Object.freeze(Object.fromEntries(Object.entries(moves).map(([name, move]) => {
    const { from, to, who, needs = [], takes = [], ...rest } = move ?? {};
    if (!/^[a-z][A-Za-z0-9_-]{0,40}$/.test(name)) throw new TypeError(`steps(): bad step name "${name}"`);
    if (typeof to !== "string") throw new TypeError(`steps(): ${name} needs to: "..."`);
    if (from === undefined) throw new TypeError(`steps(): ${name} needs from: "..." (or a list of them)`);
    if (Object.keys(rest).length > 0) throw new TypeError(`steps(): ${name}: unknown option "${Object.keys(rest)[0]}"`);
    return [name, Object.freeze({ from: Object.freeze([].concat(from)), to, who: parseRule(who, `steps() ${name}, who`), needs: Object.freeze([].concat(needs)), takes: Object.freeze([].concat(takes)) })];
  })));
  const choices = Object.freeze([...new Set([start, ...Object.values(list).flatMap((move) => [...move.from, move.to])])]);
  const check = (value, name) => {
    if (!choices.includes(value)) throw bad(name, "needs to be one of: " + choices.join(", "));
    return value;
  };
  return column("steps", "TEXT", { ...options, default: start }, { choices, moves: list, fixed: true, parse: check, toDb: (value) => check(value, "value") });
}

const ID_COLUMN = column("id", "TEXT", {}, { fixed: true, parse: parseId, toDb: (value) => parseId(value, "id") });

// --- tables --------------------------------------------------------------------------

export function defineTable(name, spec) {
  if (typeof name !== "string" || !NAME.test(name) || SQL_WORDS.has(name) || /^(xload|sqlite|d1)_/.test(name)) throw new TypeError(`Bad table name "${name}": use lower-case letters, digits and _`);
  if (!spec || typeof spec !== "object") throw new TypeError(`defineTable("${name}") needs { columns, read, create, update, delete }`);
  const known = new Set(["columns", ...ACTIONS, "tally", "unique", "index", "api", "openJoin", "room"]);
  for (const key of Object.keys(spec)) if (!known.has(key)) throw new TypeError(`table ${name}: unknown option "${key}"`);
  const missing = ACTIONS.filter((action) => spec[action] === undefined);
  if (missing.length > 0) {
    throw new TypeError(`table ${name} doesn't say who may ${missing.join(", ")}. Add ${missing.map((action) => `${action}: "..."`).join(", ")}. The app won't start without it.`);
  }
  const rules = Object.freeze(Object.fromEntries(ACTIONS.map((action) => [action, parseRule(spec[action], `table ${name}, ${action}`)])));
  const columns = { id: ID_COLUMN };
  for (const [key, value] of Object.entries(spec.columns ?? {})) {
    if (!COLUMN.test(key) || ["rowid", "oid"].includes(key.toLowerCase()) || key === "id" || key === "can" || key.endsWith("_name") && Object.hasOwn(spec.columns, key.slice(0, -5))) throw new TypeError(`table ${name}: bad column name "${key}"`);
    if (typeof value?.type !== "string") throw new TypeError(`table ${name}: column ${key} needs a type, like text()`);
    if (Object.keys(columns).some((other) => other.toLowerCase() === key.toLowerCase())) throw new TypeError(`table ${name}: SQL takes "${key}" for the same name as another column`);
    if (value.read === null && PRIVATE_NAMES.test(snake(key)) && openToMembers(rules.read)) {
      throw new TypeError(`table ${name}: "${key}" looks private and every member can read this table. Say who may read it, like ${value.type}({ read: "author" }).`);
    }
    if (STATE_NAMES.test(snake(key)) && ["oneOf", "flag"].includes(value.type) && value.hasDefault && !value.write && !value.writeFor) {
      throw new TypeError(`table ${name}: "${key}" doesn't say who may set it, so whoever makes or edits a row could. `
        + `Use steps(...) for something that moves along (asked, then lent), or add write: "author", "staff" or another rule.`);
    }
    columns[key] = value;
  }
  const authors = Object.keys(columns).filter((key) => columns[key].type === "author");
  if (authors.length > 1) throw new TypeError(`table ${name}: only one author() column`);
  if (authors.length === 1 && rules.create.op === "word" && rules.create.word === "anyone") throw new TypeError(`table ${name}: guests may create rows, so there is no author. Use create: "member", or drop the author() column.`);
  const named = Object.values(columns).flatMap((item) => Object.keys(item.moves ?? {}));
  if (new Set(named).size < named.length) throw new TypeError(`table ${name}: two steps have the same name`);
  const has = (key) => {
    if (!Object.hasOwn(columns, key)) throw new TypeError(`table ${name}: no column "${key}"`);
    if (columns[key].virtual) throw new TypeError(`table ${name}: ${key} is a count and can't be used there`);
    return key;
  };
  // unique: ["a", "b"], or { columns: ["a", "b"], where: { status: "coming" } }
  // when only those rows have to be the only one.
  const uniques = Object.freeze((spec.unique ?? []).map((entry) => {
    const { columns: set, where = {} } = plain(entry) ? entry : { columns: entry };
    for (const [key, value] of Object.entries(where)) columns[has(key)].toDb(value);
    return Object.freeze({ columns: Object.freeze([].concat(set).map(has)), where: Object.freeze({ ...where }) });
  }));
  const sets = (list) => Object.freeze((list ?? []).map((set) => Object.freeze([].concat(set).map(has))));
  const tally = spec.tally === undefined ? null : Object.freeze({
    who: parseRule(spec.tally?.who, `table ${name}, tally.who`), by: Object.freeze([].concat(spec.tally?.by ?? []).map(has)),
  });
  // room: { in: "slot_id", places: "places", where: { status: "booked" } }: no
  // more rows per slot than it has places (a number, or a column over there).
  let room = null;
  if (spec.room !== undefined) {
    const { in: column, places, where = {} } = spec.room ?? {};
    if (columns[has(column)].type !== "ref") throw new TypeError(`table ${name}: room.in needs a ref() column`);
    if (typeof places !== "string" && !(Number.isInteger(places) && places > 0)) throw new TypeError(`table ${name}: room.places is a number, or a column of ${columns[column].table}`);
    for (const [key, value] of Object.entries(where)) checkValue(columns[has(key)], value);
    room = Object.freeze({ in: column, places, where: Object.freeze({ ...where }) });
  }
  if (spec.openJoin !== undefined && (typeof spec.openJoin !== "string" || spec.openJoin.length < 5)) throw new TypeError(`table ${name}: openJoin is the reason, in words`);
  // api: "/api/posts", or a list that also has "/api/clubs/:club_id/posts"
  // (that club's posts: club_id is a ref() column here).
  const api = Object.freeze([].concat(spec.api ?? []));
  for (const path of api) {
    if (typeof path !== "string" || !/^\/api(\/:?[A-Za-z0-9_-]+)+$/.test(path)) throw new TypeError(`table ${name}: api looks like "/api/${name}"`);
    const inPath = [...path.matchAll(/:([^/]+)/g)].map((found) => found[1]);
    for (const key of inPath) if (columns[has(key)].type !== "ref") throw new TypeError(`table ${name}: "${path}" needs ${key} to be a ref() column`);
  }
  return Object.freeze({
    kind: "table", name, columns: Object.freeze(columns), rules, tally, author: authors[0] ?? null,
    refs: Object.freeze(Object.keys(columns).filter((key) => columns[key].type === "ref")),
    files: Object.freeze(Object.keys(columns).filter((key) => columns[key].type === "file")),
    unique: uniques, index: sets(spec.index), api, openJoin: spec.openJoin ?? null, room,
  });
}

// What a countOf() or roomLeft() counts over there.
const counted = (item, other) => (item.left ? { by: other?.room?.in, where: other?.room?.where ?? {} } : item);

function checkCount(table, name, item, tables) {
  const other = tables.get(item.table);
  if (item.left && (!other?.room || other.columns[other.room.in].table !== table.name)) throw new TypeError(`table ${table.name}, ${name}: roomLeft("${item.table}") needs room: { in: ... } over there, pointing here`);
  const { by, where: filter } = counted(item, other);
  const where = `table ${table.name}, ${name}: ${item.type}("${item.table}"${item.left ? "" : `, "${by}"`})`;
  if (!other) throw new TypeError(`${where} names an unknown table`);
  if (other.columns[by]?.type !== "ref" || other.columns[by].table !== table.name) throw new TypeError(`${where} needs a ref("${table.name}") column over there`);
  if (!other.tally) throw new TypeError(`${where}: ${other.name} doesn't publish counts. Add tally: { who: "anyone", by: ${JSON.stringify([by, ...Object.keys(filter)])} } to it if people may know how many there are.`);
  for (const key of [by, ...Object.keys(filter)]) {
    if (!other.tally.by.includes(key)) throw new TypeError(`${where}: add "${key}" to tally.by of ${other.name} if people may know that count`);
  }
  for (const [key, value] of Object.entries(filter)) checkValue(other.columns[key], value);
}

// checkTables(list) -> Map(name -> table). Throws on anything the rules can't
// be worked out for, so a mistake stops the app instead of opening a row.
export function checkTables(list) {
  const tables = new Map();
  for (const table of list) {
    if (table?.kind !== "table") throw new TypeError("tables: use defineTable(...)");
    if (tables.has(table.name)) throw new TypeError(`Two tables are called ${table.name}`);
    tables.set(table.name, table);
  }
  for (const table of tables.values()) {
    for (const action of ACTIONS) checkRuleColumns(table.rules[action], table, tables, `table ${table.name}, ${action}`);
    if (table.tally) checkRuleColumns(table.tally.who, table, tables, `table ${table.name}, tally`);
    for (const [name, item] of Object.entries(table.columns)) {
      if (item.type === "ref" && !tables.has(item.table)) throw new TypeError(`table ${table.name}: ${name} points at unknown table "${item.table}"`);
      // Emptying the ref when its parent goes would show everybody what the parent kept hidden.
      if (item.type === "ref" && item.optional && !item.standsAlone && item.whenGone === null) {
        const { rules, refs } = tables.get(item.table);
        if (rules.read.word !== "anyone" || refs.length > 0) {
          throw new TypeError(`table ${table.name}: not everyone may read ${item.table}, and ${name} hides these rows along with it. What happens to them when that row is deleted? `
            + 'Say whenGone: "delete" (they go too) or whenGone: "empty" (they stay, no longer hidden by it).');
        }
      }
      if (item.virtual) checkCount(table, name, item, tables);
      for (const [value, rule] of Object.entries(item.writeFor ?? {})) checkRuleColumns(rule, table, tables, `table ${table.name}, column ${name} write ${value}`);
      for (const [step, move] of Object.entries(item.moves ?? {})) {
        checkRuleColumns(move.who, table, tables, `table ${table.name}, step ${step}`);
        for (const field of [...move.needs, ...move.takes]) if (!Object.hasOwn(table.columns, field) || table.columns[field].fixed) throw new TypeError(`table ${table.name}, step ${step}: "${field}" isn't a column it can fill in`);
      }
      for (const side of ["read", "write"]) if (item[side]) checkRuleColumns(item[side], table, tables, `table ${table.name}, column ${name} ${side}`);
    }
  }
  for (const { name, room, columns } of tables.values()) {
    if (typeof room?.places !== "string") continue;
    const target = tables.get(columns[room.in].table);
    if (target.columns[room.places]?.type !== "integer") throw new TypeError(`table ${name}: room.places needs an integer() column "${room.places}" in ${target.name}`);
  }
  const indexes = new Map();
  for (const table of tables.values()) {
    for (const { name, sql } of indexList(table)) {
      if (indexes.has(name) && indexes.get(name) !== sql) throw new TypeError(`table ${table.name}: its index ${name} has the same name as another one. Rename a column or the table.`);
      indexes.set(name, sql);
    }
  }
  const visit = (table, trail) => {
    if (trail.includes(table.name)) {
      throw new TypeError(`Tables point at each other in a circle (${[...trail, table.name].join(" -> ")}), so nobody can say who may read them. `
        + 'Break it with ref(..., { standsAlone: "why" }).');
    }
    const inherited = new Set();
    const collect = (rule) => {
      if (rule.op === "inherit") inherited.add(rule.column);
      for (const inner of rule.rules ?? (rule.then ? [rule.then] : [])) collect(inner);
    };
    for (const action of ACTIONS) collect(table.rules[action]);
    for (const name of table.refs) {
      if (table.columns[name].standsAlone && !inherited.has(name)) continue;
      visit(tables.get(table.columns[name].table), [...trail, table.name]);
    }
  };
  for (const table of tables.values()) visit(table, []);
  return tables;
}

// --- SQL for the tables themselves -----------------------------------------------------

const literal = (value) => (value === null ? "NULL" : typeof value === "string" ? "'" + value.replace(/'/g, "''") + "'" : String(Number(value)));
const sqlDefault = (item) => literal(item.default);

export function columnSql(name, item) {
  const parts = [sqlName(name), item.sql];
  if (name === "id") return "id TEXT PRIMARY KEY";
  if (!item.optional) parts.push("NOT NULL");
  if (item.hasDefault) parts.push("DEFAULT " + sqlDefault(item));
  if (item.type === "ref") parts.push(`REFERENCES ${item.table}(id) ON DELETE ${item.optional && item.whenGone !== "delete" ? "SET NULL" : "CASCADE"}`);
  return parts.join(" ");
}

export const FILES_SQL = `CREATE TABLE IF NOT EXISTS xload_files (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL,
  bytes BLOB NOT NULL
);
`;

const fileTriggers = (table, name) => `CREATE TRIGGER IF NOT EXISTS ${table.name}_${name}_gone AFTER DELETE ON ${table.name} BEGIN
  DELETE FROM xload_files WHERE id = OLD.${sqlName(name)};
END;
CREATE TRIGGER IF NOT EXISTS ${table.name}_${name}_swap AFTER UPDATE OF ${sqlName(name)} ON ${table.name} WHEN OLD.${sqlName(name)} IS NOT NEW.${sqlName(name)} BEGIN
  DELETE FROM xload_files WHERE id = OLD.${sqlName(name)};
END;
`;

function indexList(table, only = null) {
  const wanted = [
    ...Object.entries(table.columns).filter(([, item]) => item.unique).map(([name]) => [true, [name]]),
    ...table.unique.map(({ columns, where }) => [true, columns, where]),
    ...Object.entries(table.columns).filter(([, item]) => ["ref", "person", "author"].includes(item.type)).map(([name]) => [false, [name]]),
    ...table.index.map((set) => [false, set]),
  ].filter(([, set]) => only === null || set.some((name) => only.includes(name)));
  return wanted.map(([unique, set, where = {}]) => {
    const some = Object.entries(where).map(([name, value]) => `_${name}_${[...String(value)].map((letter) => (/[A-Za-z0-9]/.test(letter) ? letter : letter.codePointAt(0).toString(16) + "x")).join("")}`).join("");
    const name = `${table.name}_${set.join("_")}${some}${unique ? "_one" : ""}`;
    return { name, sql: `CREATE ${unique ? "UNIQUE " : ""}INDEX IF NOT EXISTS ${name} ON ${table.name} (${set.map(sqlName).join(", ")})${Object.keys(where).length > 0 ? " WHERE " + Object.entries(where).map(([name, value]) => `${sqlName(name)} IS ${literal(table.columns[name].toDb(value))}`).join(" AND ") : ""};\n` };
  });
}
const indexSql = (table, only = null) => [...new Set(indexList(table, only).map(({ sql }) => sql))].join("");

export function tableSql(table) {
  return (table.files.length > 0 ? FILES_SQL : "")
    + `CREATE TABLE IF NOT EXISTS ${table.name} (\n  ${Object.entries(table.columns).filter(([, item]) => !item.virtual).map(([name, item]) => columnSql(name, item)).join(",\n  ")}\n);\n`
    + indexSql(table) + table.files.map((name) => fileTriggers(table, name)).join("");
}

// addColumnsSql(table, have): the ALTERs for columns added since `have`.
export function addColumnsSql(table, have) {
  const added = Object.keys(table.columns).filter((name) => !have.includes(name) && !table.columns[name].virtual);
  if (added.length === 0) return "";
  for (const name of added) {
    const item = table.columns[name];
    if (!item.optional && (!item.hasDefault || item.type === "ref")) {
      throw new Error(`table ${table.name}: the new column ${name} must be optional or have a default, because rows may already exist.`);
    }
  }
  const files = added.filter((name) => table.columns[name].type === "file");
  return (files.length > 0 ? FILES_SQL : "") + added.map((name) => `ALTER TABLE ${table.name} ADD COLUMN ${columnSql(name, table.columns[name])};\n`).join("")
    + indexSql(table, added) + files.map((name) => fileTriggers(table, name)).join("");
}

// --- filters --------------------------------------------------------------------------------

// Comparisons are made with these functions, never with an object from a
// request: { price: { gt: 0 } } out of someone's JSON is refused.
class Compare {
  constructor(sql, value) {
    Object.assign(this, { sql, value });
  }
}
export const above = (value) => new Compare(">", value);
export const atLeast = (value) => new Compare(">=", value);
export const below = (value) => new Compare("<", value);
export const atMost = (value) => new Compare("<=", value);
export const not = (value) => new Compare("IS NOT", value);

// lower() in SQLite only knows a to z, so the other capitals that matter for
// this word are swapped by hand.
function lowerSql(sql, word, binder) {
  const others = [...new Set(word)].map((small) => [small, small.toUpperCase()]).filter(([small, big]) => small > "\u007f" && big !== small && [...big].length === 1);
  return others.slice(0, 20).reduce((inner, [small, big]) => `replace(${inner}, ${binder.add(big)}, ${binder.add(small)})`, `lower(${sql})`);
}

const isBlob = (value) => typeof Blob !== "undefined" && value instanceof Blob;

// tableAccess({ db, viewer, tables, people, readOnly, bypass }) -> ctx.table
export function tableAccess({ db, viewer = null, tables, people = null, readOnly = false, bypass = false }) {
  const find = (wanted) => {
    const table = tables.get(typeof wanted === "string" ? wanted : wanted?.name);
    if (!table || (typeof wanted !== "string" && wanted !== table)) throw new TypeError("ctx.table() needs a table from createApp({ tables: [...] })");
    return table;
  };

  return (wanted) => {
    const table = find(wanted);
    const stored = (name) => "t." + sqlName(name);
    const compiler = () => new RuleCompiler({ tables, viewer, binder: new Binder() });
    const rowRule = (compile, action, column = stored) => (bypass ? "1" : compile.row(table, action, column));

    const newest = Object.keys(table.columns).find((name) => table.columns[name].type === "created");
    const columnOf = (name) => {
      if (typeof name !== "string" || !Object.hasOwn(table.columns, name)) throw bad(String(name), "there's no such field");
      return table.columns[name];
    };

    // What this viewer sees of a column: the value, or NULL when a column rule
    // hides it. Filters, search and sorting use the same expression, so a
    // hidden value can't be guessed by asking about it.
    const seen = (compile, name) => {
      const item = table.columns[name];
      const value = item.virtual ? countSql(compile, item) : stored(name);
      if (!item.read || bypass) return value;
      const rule = compile.rule(item.read, table, stored, "read");
      return rule === "1" ? value : rule === FALSE ? "NULL" : `CASE WHEN ${rule} THEN ${value} END`;
    };

    // countOf(): the same conditions as asking the other table's tally.
    function countSql(compile, item) {
      const other = tables.get(item.table);
      const alias = "n" + ++compile.aliases;
      const theirs = (name) => `${alias}.${sqlName(name)}`;
      const { by, where } = counted(item, other);
      const rule = andSql([
        bypass ? "1" : compile.rule(other.tally.who, other, theirs, "read"),
        ...(bypass ? [] : other.refs.filter((name) => name !== by && !other.columns[name].standsAlone).map((name) => compile.visibleParent(other, name, theirs))),
        ...Object.entries(where).map(([name, value]) => compile.equals(theirs(name), other.columns[name], value)),
      ]);
      const taken = rule === FALSE ? "0" : `(SELECT COUNT(*) FROM ${other.name} ${alias} WHERE ${theirs(by)} = t.id${rule === "1" ? "" : " AND " + rule})`;
      // Not allowed to know the count: then there's no number left to give either.
      if (item.left) return rule === FALSE ? "NULL" : `(${typeof other.room.places === "number" ? other.room.places : seen(compile, other.room.places)} - ${taken})`;
      return taken;
    }

    // The username behind an id, and the id behind a username (NULL: no such person).
    const usernameSql = (sql) => `(SELECT who.${people.name} FROM ${people.table} who WHERE who.${people.id} = ${sql})`;
    const idSql = (sql) => `(SELECT who.${people.id} FROM ${people.table} who WHERE who.${people.name} = ${sql})`;
    // What goes out: like seen(), with usernames for columns that speak them.
    const shown = (compile, name) => (table.columns[name].username ? usernameSql(seen(compile, name)) : seen(compile, name));

    function filterSql(compile, where = {}) {
      if (where === null || typeof where !== "object" || Array.isArray(where)) throw new TypeError("where is an object of columns and values");
      const parts = [];
      for (const [name, raw] of Object.entries(where)) {
        const item = columnOf(name);
        const sql = seen(compile, name);
        if (raw === undefined) throw bad(name, "needs a value");
        const one = (value) => {
          if (value !== null && !["string", "number", "boolean"].includes(typeof value)) throw bad(name, "needs a plain value");
          return value === null ? null : ["text", "link", "email", "day", "time"].includes(item.type) ? item.toDb(value) : (item.parse ?? item.toDb)(value, name);
        };
        const bound = (value) => (item.username ? idSql(compile.binder.add(value)) : compile.binder.add(value));
        if (Array.isArray(raw) && item.username) parts.push(orSql(raw.map((value) => `${sql} = ${bound(one(value))}`)));
        else if (Array.isArray(raw)) parts.push(`${sql} IN (SELECT value FROM json_each(${compile.binder.add(JSON.stringify(raw.map(one)))}))`);
        else if (raw instanceof Compare) {
          const value = one(raw.value);
          if (value === null && raw.sql !== "IS NOT") throw bad(name, "needs a value");
          // Never let NOT answer for a value the viewer can't see.
          parts.push(andSql([rowSees(compile, name), `${sql} ${raw.sql} ${value === null ? "NULL" : item.username ? `COALESCE(${bound(value)}, '')` : bound(value)}`]));
        } else {
          const value = one(raw);
          parts.push(value === null ? andSql([rowSees(compile, name), `${sql} IS NULL`]) : `${sql} = ${bound(value)}`);
        }
      }
      return parts;
    }
    const rowSees = (compile, name) => {
      const item = table.columns[name];
      return !item.read || bypass ? "1" : compile.rule(item.read, table, stored, "read");
    };

    function searchSql(compile, search) {
      const word = typeof search === "string" ? search.trim().toLowerCase().slice(0, 100) : "";
      if (!word) return "1";
      // The marked columns, or else every text() that isn't marked search: false.
      const marked = Object.keys(table.columns).filter((name) => table.columns[name].search);
      const names = marked.length > 0 ? marked : Object.keys(table.columns).filter((name) => table.columns[name].type === "text" && table.columns[name].search === null);
      return orSql(names.map((name) => `instr(${lowerSql(seen(compile, name), word, compile.binder)}, ${compile.binder.add(word)}) > 0`));
    }

    function orderSql(compile, order) {
      const list = [].concat(order ?? (newest ? "-" + newest : "id"));
      const parts = list.map((entry) => {
        const down = String(entry).startsWith("-");
        const name = down ? entry.slice(1) : entry;
        columnOf(name);
        return `${shown(compile, name)}${table.columns[name].type === "text" || table.columns[name].username ? " COLLATE NOCASE" : ""}${down ? " DESC" : ""}`;
      });
      return [...parts, String(list[0]).startsWith("-") ? "t.rowid DESC" : "t.rowid"].join(", ");
    }

    function selectSql(compile, { can = false, names = false, only = null } = {}) {
      const wanted = Object.keys(table.columns).filter((name) => only === null || name === "id" || only.includes(name));
      const parts = wanted.map((name) => {
        const sql = shown(compile, name);
        return sql === stored(name) ? sql : `${sql} AS ${sqlName(name)}`;
      });
      if (names && people) {
        for (const name of wanted) {
          const item = table.columns[name];
          if ((item.type === "person" || item.type === "author") && !item.username) parts.push(`${usernameSql(seen(compile, name))} AS ${name}_name`);
        }
      }
      if (can) for (const action of ["update", "delete"]) parts.push(`${bypass ? "1" : compile.rule(table.rules[action], table, stored, action)} AS can_${action}`);
      return parts.join(", ");
    }

    function shape(row, { can = false } = {}) {
      const result = {};
      for (const [name, item] of Object.entries(table.columns)) {
        if (!(name in row)) continue;
        const value = row[name] ?? null;
        result[name] = value === null ? null : item.type === "file" ? `/files/${table.name}/${row.id}/${name}?v=${value.slice(0, 8)}` : item.fromDb(value);
        if (`${name}_name` in row) result[`${name}_name`] = row[`${name}_name`];
      }
      if (can) result.can = { update: row.can_update === 1, delete: row.can_delete === 1 };
      return result;
    }

    const query = async (compile, sql) => (await compile.binder.prepare(db, sql).all()).results ?? [];

    async function list({ where, search, order, limit = 50, page = 1, can = false, names = false, only = null } = {}) {
      if (only !== null) [].concat(only).forEach(columnOf);
      const size = Math.min(Math.max(Math.trunc(Number(limit)) || 50, 1), MAX_LIMIT);
      const offset = Math.max((Math.trunc(Number(page)) || 1) - 1, 0) * size;
      if (offset > MAX_OFFSET) return [];
      const compile = compiler();
      const rule = andSql([rowRule(compile, "read"), ...filterSql(compile, where), searchSql(compile, search)]);
      if (rule === FALSE) return [];
      const rows = await query(compile, `SELECT ${selectSql(compile, { can, names, only })} FROM ${table.name} t WHERE ${rule} ORDER BY ${orderSql(compile, order)} LIMIT ${size} OFFSET ${offset}`);
      return rows.map((row) => shape(row, { can }));
    }

    async function get(id, options = {}) {
      if (typeof id !== "string" && typeof id !== "number") return null;
      return (await list({ ...options, where: { ...options.where, id: ID.test(String(id)) ? String(id) : "-" }, limit: 1, page: 1 }))[0] ?? null;
    }

    async function count(where, { search } = {}) {
      const compile = compiler();
      const rule = andSql([rowRule(compile, "read"), ...filterSql(compile, where), searchSql(compile, search)]);
      return rule === FALSE ? 0 : Number((await query(compile, `SELECT COUNT(*) AS n FROM ${table.name} t WHERE ${rule}`))[0].n);
    }

    // sum(column, where, by): adds up what this person may see. With `by`, one
    // sum per value of that column.
    async function sum(name, where = {}, by = null) {
      if (!["integer", "number"].includes(columnOf(name).type)) throw new TypeError(`table ${table.name}: sum needs an integer() or number() column, not ${name}`);
      if (by !== null) columnOf(by);
      const compile = compiler();
      const rule = andSql([rowRule(compile, "read"), ...filterSql(compile, where)]);
      if (rule === FALSE) return by === null ? 0 : {};
      const total = `COALESCE(SUM(${seen(compile, name)}), 0) AS n FROM ${table.name} t WHERE ${rule}`;
      if (by === null) return Number((await query(compile, "SELECT " + total))[0].n);
      const rows = await query(compile, `SELECT ${shown(compile, by)} AS value, ${total} GROUP BY 1 LIMIT 1000`);
      return Object.fromEntries(rows.map((row) => [row.value ?? "", Number(row.n)]));
    }

    // tally(where, by): how many, for people who may not see the rows
    // themselves ("3 seats taken"). Only the columns named in the table's
    // tally.by can be asked about, or it would tell who is in there.
    async function tally(where = {}, by = null) {
      if (!table.tally) throw new TypeError(`table ${table.name}: add tally: { who: "anyone", by: ["..."] } to publish counts`);
      for (const name of [...Object.keys(where), ...(by === null ? [] : [by])]) {
        if (!table.tally.by.includes(name)) throw new TypeError(`table ${table.name}: tally can't be asked about ${name}; add it to tally.by if everyone may know`);
      }
      const compile = compiler();
      const own = bypass ? "1" : compile.rule(table.tally.who, table, stored, "read");
      const parents = bypass ? [] : table.refs.filter((name) => !table.columns[name].standsAlone).map((name) => compile.visibleParent(table, name, stored));
      const rule = andSql([own, ...parents, ...filterSql(compile, where)]);
      if (by === null) return rule === FALSE ? 0 : Number((await query(compile, `SELECT COUNT(*) AS n FROM ${table.name} t WHERE ${rule}`))[0].n);
      if (rule === FALSE) return {};
      const rows = await query(compile, `SELECT ${table.columns[by].username ? usernameSql(stored(by)) : stored(by)} AS value, COUNT(*) AS n FROM ${table.name} t WHERE ${rule} GROUP BY ${stored(by)} LIMIT 1000`);
      return Object.fromEntries(rows.map((row) => [row.value, Number(row.n)]));
    }

    function mayWrite() {
      if (readOnly) throw new Error(`table ${table.name}: a GET request can't change data. Use a post, put, patch or del route.`);
    }

    const refuse = () => (viewer
      ? new HttpError(403, "You can't do that.", { code: "forbidden" })
      : new HttpError(401, "Sign in first.", { code: "signin_required" }));

    // Checks the values someone sent. Returns { values, files }.
    async function clean(input, isNew) {
      if (input === null || typeof input !== "object" || Array.isArray(input)) throw bad(table.name, "needs named fields");
      const values = {};
      const files = [];
      for (const [name, raw] of Object.entries(input)) {
        const item = columnOf(name);
        if (item.fixed && !(bypass && item.type === "author" && isNew)) throw bad(name, "can't be set");
        if (raw === undefined) continue;
        if (item.type === "file") {
          if (raw === null || (isBlob(raw) && raw.size === 0)) values[name] = null;
          else {
            const found = await sniffFile(raw, item, (wants) => bad(name, wants));
            const id = randomToken(16);
            files.push({ name, id, ...found });
            values[name] = id;
          }
        } else values[name] = raw === null || (raw === "" && item.optional) ? null : item.parse(raw, name);
        if (values[name] === null && !item.optional) throw bad(name, "is needed");
        if (item.username && values[name] !== null) {
          const [found] = (await db.prepare(`SELECT ${people.id} AS id FROM ${people.table} WHERE ${people.name} = ?`).bind(values[name]).all()).results ?? [];
          if (!found) throw bad(name, "there's nobody with that username");
          values[name] = found.id;
        }
      }
      return { values, files };
    }

    // Both halves of a write: may this person set these columns, and may they
    // point the row at those rows and people?
    function writeRules(compile, values, column) {
      const parts = [];
      for (const [name, value] of Object.entries(values)) {
        const item = table.columns[name];
        const own = item.writeFor?.[value] ?? item.write;
        if (own && !bypass) {
          const rule = compile.rule(own, table, column, "update");
          if (rule === FALSE) throw new HttpError(viewer ? 403 : 401, `You can't set ${name}.`, { code: "forbidden_field" });
          parts.push(rule);
        }
        // Emptying it is up to whoever may set what's there now.
        if (value === null && item.writeFor && !bypass) {
          parts.push(orSql([`${stored(name)} IS NULL`, ...Object.entries(item.writeFor).map(([now, rule]) => andSql([compile.equals(stored(name), item, now), compile.rule(rule, table, column, "update")]))]));
        }
        if (value === null) continue;
        if (item.type === "ref" && !bypass) parts.push(compile.parent(table, name, (inner) => (inner === name ? compile.binder.add(value) : column(inner)), "read"));
        if (item.type === "person" && people) parts.push(`EXISTS (SELECT 1 FROM ${people.table} WHERE ${people.id} = ${compile.binder.add(value)})`);
      }
      return parts;
    }

    // The room left, checked inside the same statement as the write, so two
    // people can't both take the last place. `column` is the row as it will be.
    function roomSql(compile, column) {
      const { room } = table;
      const taken = `(SELECT COUNT(*) FROM ${table.name} o WHERE ` + [`o.${sqlName(room.in)} = ${column(room.in)}`, `o.id <> ${column("id")}`,
        ...Object.entries(room.where).map(([name, value]) => compile.equals("o." + sqlName(name), table.columns[name], value))].join(" AND ") + ")";
      const places = typeof room.places === "number" ? String(room.places) : `(SELECT ${sqlName(room.places)} FROM ${table.columns[room.in].table} WHERE id = ${column(room.in)})`;
      const counts = andSql(Object.entries(room.where).map(([name, value]) => compile.equals(column(name), table.columns[name], value)));
      return `(NOT ${counts} OR ${column(room.in)} IS NULL OR ${places} IS NULL OR ${taken} < ${places})`;
    }

    // Rows elsewhere that count places here: the number can't drop below them.
    const placesSql = (compile, values) => [...tables.values()].filter(({ room, columns }) => room && typeof room.places === "string"
      && columns[room.in].table === table.name && Object.hasOwn(values, room.places) && values[room.places] !== null).map((other) => {
      const rows = [`o.${sqlName(other.room.in)} = t.id`, ...Object.entries(other.room.where).map(([name, value]) => compile.equals("o." + sqlName(name), other.columns[name], value))].join(" AND ");
      return `(SELECT COUNT(*) FROM ${other.name} o WHERE ${rows}) <= ${compile.binder.add(values[other.room.places])}`;
    });
    const full = () => new HttpError(409, "There's no room left.", { code: "full" });

    async function write(statements) {
      try {
        const results = await db.batch(statements);
        return Number(results[0]?.meta?.changes ?? 0) > 0;
      } catch (error) {
        const message = String(error?.message ?? error);
        if (/UNIQUE constraint failed/i.test(message)) throw new HttpError(409, "That one already exists.", { code: "already_exists" });
        if (/FOREIGN KEY constraint failed/i.test(message)) throw refuse();
        throw error;
      }
    }

    const fileStatements = (files, id) => files.map((item) => db.prepare(
      `INSERT INTO xload_files (id, type, bytes) SELECT ?1, ?2, ?3 WHERE EXISTS (SELECT 1 FROM ${table.name} WHERE id = ?4 AND ${sqlName(item.name)} = ?1)`,
    ).bind(item.id, item.type, item.bytes, id));

    // What a move takes along: values this person couldn't have set over there.
    function carriedSql(compile, after) {
      return Object.entries(table.columns).flatMap(([name, item]) => {
        const judge = (rule) => compile.rule(rule, table, after, "update");
        const is = (value) => compile.equals(after(name), item, value);
        const fresh = [`${after(name)} IS NULL`, ...(item.hasDefault ? [is(item.parse(item.default, name))] : [])];
        if (item.write) return [orSql([...fresh, judge(item.write)])];
        const ways = item.moves ? Object.values(item.moves).map(({ to, who }) => [to, who]) : Object.entries(item.writeFor ?? {});
        return ways.length > 0 ? [orSql([...fresh, ...ways.map(([value, rule]) => andSql([is(value), judge(rule)]))])] : [];
      });
    }

    async function create(input) {
      mayWrite();
      // Before anything is looked up: a guest who can't do this learns nothing else.
      if (!viewer && !bypass && compiler().rule(table.rules.create, table, () => "NULL", "create") === FALSE) throw refuse();
      const { values, files } = await clean(input, true);
      const id = randomToken(12);
      const row = { id };
      for (const [name, item] of Object.entries(table.columns)) {
        if (name === "id" || item.virtual) continue;
        if (item.type === "author" && values[name] === undefined) {
          if (!viewer) throw refuse();
          row[name] = viewer.id;
        } else if (item.type === "created" || item.type === "updated") row[name] = nowSeconds();
        else if (Object.hasOwn(values, name)) row[name] = values[name];
        else if (item.hasDefault) row[name] = item.parse(item.default, name);
        else if (item.optional) row[name] = null;
        else throw bad(name, "is needed");
      }
      const compile = compiler();
      const column = (name) => (row[name] === null ? "NULL" : compile.binder.add(row[name]));
      const names = Object.keys(row);
      const selected = names.map(column);
      const rule = andSql([bypass ? "1" : compile.rule(table.rules.create, table, column, "create"), ...writeRules(compile, values, column)]);
      if (rule === FALSE) throw refuse();
      const room = table.room ? roomSql(compile, column) : "1";
      const done = await write([
        compile.binder.prepare(db, `INSERT INTO ${table.name} (${names.map(sqlName).join(", ")}) SELECT ${selected.join(", ")} WHERE ${andSql([rule, room])}`),
        ...fileStatements(files, id),
      ]);
      if (!done) throw room !== "1" && (await query(compile, `SELECT 1 WHERE ${rule}`)).length > 0 ? full() : refuse();
      return id;
    }

    // Couldn't change it: 404 when they can't even see it, else 403.
    async function explain(id) {
      throw (await get(id)) ? refuse() : new HttpError(404, "Couldn't find that.", { code: "not_found" });
    }

    // step(id, "lend", { note }): moves a steps() column along.
    async function step(id, name, input = {}) {
      const found = Object.entries(table.columns).find(([, item]) => item.type === "steps" && Object.hasOwn(item.moves, name));
      if (!found) throw new TypeError(`table ${table.name} has no step "${name}"`);
      const [column, { moves }] = found;
      for (const key of Object.keys(input)) if (![...moves[name].needs, ...moves[name].takes].includes(key)) throw bad(key, "can't be set here");
      for (const key of moves[name].needs) if (input[key] === undefined || input[key] === null || input[key] === "") throw bad(key, "is needed");
      return update(id, input, { column, ...moves[name] });
    }

    async function update(id, input, move = null) {
      mayWrite();
      if (!viewer && !bypass && compiler().rule(move ? move.who : table.rules.update, table, stored, "update") === FALSE) return explain(id);
      const { values, files } = await clean(input, false);
      if (move) values[move.column] = move.to;
      if (Object.keys(values).length === 0) throw bad(table.name, "send at least one field to change");
      const compile = compiler();
      const after = (name) => (!Object.hasOwn(values, name) ? stored(name) : values[name] === null ? "NULL" : compile.binder.add(values[name]));
      // Pointing a row at something or someone else is making one there, so the
      // create rule has a say as well (unless it already pointed there).
      const goes = Object.keys(values).filter((name) => ["ref", "person"].includes(table.columns[name].type));
      const toElsewhere = goes.some((name) => table.columns[name].type === "ref");
      const moved = Object.keys(values).some((name) => ["ref", "person"].includes(table.columns[name].type));
      const rule = andSql([
        `t.id = ${compile.binder.add(parseId(id, "id"))}`,
        ...(move && !bypass ? [rowRule(compile, "read"), compile.rule(move.who, table, stored, "update")] : [rowRule(compile, "update")]),
        ...writeRules(compile, values, stored),
        // The row has to be theirs to change after the move as well.
        moved && !bypass && !move ? compile.rule(table.rules.update, table, after, "update", true) : "1",
        goes.length > 0 && !bypass ? orSql([andSql(goes.map((name) => `${stored(name)} IS ${after(name)}`)), andSql([
          compile.rule(table.rules.create, table, after, "create"), ...(toElsewhere ? carriedSql(compile, after) : []),
        ])]) : "1",
      ]);
      const sets = Object.keys(values).map((name) => `${sqlName(name)} = ${after(name)}`);
      for (const [name, item] of Object.entries(table.columns)) if (item.type === "updated") sets.push(`${sqlName(name)} = ${compile.binder.add(nowSeconds())}`);
      if (rule === FALSE) return explain(id);
      const recount = table.room && [table.room.in, ...Object.keys(table.room.where)].some((name) => Object.hasOwn(values, name));
      const due = move ? `${stored(move.column)} IN (${move.from.map((value) => compile.binder.add(value)).join(", ")})` : "1";
      const room = andSql([recount ? roomSql(compile, after) : "1", ...placesSql(compile, values)]);
      const done = await write([
        compile.binder.prepare(db, `UPDATE ${table.name} AS t SET ${sets.join(", ")} WHERE ${andSql([rule, due, room])}`),
        ...fileStatements(files, id),
      ]);
      if (done) return;
      if (move) {
        const [now] = await query(compile, `SELECT ${stored(move.column)} AS now, ${seen(compile, move.column)} AS known FROM ${table.name} t WHERE ${rule}`);
        if (now && !move.from.includes(now.now)) throw new HttpError(409, now.known === null ? "That can't be done any more." : `That's "${now.known}" now, so this can't be done.`, { code: "wrong_step" });
      }
      if (room !== "1" && (await query(compile, `SELECT 1 FROM ${table.name} t WHERE ${rule}`)).length > 0) throw full();
      await explain(id);
    }

    async function remove(id) {
      mayWrite();
      const compile = compiler();
      const rule = andSql([`t.id = ${compile.binder.add(parseId(id, "id"))}`, rowRule(compile, "delete")]);
      if (rule === FALSE) return explain(id);
      const done = await write([compile.binder.prepare(db, `DELETE FROM ${table.name} AS t WHERE ${rule}`)]);
      if (!done) await explain(id);
    }

    // readFile(id, column) -> { type, bytes } or null: same rules as the row.
    async function readFile(id, name) {
      if (!table.files.includes(name) || !ID.test(String(id))) return null;
      const compile = compiler();
      const rule = andSql([`t.id = ${compile.binder.add(String(id))}`, rowRule(compile, "read"), rowSees(compile, name)]);
      if (rule === FALSE) return null;
      const [found] = await query(compile, `SELECT f.type, f.bytes FROM ${table.name} t JOIN xload_files f ON f.id = ${stored(name)} WHERE ${rule}`);
      return found ? { type: found.type, bytes: new Uint8Array(found.bytes) } : null;
    }

    return Object.freeze({ get, list, count, sum, tally, create, update: (id, input) => update(id, input), step, remove, readFile });
  };
}

export const describeTable = (table) => ({
  name: table.name,
  ...Object.fromEntries(ACTIONS.map((action) => [action, describeRule(table.rules[action])])),
  ...(table.tally ? { tally: `${describeRule(table.tally.who)}, by ${table.tally.by.join(", ") || "nothing"}` } : {}),
  columns: Object.fromEntries(Object.entries(table.columns).filter(([, item]) => item.read || item.write || item.writeFor || item.moves)
    .map(([name, item]) => [name, { ...(item.read ? { read: describeRule(item.read) } : {}), ...(item.write ? { write: describeRule(item.write) } : {}),
      ...Object.fromEntries(Object.entries(item.moves ?? {}).map(([step, move]) => [`${step} (${move.from.join("/")} to ${move.to})`, describeRule(move.who)])),
      ...Object.fromEntries(Object.entries(item.writeFor ?? {}).map(([value, rule]) => [`write "${value}"`, describeRule(rule)])) }])),
  notes: [
    ...(table.room ? [`no more rows per ${table.room.in} than ${typeof table.room.places === "number" ? table.room.places : "its " + table.room.places}`] : []),
    ...table.refs.filter((name) => table.columns[name].standsAlone).map((name) => `${name} stands alone: ${table.columns[name].standsAlone}`),
    ...(table.openJoin ? [`joining is open: ${table.openJoin}`] : []),
  ],
});

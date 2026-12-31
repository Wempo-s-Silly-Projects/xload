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

// Project Experience: who may do what, written down once and turned into SQL.
//
// A rule is one of these (nothing else is accepted, and there is no default):
//   "anyone"   every visitor, signed in or not
//   "member"   anyone signed in
//   "staff"    role staff or owner
//   "owner"    the site's owner
//   "author"   the person in the row's author() column
//   "nobody"   no one (only a route with bypassRules can)
//   personIn("to_id")              the person in that person() column
//   when({ published: true }, r)   rule r, but only for rows with these values
//   inherit("project_id", "read")  whoever may do that to the row it points at
//   parentIs("story_id", { live: true })  only while the row it points at has these values
//   among("team_people", { person: "person_id", match: { team_id: "id" }, where: { role: "editor" } })
//                                  whoever is listed in another table
//   [r1, r2]                       any of them
//   every(r1, r2)                  all of them
//
// Every query a table runs carries its rule as a WHERE condition, so lists,
// searches, counts, sorting and paging can only ever see permitted rows.

export const ROLE_RULES = Object.freeze(["anyone", "member", "staff", "owner"]);
const RANK = new Map(ROLE_RULES.map((name, index) => [name, index]));
const WORDS = new Set([...ROLE_RULES, "author", "nobody"]);
export const ACTIONS = Object.freeze(["read", "create", "update", "delete"]);

class Rule {
  constructor(op, fields) {
    Object.assign(this, fields, { op });
    Object.freeze(this);
  }
}

export const RULE_HELP = 'Use "anyone", "member", "staff", "owner", "author", "nobody", personIn(), when(), inherit(), parentIs(), among(), '
  + "a list of rules (any of them) or every(...).";

// rule(value, where): checks a rule and returns its parsed form.
export function parseRule(value, where = "rule") {
  if (value instanceof Rule) return value;
  if (typeof value === "string" && WORDS.has(value)) return new Rule("word", { word: value });
  if (Array.isArray(value) && value.length > 0) return new Rule("any", { rules: value.map((item) => parseRule(item, where)) });
  throw new TypeError(`${where}: ${value === undefined ? "missing" : `"${String(value)}" isn't a rule`}. ${RULE_HELP}`);
}

// A rule's value: null, one value, or a list (any of these).
export function checkValue(column, value) {
  if (Array.isArray(value)) {
    if (value.length === 0) throw new TypeError("an empty list matches nothing");
    for (const one of value) checkValue(column, one);
  } else if (value !== null) column.toDb(value);
}

const plain = (value) => value !== null && typeof value === "object" && !Array.isArray(value) && Object.keys(value).length > 0;

export const personIn = (column) => new Rule("person", { column: String(column) });
export const every = (...rules) => new Rule("all", { rules: rules.map((item) => parseRule(item, "every()")) });

export function when(values, then = "anyone") {
  if (!plain(values)) throw new TypeError('when() needs columns and values, like when({ published: true }, "anyone")');
  return new Rule("when", { values: Object.freeze({ ...values }), then: parseRule(then, "when()") });
}

export function inherit(column, action = null) {
  if (action !== null && !["read", "update", "delete"].includes(action)) throw new TypeError('inherit(column, action): action is "read", "update" or "delete"');
  return new Rule("inherit", { column: String(column), action });
}

export function parentIs(column, values) {
  if (!plain(values)) throw new TypeError('parentIs() needs a column and values, like parentIs("story_id", { status: "live" })');
  return new Rule("parent", { column: String(column), values: Object.freeze({ ...values }) });
}

// Column names that are SQL words ("from", "order") go into SQL in quotes.
export const SQL_WORDS = new Set(("abort add all alter analyze and as asc autoincrement between by case cast check collate column commit constraint create cross current_date current_time current_timestamp default deferrable delete desc distinct "
  + "drop else end escape except exists filter foreign from full glob group having if in index inner insert intersect into is isnull join key left like limit match natural "
  + "not nothing notnull null offset on or order outer over primary raise references returning right rowid select set table temp then to transaction trigger union unique update "
  + "using values view when where window with").split(" "));
export const sqlName = (name) => (SQL_WORDS.has(name.toLowerCase()) ? `"${name}"` : name);

export const isRule = (value) => value instanceof Rule;

export function among(table, { person, match, where = {} } = {}) {
  if (typeof table !== "string" || typeof person !== "string" || !plain(match)) {
    throw new TypeError('among() looks like among("team_people", { person: "person_id", match: { team_id: "id" } })');
  }
  return new Rule("among", { table, person, match: Object.freeze({ ...match }), where: Object.freeze({ ...where }) });
}

export function describeRule(rule) {
  switch (rule.op) {
    case "word": return rule.word;
    case "any": return rule.rules.map(describeRule).join(" or ");
    case "all": return "(" + rule.rules.map(describeRule).join(" and ") + ")";
    case "person": return `the person in ${rule.column}`;
    case "when": return `${describeRule(rule.then)} when ${Object.entries(rule.values).map(([k, v]) => `${k} is ${[v].flat().join(" or ")}`).join(" and ")}`;
    case "inherit": return `whoever may ${rule.action ?? "do that to"} its ${rule.column}`;
    case "parent": return `anyone while its ${rule.column} has ${Object.entries(rule.values).map(([k, v]) => `${k} ${[v].flat().join(" or ")}`).join(" and ")}`;
    default: return `people listed in ${rule.table}`;
  }
}

// --- roles, for routes and pages ----------------------------------------------

export const rankOf = (viewer) => (viewer ? Math.max(1, RANK.get(viewer.role) ?? 1) : 0);
export const roleAllows = (word, viewer) => rankOf(viewer) >= RANK.get(word);

export function checkWho(who, where) {
  if (!ROLE_RULES.includes(who)) {
    throw new TypeError(`${where}: say who may use it. Add who: "anyone", "member", "staff" or "owner"`
      + `${who === undefined ? "" : ` (got "${String(who)}")`}. Rules about single rows ("author" and so on) belong on the table.`);
  }
  return who;
}

const namesAuthor = (rule) => rule.word === "author" || [...(rule.rules ?? []), ...(rule.then ? [rule.then] : [])].some(namesAuthor);

// --- rules to SQL --------------------------------------------------------------

export const TRUE = "1";
export const FALSE = "0";

export function andSql(parts) {
  const kept = [...new Set(parts)].filter((part) => part !== TRUE);
  if (kept.includes(FALSE)) return FALSE;
  return kept.length === 0 ? TRUE : kept.length === 1 ? kept[0] : "(" + kept.join(" AND ") + ")";
}

export function orSql(parts) {
  const kept = [...new Set(parts)].filter((part) => part !== FALSE);
  if (kept.includes(TRUE)) return TRUE;
  return kept.length === 0 ? FALSE : kept.length === 1 ? kept[0] : "(" + kept.join(" OR ") + ")";
}

// Numbered, reused parameters: every value is bound, never written into SQL.
export class Binder {
  constructor() {
    this.values = [];
  }

  add(value) {
    const found = this.values.findIndex((item) => Object.is(item, value));
    return "?" + (found >= 0 ? found + 1 : this.values.push(value));
  }

  // prepare(db, sql): bound and numbered with only the values `sql` still
  // uses (a rule that folds to "yes" may leave some behind).
  prepare(db, sql) {
    const used = [];
    const text = sql.replace(/\?(\d+)/g, (whole, n) => {
      const at = used.indexOf(n);
      return "?" + (at >= 0 ? at + 1 : used.push(n));
    });
    return db.prepare(text).bind(...used.map((n) => this.values[n - 1]));
  }
}

// A compiler for one viewer and one statement. `column(name)` answers the SQL
// for a column of the row being judged: "t.name" for a stored row, a bound
// parameter for a row that is about to be written.
export class RuleCompiler {
  constructor({ tables, viewer, binder }) {
    Object.assign(this, { tables, viewer, binder, aliases: 0 });
  }

  isMe(sql) {
    return this.viewer ? `${sql} = ${this.binder.add(this.viewer.id)}` : FALSE;
  }

  equals(sql, column, value) {
    if (Array.isArray(value)) return orSql(value.map((one) => this.equals(sql, column, one)));
    return value === null ? `${sql} IS NULL` : `${sql} = ${this.binder.add(column.toDb(value))}`;
  }

  // loose: ignore when() values. Used for the AFTER side of an update, so
  // "the author may edit a draft" doesn't stop them from handing the draft in.
  rule(rule, table, column, action, loose = false) {
    const again = (item) => this.rule(item, table, column, action, loose);
    switch (rule.op) {
      case "word":
        if (rule.word === "nobody") return FALSE;
        if (rule.word === "author") return this.isMe(column(table.author));
        return roleAllows(rule.word, this.viewer) ? TRUE : FALSE;
      case "any": return orSql(rule.rules.map(again));
      case "all": return andSql(rule.rules.map(again));
      case "person": return this.isMe(column(rule.column));
      case "when": return andSql([again(rule.then), ...(loose ? [] : Object.entries(rule.values).map(([name, value]) =>
        this.equals(column(name), table.columns[name], value)))]);
      case "inherit": return this.parent(table, rule.column, column, rule.action ?? (action === "create" ? "update" : action));
      case "parent": {
        const target = this.tables.get(table.columns[rule.column].table);
        const alias = "p" + ++this.aliases;
        return `EXISTS (SELECT 1 FROM ${target.name} ${alias} WHERE ` + [`${alias}.id = ${column(rule.column)}`,
          ...Object.entries(rule.values).map(([name, value]) => this.equals(`${alias}.${sqlName(name)}`, target.columns[name], value))].join(" AND ") + ")";
      }
      case "among": {
        if (!this.viewer) return FALSE;
        const other = this.tables.get(rule.table);
        const alias = "a" + ++this.aliases;
        return `EXISTS (SELECT 1 FROM ${other.name} ${alias} WHERE ` + [
          `${alias}.${sqlName(rule.person)} = ${this.binder.add(this.viewer.id)}`,
          ...Object.entries(rule.match).map(([theirs, ours]) => `${alias}.${sqlName(theirs)} = ${column(ours)}`),
          ...Object.entries(rule.where).map(([name, value]) => this.equals(`${alias}.${sqlName(name)}`, other.columns[name], value)),
        ].join(" AND ") + ")";
      }
      default: throw new TypeError("Unknown rule " + rule.op);
    }
  }

  // The row a ref column points at: may the viewer do `action` to it?
  parent(table, name, column, action) {
    const target = this.tables.get(table.columns[name].table);
    const alias = "p" + ++this.aliases;
    const inside = this.row(target, action, (inner) => `${alias}.${sqlName(inner)}`);
    if (inside === FALSE) return FALSE;
    return `EXISTS (SELECT 1 FROM ${target.name} ${alias} WHERE ` + andSql([`${alias}.id = ${column(name)}`, inside]).replace(/^\((.*)\)$/s, "$1") + ")";
  }

  // The full answer for a stored row. Changing or deleting needs reading too
  // and a row is never more visible than the rows it belongs to.
  row(table, action, column) {
    const read = this.rule(table.rules.read, table, column, "read");
    const parents = read === FALSE ? [] : table.refs
      .filter((name) => !table.columns[name].standsAlone && !(table.rules.read.op === "inherit" && table.rules.read.column === name && (table.rules.read.action ?? "read") === "read"))
      .map((name) => this.visibleParent(table, name, column));
    const visible = andSql([read, ...parents]);
    if (action === "read") return visible;
    // One exception: what you wrote yourself you can always take back when the
    // delete rule names the author, even after losing sight of it.
    const mine = action === "delete" && namesAuthor(table.rules.delete) ? this.isMe(column(table.author)) : FALSE;
    const reach = orSql([visible, mine]);
    return reach === FALSE ? FALSE : andSql([reach, this.rule(table.rules[action], table, column, action)]);
  }

  visibleParent(table, name, column) {
    const target = this.tables.get(table.columns[name].table);
    // Skip the lookup when everyone may read every row over there.
    if (this.row(target, "read", (inner) => inner) === TRUE) return TRUE;
    const found = this.parent(table, name, column, "read");
    return table.columns[name].optional ? orSql([`${column(name)} IS NULL`, found]) : found;
  }
}

// --- start-up checks -------------------------------------------------------------

function walk(rule, visit) {
  visit(rule);
  for (const inner of rule.rules ?? (rule.then ? [rule.then] : [])) walk(inner, visit);
}

// Can any signed-in person make this rule true? Conditions on a row's values
// don't count as protection: whoever writes the row picks them.
const openToMembers = (rule) => (rule.op === "word" && (rule.word === "anyone" || rule.word === "member"))
  || rule.op === "parent" || (rule.op === "when" && openToMembers(rule.then))
  || (rule.op === "any" && rule.rules.some(openToMembers)) || (rule.op === "all" && rule.rules.every(openToMembers));
export { openToMembers };

export function checkRuleColumns(rule, table, tables, where) {
  const need = (owner, name) => {
    const column = Object.hasOwn(owner.columns, name) ? owner.columns[name] : null;
    if (!column) throw new TypeError(`${where}: table ${owner.name} has no column "${name}"`);
    if (column.virtual) throw new TypeError(`${where}: ${name} is a count, and rules can't use those`);
    return column;
  };
  walk(rule, (item) => {
    if (item.op === "word" && item.word === "author" && !table.author) throw new TypeError(`${where}: "author" needs an author() column in ${table.name}`);
    if (item.op === "person" && !["person", "author"].includes(need(table, item.column).type)) {
      throw new TypeError(`${where}: personIn("${item.column}") needs a person() column`);
    }
    if (item.op === "when") for (const [name, value] of Object.entries(item.values)) checkValue(need(table, name), value);
    if (item.op === "inherit" && need(table, item.column).type !== "ref") throw new TypeError(`${where}: inherit("${item.column}") needs a ref() column`);
    if (item.op === "parent") {
      const column = need(table, item.column);
      if (column.type !== "ref") throw new TypeError(`${where}: parentIs("${item.column}") needs a ref() column`);
      const target = tables.get(column.table);
      for (const [name, value] of Object.entries(item.values)) if (target) checkValue(need(target, name), value);
    }
    if (item.op === "among") {
      const other = tables.get(item.table);
      if (!other) throw new TypeError(`${where}: among() names unknown table "${item.table}"`);
      if (!["person", "author"].includes(need(other, item.person).type)) throw new TypeError(`${where}: ${item.table}.${item.person} must be a person() or author() column`);
      for (const [theirs, ours] of Object.entries(item.match)) {
        need(other, theirs);
        need(table, ours);
      }
      for (const [name, value] of Object.entries(item.where)) checkValue(need(other, name), value);
      if (openToMembers(other.rules.create) && !other.openJoin) {
        throw new TypeError(`${where}: being listed in ${other.name} gives access, but any member may add rows there, so anyone could let themselves in. `
          + `Tighten ${other.name}'s create rule (for example inherit(...)), or say openJoin: "why joining is open to everyone".`);
      }
    }
  });
}

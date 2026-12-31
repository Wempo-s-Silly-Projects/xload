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

// Project Experience: modules and plugins.
//
// MODULES extend the CORE. They sit in the request pipeline (middleware),
// add services to every request (ctx.db, ctx.session, ctx.t ...), and may
// depend on other modules. Examples: d1, sessions, i18n, rate-limit.
//
// PLUGINS extend the EXTRAS. They add routes, pages, page hooks, browser
// scripts, translations and D1 migrations, and they `require` modules (and
// may come `after` other plugins). Examples: accounts, comments, search, rss.
// A module can never depend on a plugin: the core never needs the extras.
//
// Each switch resolves like Wempo's Forum's module registry did:
//   1. env hard-off: MODULE_<ID>=off / PLUGIN_<ID>=off ("-" becomes "_");
//   2. setup: setupDone(env) false (a missing binding or secret) is off;
//   3. the stored switch (an app-provided Map<id, boolean>, e.g. from D1);
//   4. the default ("on" unless the extension says "off");
// then dependencies: anything whose dependency resolved off is off too.

export const ON = "on";
export const OFF = "off";
export const REASONS = Object.freeze({ ENV: "env", SETUP: "setup", STORED: "stored", DEFAULT: "default", DEP: "dep" });

const ID = /^[a-z][a-z0-9-]{0,39}$/;
const KINDS = Object.freeze({ module: "MODULE_", plugin: "PLUGIN_" });

function base(kind, spec) {
  if (!spec || typeof spec !== "object") throw new TypeError(`define${kind === "module" ? "Module" : "Plugin"}() needs an object`);
  if (!ID.test(spec.id ?? "")) throw new TypeError(`Bad ${kind} id "${spec.id}": use lower-case letters, digits and -`);
  if (spec.default !== undefined && spec.default !== ON && spec.default !== OFF) {
    throw new TypeError(`${kind} ${spec.id}: default is "on" or "off"`);
  }
  for (const field of ["setupDone", "middleware"]) {
    if (spec[field] !== undefined && typeof spec[field] !== "function") throw new TypeError(`${kind} ${spec.id}: ${field} must be a function`);
  }
  return {
    kind,
    id: spec.id,
    description: spec.description ?? "",
    default: spec.default ?? ON,
    setupDone: spec.setupDone ?? null,
    migrations: Object.freeze([...(spec.migrations ?? [])].map((migration) => checkMigration(spec.id, migration))),
  };
}

function checkMigration(owner, migration) {
  if (!migration || !/^[a-z0-9][a-z0-9_-]{0,60}$/.test(migration.name ?? "") || typeof migration.sql !== "string") {
    throw new TypeError(`${owner}: migrations look like { name: "create_posts", sql: "CREATE TABLE ..." }`);
  }
  return Object.freeze({ name: migration.name, sql: migration.sql });
}

// defineModule({ id, deps, default, setupDone, middleware, services, migrations })
//   middleware: async (ctx, next) => Response   (call next() to continue)
//   services:   { name: (ctx) => value }        (lazily built, cached per request)
export function defineModule(spec) {
  const module = base("module", spec);
  const services = spec.services ?? {};
  for (const [name, factory] of Object.entries(services)) {
    if (typeof factory !== "function") throw new TypeError(`module ${spec.id}: service ${name} must be a function`);
  }
  return Object.freeze({
    ...module,
    deps: Object.freeze([...(spec.deps ?? [])]),
    middleware: spec.middleware ?? null,
    services: Object.freeze({ ...services }),
    // rate-limit scopes this module can enforce (checked at start-up)
    limits: Object.freeze([...(spec.limits ?? [])]),
  });
}

// definePlugin({ id, requires, after, default, setupDone, routes, pages,
//                hooks, client, messages, csp, migrations })
//   routes:   (router) => void                 (add API routes)
//   pages:    [definePage(...)]                (add pages)
//   hooks:    { "head": (ctx) => html``, "body:end": ..., "nav": ... }
//   client:   { scripts: ["/plugins/x/x.js"], styles: ["/plugins/x/x.css"] }
//   messages: { en: { "x.key": "..." }, fr: {...} }
//   csp:      { "img-src": ["https://images.example"] }
//   tables:   [defineTable(...)]
//   viewer:   { current: (ctx) => { id, role } | null, table, id, name, signin }
//             who is signed in; one plugin per app (accounts does this)
export function definePlugin(spec) {
  const plugin = base("plugin", spec);
  if (spec.routes !== undefined && typeof spec.routes !== "function") throw new TypeError(`plugin ${spec.id}: routes is (router) => void`);
  const hooks = spec.hooks ?? {};
  for (const [name, hook] of Object.entries(hooks)) {
    if (typeof hook !== "function") throw new TypeError(`plugin ${spec.id}: hook ${name} must be a function`);
  }
  const client = spec.client ?? {};
  for (const path of [...(client.scripts ?? []), ...(client.styles ?? [])]) {
    if (typeof path !== "string" || !path.startsWith("/") || path.startsWith("//")) {
      throw new TypeError(`plugin ${spec.id}: client files are same-site paths like /plugins/${spec.id}/x.js`);
    }
  }
  // assets: a folder (path string or file: URL) that `xload sync` copies to
  // public/_xload/plugins/<id>/, for the plugin's browser scripts and styles.
  if (spec.assets !== undefined && typeof spec.assets !== "string" && !(spec.assets instanceof URL)) {
    throw new TypeError(`plugin ${spec.id}: assets is a folder path or a file: URL`);
  }
  return Object.freeze({
    ...plugin,
    assets: spec.assets ?? null,
    requires: Object.freeze([...(spec.requires ?? [])]),
    after: Object.freeze([...(spec.after ?? [])]),
    routes: spec.routes ?? null,
    pages: Object.freeze([...(spec.pages ?? [])]),
    hooks: Object.freeze({ ...hooks }),
    client: Object.freeze({ scripts: Object.freeze([...(client.scripts ?? [])]), styles: Object.freeze([...(client.styles ?? [])]) }),
    messages: Object.freeze({ ...(spec.messages ?? {}) }),
    csp: Object.freeze({ ...(spec.csp ?? {}) }),
    tables: Object.freeze([...(spec.tables ?? [])]),
    viewer: spec.viewer ? Object.freeze({ ...spec.viewer }) : null,
  });
}

export const envName = (kind, id) => KINDS[kind] + id.toUpperCase().replace(/-/g, "_");

const depsOf = (extension) => (extension.kind === "module" ? extension.deps : [...extension.requires, ...extension.after]);

// checkRegistry({ modules, plugins }) -> the ordered lists (dependencies
// first). Throws on duplicate ids, unknown dependencies and cycles.
export function checkRegistry({ modules = [], plugins = [] }) {
  const byId = new Map();
  for (const extension of [...modules, ...plugins]) {
    if (byId.has(extension.id)) throw new Error(`Two extensions are called "${extension.id}"`);
    byId.set(extension.id, extension);
  }
  for (const module of modules) {
    if (module.kind !== "module") throw new TypeError(`"${module.id}" is a plugin; put it in plugins, not modules`);
    for (const dep of module.deps) {
      const target = byId.get(dep);
      if (!target) throw new Error(`module ${module.id} depends on unknown module "${dep}"`);
      if (target.kind !== "module") throw new Error(`module ${module.id} can't depend on plugin "${dep}": the core never needs the extras`);
    }
  }
  for (const plugin of plugins) {
    if (plugin.kind !== "plugin") throw new TypeError(`"${plugin.id}" is a module; put it in modules, not plugins`);
    for (const dep of plugin.requires) {
      if (byId.get(dep)?.kind !== "module") throw new Error(`plugin ${plugin.id} requires unknown module "${dep}"`);
    }
    for (const dep of plugin.after) {
      if (byId.get(dep)?.kind !== "plugin") throw new Error(`plugin ${plugin.id} comes after unknown plugin "${dep}"`);
    }
  }
  const order = [];
  const state = new Map();
  const visit = (extension, trail) => {
    if (state.get(extension.id) === "done") return;
    if (state.get(extension.id) === "visiting") throw new Error("Dependency cycle: " + [...trail, extension.id].join(" -> "));
    state.set(extension.id, "visiting");
    for (const dep of depsOf(extension)) visit(byId.get(dep), [...trail, extension.id]);
    state.set(extension.id, "done");
    order.push(extension);
  };
  for (const extension of [...modules, ...plugins]) visit(extension, []);
  return {
    modules: order.filter((extension) => extension.kind === "module"),
    plugins: order.filter((extension) => extension.kind === "plugin"),
  };
}

function ownState(extension, env, stored) {
  const saved = stored.has(extension.id) ? Boolean(stored.get(extension.id)) : null;
  if (String(env[envName(extension.kind, extension.id)] ?? "").trim().toLowerCase() === OFF) {
    return { enabled: false, reason: REASONS.ENV, stored: saved };
  }
  if (extension.setupDone && !extension.setupDone(env)) return { enabled: false, reason: REASONS.SETUP, stored: saved };
  if (saved !== null) return { enabled: saved, reason: REASONS.STORED, stored: saved };
  return { enabled: extension.default === ON, reason: REASONS.DEFAULT, stored: saved };
}

// resolveExtensions(ordered, env, stored) -> Map<id, { kind, enabled, reason, stored }>
// `ordered` is checkRegistry's output, so dependencies resolve first.
export function resolveExtensions({ modules, plugins }, env = {}, stored = new Map()) {
  const resolved = new Map();
  for (const extension of [...modules, ...plugins]) {
    const own = ownState(extension, env ?? {}, stored);
    const depOff = own.enabled && depsOf(extension).some((dep) => !resolved.get(dep).enabled);
    resolved.set(extension.id, { kind: extension.kind, ...(depOff ? { ...own, enabled: false, reason: REASONS.DEP } : own) });
  }
  return resolved;
}

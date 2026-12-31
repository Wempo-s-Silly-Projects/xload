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

// Project Xload first-party plugin: accounts (set up the owner, sign up, sign
// in, sign out, change a password, make someone staff). Requires the d1,
// sessions and rate-limits modules. Sign-up is off until you say signup: true.
//
//   import { accounts, currentUser } from "xload/plugins/accounts";
//   createApp({ modules: [d1(), sessions(), rateLimits(...)], plugins: [accounts({ signup: true })] });
//
// Secrets (wrangler secret put ...): PASSWORD_PEPPER (32+ chars) and, until
// the first account exists, SETUP_SECRET (32+ chars). Open /setup once to
// create the owner account; after that /setup answers 404.
import {
  HttpError, definePlugin, equalConstantTime, hashPassword, html, isValidPassword, json, nowSeconds,
  randomToken, readJson, requiredText, roleAllows, verifyPassword,
} from "@xload/experience";
import { definePage } from "../page.mjs";

const USERNAME = /^[A-Za-z0-9_]{3,24}$/;
// Verified against when the username doesn't exist, so a wrong username
// takes as long as a wrong password (no user enumeration by timing).
const DUMMY = Object.freeze({ salt: "0".repeat(32), hash: "0".repeat(64) });

export const ACCOUNTS_MIGRATION = `CREATE TABLE IF NOT EXISTS xload_users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  salt TEXT NOT NULL,
  hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'member',
  created_at INTEGER NOT NULL
);
`;

export const MESSAGES = Object.freeze({
  en: Object.freeze({
    "accounts.signIn": "Sign in",
    "accounts.signOut": "Sign out",
    "accounts.signUp": "Sign up",
    "errors.usernameTaken": "That username is taken.",
    "accounts.username": "Username",
    "accounts.password": "Password",
    "accounts.setupTitle": "Create the owner account",
    "accounts.setupSecret": "Setup secret",
    "accounts.createOwner": "Create account",
    "errors.badCredentials": "That username and password don't match.",
    "errors.badUsername": "Usernames are 3 to 24 letters, digits or _.",
    "errors.badPassword": "Passwords are 12 to 128 characters.",
    "errors.signinRequired": "Sign in first.",
  }),
});

// Works with or without the i18n module.
const say = (ctx, key) => {
  const value = typeof ctx.t === "function" ? ctx.t(key) : key;
  return value === key ? (MESSAGES.en[key] ?? key) : value;
};

// currentUser(ctx) -> { id, username, role } or null (cached per request).
export async function currentUser(ctx) {
  if (!ctx.session) return null;
  if (ctx.state.xloadUser !== undefined) return ctx.state.xloadUser;
  if (ctx.viewer) return ctx.viewer;
  const row = await ctx.db.prepare("SELECT id, username, role FROM xload_users WHERE id = ?").bind(ctx.session.userId).first();
  ctx.state.xloadUser = row ?? null;
  return ctx.state.xloadUser;
}

// requireUser(ctx, role?) -> the user, or a 401/403 HttpError.
export async function requireUser(ctx, role = null) {
  const user = await currentUser(ctx);
  if (!user) throw new HttpError(401, "Sign in first.", { code: "signin_required" });
  if (role && !roleAllows(role, user)) throw new HttpError(403, "You can't do that.", { code: "forbidden" });
  return user;
}

const validSecret = (value) => typeof value === "string" && value.length >= 32;

// Setup is open until there is an owner, even if members signed up first.
const hasOwner = async (ctx) => Boolean(await ctx.db.prepare("SELECT 1 AS yes FROM xload_users WHERE role = 'owner' LIMIT 1").first());

// findPerson(ctx, username) -> { id, username } or null, for "share with ...".
export async function findPerson(ctx, username) {
  if (typeof username !== "string" || !USERNAME.test(username)) return null;
  return ctx.findPerson(username);
}

const REASON = "accounts keep their own tables";
const OPEN = Object.freeze({ who: "anyone", limit: "signin", bypassRules: REASON });

const withCookie = (body, cookie, status = 200) => json(body, status, { "Set-Cookie": cookie });

function readCredentials(body) {
  const username = requiredText(body.username, "username", 24);
  if (!USERNAME.test(username)) throw new HttpError(400, MESSAGES.en["errors.badUsername"], { code: "bad_username" });
  if (!isValidPassword(body.password)) throw new HttpError(400, MESSAGES.en["errors.badPassword"], { code: "bad_password" });
  return { username, password: body.password };
}

function credentialsForm(ctx, action, extraFields = "") {
  const autocomplete = action === "signin" ? "current-password" : "new-password";
  return html`<form class="xload-form" data-xload-form="${action}" method="post">
${extraFields}
<label>${say(ctx, "accounts.username")} <input name="username" autocomplete="username" required minlength="3" maxlength="24"></label>
<label>${say(ctx, "accounts.password")} <input name="password" type="password" autocomplete="${autocomplete}" required minlength="12" maxlength="128"></label>
<p class="xload-form-error" role="alert" hidden></p>
<button type="submit">${say(ctx, { signin: "accounts.signIn", signup: "accounts.signUp" }[action] ?? "accounts.createOwner")}</button>
</form>`;
}

export function accounts({ setupPath = "/setup", signinPath = "/signin", signupPath = "/signup", signup = false, profile = null } = {}) {
  // profile: "profiles" gives every new account its own row in that table.
  const welcome = (ctx, id) => (profile ? ctx.tableAsApp(profile).create({ [ctx.app.tables.find((table) => table.name === profile).author]: id }) : null);
  return definePlugin({
    id: "accounts",
    description: "Owner setup, sign in and sign out",
    requires: ["d1", "sessions", "rate-limits"],
    viewer: { current: currentUser, table: "xload_users", id: "id", name: "username", signin: signinPath, profile },
    migrations: [{ name: "xload_users", sql: ACCOUNTS_MIGRATION }],
    assets: new URL("./accounts/", import.meta.url),
    client: { scripts: ["/_xload/plugins/accounts/accounts.js"] },
    messages: MESSAGES,
    hooks: {
      async nav(ctx) {
        const user = await currentUser(ctx);
        if (!user) {
          return html`<a class="xload-nav-signin" href="${signinPath}">${say(ctx, "accounts.signIn")}</a>
${signup ? html`<a class="xload-nav-signup" href="${signupPath}">${say(ctx, "accounts.signUp")}</a>` : ""}`;
        }
        return html`<span class="xload-nav-user">${user.username}</span>
<button type="button" class="xload-nav-signout" data-xload-signout>${say(ctx, "accounts.signOut")}</button>`;
      },
    },
    pages: [
      ...(signup ? [definePage({
        path: signupPath,
        who: "anyone",
        prerender: false,
        title: (ctx) => say(ctx, "accounts.signUp"),
        render: (ctx) => html`<h1>${say(ctx, "accounts.signUp")}</h1>${credentialsForm(ctx, "signup")}`,
      })] : []),
      definePage({
        path: signinPath,
        who: "anyone",
        prerender: false,
        title: (ctx) => say(ctx, "accounts.signIn"),
        render: (ctx) => html`<h1>${say(ctx, "accounts.signIn")}</h1>${credentialsForm(ctx, "signin")}`,
      }),
      definePage({
        path: setupPath,
        who: "anyone",
        bypassRules: REASON,
        prerender: false,
        title: (ctx) => say(ctx, "accounts.setupTitle"),
        load: async (ctx) => (validSecret(ctx.env.SETUP_SECRET) && !(await hasOwner(ctx)) ? {} : null),
        render: (ctx) => html`<h1>${say(ctx, "accounts.setupTitle")}</h1>${credentialsForm(ctx, "setup",
          html`<label>${say(ctx, "accounts.setupSecret")} <input name="secret" type="password" required minlength="32"></label>`)}`,
      }),
    ],
    routes(router) {
      router.post("/api/accounts/setup", OPEN, async (ctx) => {
        if (!validSecret(ctx.env.SETUP_SECRET) || await hasOwner(ctx)) {
          throw new HttpError(404, "Couldn't find that.", { code: "not_found" });
        }
        const body = await readJson(ctx.request);
        if (!equalConstantTime(String(body.secret ?? ""), ctx.env.SETUP_SECRET)) {
          throw new HttpError(403, "That setup secret isn't right.", { code: "bad_secret" });
        }
        const { username, password } = readCredentials(body);
        const { salt, hash } = await hashPassword(password, ctx.env.PASSWORD_PEPPER);
        const id = randomToken(16);
        // The WHERE NOT EXISTS makes two racing setups create one owner.
        const result = await ctx.db.prepare(
          "INSERT INTO xload_users (id, username, salt, hash, role, created_at) "
          + "SELECT ?, ?, ?, ?, 'owner', ? WHERE NOT EXISTS (SELECT 1 FROM xload_users WHERE role = 'owner')",
        ).bind(id, username, salt, hash, nowSeconds()).run();
        if (!(Number(result.meta?.changes) > 0)) throw new HttpError(409, "The owner account already exists.", { code: "already_set_up" });
        await welcome(ctx, id);
        return withCookie({ ok: true, username }, await ctx.signIn(id), 201);
      });
      router.post("/api/accounts/signin", OPEN, async (ctx) => {
        const { username, password } = await readJson(ctx.request);
        // Something that can't be right gets the same answer as a wrong guess.
        if (typeof username !== "string" || !USERNAME.test(username) || !isValidPassword(password)) throw new HttpError(401, MESSAGES.en["errors.badCredentials"], { code: "bad_credentials" });
        const row = await ctx.db.prepare("SELECT id, salt, hash FROM xload_users WHERE username = ?").bind(username).first();
        const ok = await verifyPassword(password, row?.salt ?? DUMMY.salt, row?.hash ?? DUMMY.hash, ctx.env.PASSWORD_PEPPER);
        if (!row || !ok) throw new HttpError(401, MESSAGES.en["errors.badCredentials"], { code: "bad_credentials" });
        return withCookie({ ok: true }, await ctx.signIn(row.id));
      });
      if (signup) {
        router.post("/api/accounts/signup", OPEN, async (ctx) => {
          const { username, password } = readCredentials(await readJson(ctx.request));
          const { salt, hash } = await hashPassword(password, ctx.env.PASSWORD_PEPPER);
          const id = randomToken(16);
          // The role is always member: nothing in the request is asked.
          const result = await ctx.db.prepare(
            "INSERT INTO xload_users (id, username, salt, hash, role, created_at) SELECT ?1, ?2, ?3, ?4, 'member', ?5 "
            + "WHERE NOT EXISTS (SELECT 1 FROM xload_users WHERE username = ?2)",
          ).bind(id, username, salt, hash, nowSeconds()).run();
          if (!(Number(result.meta?.changes) > 0)) throw new HttpError(409, "That username is taken.", { code: "username_taken" });
          await welcome(ctx, id);
        return withCookie({ ok: true, username }, await ctx.signIn(id), 201);
        });
      }
      router.post("/api/accounts/password", { who: "member", limit: "signin", bypassRules: REASON }, async (ctx) => {
        const body = await readJson(ctx.request);
        const row = await ctx.db.prepare("SELECT salt, hash FROM xload_users WHERE id = ?").bind(ctx.viewer.id).first();
        if (!(await verifyPassword(body.current, row.salt, row.hash, ctx.env.PASSWORD_PEPPER))) {
          throw new HttpError(403, "That isn't your current password.", { code: "bad_credentials" });
        }
        if (!isValidPassword(body.password)) throw new HttpError(400, MESSAGES.en["errors.badPassword"], { code: "bad_password" });
        const { salt, hash } = await hashPassword(body.password, ctx.env.PASSWORD_PEPPER);
        await ctx.db.batch([
          ctx.db.prepare("UPDATE xload_users SET salt = ?, hash = ? WHERE id = ?").bind(salt, hash, ctx.viewer.id),
          ctx.db.prepare("DELETE FROM xload_sessions WHERE user_id = ?").bind(ctx.viewer.id),
        ]);
        return withCookie({ ok: true }, await ctx.signIn(ctx.viewer.id));
      });
      router.post("/api/accounts/role", { who: "owner", bypassRules: REASON }, async (ctx) => {
        const { username, role } = await readJson(ctx.request);
        if (role !== "member" && role !== "staff") throw new HttpError(400, "A role is member or staff.", { code: "bad_role" });
        if (typeof username !== "string") throw new HttpError(400, MESSAGES.en["errors.badUsername"], { code: "bad_username" });
        const result = await ctx.db.prepare("UPDATE xload_users SET role = ? WHERE username = ? AND role <> 'owner'").bind(role, username).run();
        if (!(Number(result.meta?.changes) > 0)) throw new HttpError(404, "Couldn't find that person.", { code: "not_found" });
        return json({ ok: true });
      });
      router.post("/api/accounts/signout", { who: "anyone" }, async (ctx) => withCookie({ ok: true }, await ctx.signOut()));
      router.get("/api/accounts/me", { who: "anyone" }, async (ctx) => json({ user: await currentUser(ctx) }));
    },
  });
}

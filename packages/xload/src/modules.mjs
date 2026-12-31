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

// Project Xload: the built-in core modules. Pick the ones you need:
//
//   createApp({ modules: [d1(), sessions(), i18n({ locales: ["en", "fr"], messages })] })
//
// A module is just defineModule({ ... }); write your own the same way.
import {
  DEFAULT_DB_BINDING, SESSIONS_MIGRATION, checkCsrf, createSessions, defineModule, parseCookies, rateLimit,
} from "@xload/experience";
import { createTranslator, detectLocale, parseAcceptLanguage } from "@xload/frontload/i18n";
import { XLOAD_MESSAGES } from "./layout.mjs";

// d1: ctx.db is the D1 binding (default name DB in wrangler.toml).
export function d1({ binding = DEFAULT_DB_BINDING } = {}) {
  return defineModule({
    id: "d1",
    description: `Cloudflare D1 database (binding ${binding}) as ctx.db`,
    setupDone: (env) => typeof env?.[binding]?.prepare === "function",
    services: { db: (ctx) => ctx.env[binding] },
  });
}

// sessions: signed-in state in D1. ctx.session is { userId, csrf } or null;
// ctx.signIn(userId) / ctx.signOut() return the Set-Cookie value to send.
export function sessions(options = {}) {
  const store = createSessions(options);
  return defineModule({
    id: "sessions",
    deps: ["d1"],
    description: "Sign-in sessions with CSRF protection",
    migrations: [{ name: "xload_sessions", sql: SESSIONS_MIGRATION }],
    services: {
      signIn: (ctx) => async (userId) => {
        const { cookie, csrf } = await store.start(ctx.db, userId);
        ctx.session = { userId, csrf };
        return cookie;
      },
      signOut: (ctx) => async () => {
        const cookie = await store.end(ctx.request, ctx.db);
        ctx.session = null;
        return cookie;
      },
      sessionStore: () => store,
    },
    async middleware(ctx, next) {
      ctx.session = await store.read(ctx.request, ctx.db);
      checkCsrf(ctx.request, ctx.session);
      return next();
    },
  });
}

export const LOCALE_COOKIE = "xload-locale";

// i18n: ctx.locale, ctx.t(key, vars), ctx.tn(key, count, vars). The locale
// comes from the xload-locale cookie, then Accept-Language, then locales[0].
// Plugin messages are merged under the app's (the app wins).
export function i18n({ locales = ["en"], messages = {}, fallback = "en" } = {}) {
  if (!Array.isArray(locales) || locales.length === 0) throw new TypeError("i18n() needs locales: [\"en\", ...]");
  return defineModule({
    id: "i18n",
    description: "Translations: ctx.t / ctx.tn",
    async middleware(ctx, next) {
      const stored = parseCookies(ctx.request.headers.get("Cookie"))[LOCALE_COOKIE];
      const locale = detectLocale(stored, parseAcceptLanguage(ctx.request.headers.get("Accept-Language")), locales);
      const table = (code) => ({ ...XLOAD_MESSAGES, ...ctx.app.pluginMessages(ctx, code), ...(messages[code] ?? {}) });
      const translator = createTranslator(locale, table(locale), table(fallback), { siteName: ctx.app.name });
      ctx.locale = locale;
      ctx.t = translator.t;
      ctx.tn = translator.tn;
      return next();
    },
  });
}

// rateLimits: ctx.rateLimit(scope, actor) against Workers rate-limit
// bindings, e.g. rateLimits({ bindings: { signin: "SIGNIN_LIMITER" } }).
// An unknown scope or a missing binding is a hard 503, never "unlimited".
export function rateLimits({ bindings = {} } = {}) {
  return defineModule({
    id: "rate-limits",
    description: "Workers rate limiting as ctx.rateLimit(scope, actor)",
    limits: Object.keys(bindings),
    services: {
      rateLimit: (ctx) => (scope, actor = "") => rateLimit(ctx.request, ctx.env[bindings[scope]], scope, actor),
    },
  });
}

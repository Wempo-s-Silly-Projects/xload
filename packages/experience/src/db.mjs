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

// Project Experience: D1 helpers. Deliberately thin: the binding itself
// (prepare().bind().first()/all()/run()) stays the API, these only remove
// repetition. Every value is a bound parameter; there is no string-building
// helper here on purpose.
import { HttpError } from "./http.mjs";

export const DEFAULT_DB_BINDING = "DB";

export function requireDb(env, binding = DEFAULT_DB_BINDING) {
  const db = env?.[binding];
  if (!db || typeof db.prepare !== "function") {
    throw new HttpError(503, `The database isn't set up. Add a D1 binding named ${binding} in wrangler.toml.`, {
      code: "db_missing",
    });
  }
  return db;
}

export const first = (db, sql, ...params) => db.prepare(sql).bind(...params).first();
export const all = async (db, sql, ...params) => (await db.prepare(sql).bind(...params).all()).results ?? [];
export const run = (db, sql, ...params) => db.prepare(sql).bind(...params).run();

// requireChanged(result, status, message): a guarded write (UPDATE ... WHERE
// owner = ?) that touched no row answers an HttpError instead of a silent
// success. Wempo's Forum calls this requireMutationApplied.
export function requireChanged(result, status = 404, message = "Couldn't find that.") {
  if (Number(result?.meta?.changes) < 1) throw new HttpError(status, message, { code: "not_changed" });
  return result;
}

// D1 batch = one implicit transaction: all statements apply or none do.
export const batch = (db, statements) => db.batch(statements.map(([sql, ...params]) => db.prepare(sql).bind(...params)));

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

// Project Xload: the JSON API of a table, for tables that ask for one with
// api: "/api/notes". Nothing here decides who may do what: ctx.table() does.
//
//   GET    /api/notes          { items, total }   ?page= &limit=20 &sort=-created_at &q=words &<column>=value (total=0 skips the count)
//   GET    /api/notes/:id      { item }
//   POST   /api/notes          201 { id }  JSON, or multipart/form-data with files
//   PATCH  /api/notes/:id      { ok: true }
//   DELETE /api/notes/:id      { ok: true }
import { HttpError, fileHeaders, json, readForm, securityHeaders } from "@xload/experience";

const OPTIONS = new Set(["page", "limit", "order", "sort", "q", "total"]);

function readQuery(params) {
  const where = {};
  const order = params.get("sort") ?? params.get("order");
  for (const [name, value] of params) if (!OPTIONS.has(name)) where[name] = value;
  return {
    where, search: params.get("q") ?? undefined, page: params.get("page") ?? undefined, limit: params.get("limit") ?? 20,
    order: order ? order.split(",") : undefined,
  };
}

const closed = (rule) => rule.op === "word" && rule.word === "nobody";

// JSON may be as long as the table's texts allow (6 bytes for an escaped character).
const jsonMaximum = (table) => Math.min(16_384 + Object.values(table.columns).reduce((total, item) => total + (item.max ?? 0) * 6, 0), 2_000_000);

export function addTableRoutes(router, table) {
  const body = (request) => readForm(request, 2_000_000, jsonMaximum(table));
  const anyone = Object.freeze({ who: "anyone", table: table.name });
  if (table.api) {
    router.get(table.api, anyone, async (ctx) => {
      const { where, ...options } = readQuery(ctx.url.searchParams);
      const rows = ctx.table(table);
      const items = await rows.list({ ...options, where, names: true });
      return json(ctx.url.searchParams.get("total") !== "0" ? { items, total: await rows.count(where, options) } : { items });
    });
    router.get(table.api + "/:id", anyone, async (ctx) => {
      const item = await ctx.table(table).get(ctx.params.id, { names: true, can: true });
      if (!item) throw new HttpError(404, "Couldn't find that.", { code: "not_found" });
      return json({ item });
    });
    if (!closed(table.rules.create)) {
      router.post(table.api, anyone, async (ctx) => json({ id: await ctx.table(table).create(await body(ctx.request)) }, 201));
    }
    if (!closed(table.rules.update)) {
      router.patch(table.api + "/:id", anyone, async (ctx) => {
        await ctx.table(table).update(ctx.params.id, await body(ctx.request));
        return json({ ok: true });
      });
    }
    if (!closed(table.rules.delete)) {
      router.delete(table.api + "/:id", anyone, async (ctx) => {
        await ctx.table(table).remove(ctx.params.id);
        return json({ ok: true });
      });
    }
  }
  for (const name of table.files) {
    router.get(`/files/${table.name}/:id/${name}`, anyone, async (ctx) => {
      const found = await ctx.table(table).readFile(ctx.params.id, name);
      if (!found) throw new HttpError(404, "Couldn't find that.", { code: "not_found" });
      return new Response(found.bytes, { headers: securityHeaders(new Headers(fileHeaders(found.type))) });
    });
  }
}

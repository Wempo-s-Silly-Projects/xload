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

// The page `xload check` prints: who may read and change what, in words.
export function report({ tables, routes, openDatabase = [] }) {
  const lines = [];
  for (const table of tables) {
    lines.push(`table ${table.name}`, `  read    ${table.read}`, `  create  ${table.create}`, `  update  ${table.update}`, `  delete  ${table.delete}`);
    if (table.tally) lines.push(`  count   ${table.tally}`);
    for (const [name, rules] of Object.entries(table.columns)) {
      lines.push(`  ${name}: ` + Object.entries(rules).map(([side, rule]) => `${side} ${rule}`).join(", "));
    }
    for (const note of table.notes) lines.push("  note: " + note);
  }
  lines.push("routes");
  for (const route of routes) {
    lines.push(`  ${route.method.padEnd(6)} ${route.path}  ${route.who}` + (route.limit ? `, limit ${route.limit}` : ""));
  }
  const bypasses = routes.filter((route) => route.bypassRules);
  lines.push(`routes that skip the table rules: ${bypasses.length}`, ...bypasses.map((route) => `  ${route.method} ${route.path}: ${route.bypassRules}`));
  if (openDatabase.length > 0) lines.push(`modules with the open database, outside the table rules: ${openDatabase.join(", ")}`);
  return lines.join("\n");
}

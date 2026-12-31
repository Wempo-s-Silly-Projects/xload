#!/usr/bin/env node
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

// The xload command: new, templates, sync, check, build, dev.
import { create, listTemplates } from "../src/cli/new.mjs";
import { sync } from "../src/cli/sync.mjs";
import { build } from "../src/cli/build.mjs";
// dev loads node:sqlite, so it's imported only when `xload dev` runs.

const HELP = `xload: Project Xload

  xload new <dir> [--template <name>]   start an app (no template = bare minimum)
  xload templates                       list the templates
  xload sync                            generate content, copy browser files, write migrations
  xload build                           prerender pages into dist/
  xload check                           list who may read and change everything
  xload dev [--port 8787]               run the app locally (Node + a local D1 stand-in)
`;

function option(args, name, fallback = null) {
  const index = args.indexOf(name);
  if (index < 0) return fallback;
  const value = args[index + 1];
  if (!value || value.startsWith("--")) throw new Error(`${name} needs a value`);
  return value;
}

async function main([command, ...args]) {
  switch (command) {
    case "new": {
      if (!args[0] || args[0].startsWith("--")) throw new Error("Usage: xload new <dir> [--template <name>]");
      const dir = await create(args[0], { template: option(args, "--template") });
      console.log(`Made ${dir}. Next: cd into it, pnpm install, pnpm dev`);
      return;
    }
    case "templates":
      console.log((await listTemplates()).join("\n") || "(no templates found)");
      return;
    case "sync":
      await sync(process.cwd());
      return;
    case "check": {
      const { check } = await import("../src/cli/check.mjs");
      console.log(await check(process.cwd()));
      return;
    }
    case "build":
      await build(process.cwd());
      return;
    case "dev": {
      const port = Number(option(args, "--port", "8787"));
      if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("--port is a number from 1 to 65535");
      const { dev } = await import("../src/cli/dev.mjs");
      await dev(process.cwd(), { port });
      return;
    }
    case undefined:
    case "help":
    case "--help":
      console.log(HELP);
      return;
    default:
      throw new Error(`Unknown command "${command}".\n\n${HELP}`);
  }
}

main(process.argv.slice(2)).catch((error) => {
  console.error("xload:", error.message);
  process.exitCode = 1;
});

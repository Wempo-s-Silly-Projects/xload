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

// `xload new <dir> [--template <name>]`: start an app. With no template you
// get the bare minimum (one app.mjs, an empty public/, wrangler.toml), on
// purpose: Xload has no starter template. Templates are complete examples
// you start from when one is close to what you want.
import { cp, mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const PACKAGE_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const TEMPLATES_DIR = resolve(PACKAGE_DIR, "..", "..", "templates");
const SKIP = new Set(["node_modules", "dist", ".xload", ".wrangler", ".dev.vars"]);

export async function listTemplates() {
  if (!existsSync(TEMPLATES_DIR)) return [];
  return (await readdir(TEMPLATES_DIR, { withFileTypes: true })).filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort();
}

// Until Xload is on npm, new apps link the local clone's packages.
function xloadDependency() {
  return "link:" + PACKAGE_DIR;
}

const EMPTY_APP = `import { createApp, definePage, html } from "xload";

const home = definePage({
  path: "/",
  who: "anyone",
  render: () => html\`<h1>Hello from Xload</h1><p>Edit app.mjs to start.</p>\`,
});

export default createApp({ name: "NAME", pages: [home] });
`;

const WRANGLER = `name = "NAME"
main = "app.mjs"
compatibility_date = "2026-12-08"

[assets]
directory = "public"
binding = "ASSETS"
`;

const GITIGNORE = "node_modules/\ndist/\n.xload/\n.wrangler/\n.dev.vars\npublic/_xload/\n";

function packageJson(name) {
  return JSON.stringify({
    name,
    private: true,
    type: "module",
    scripts: { dev: "xload dev", build: "xload build", sync: "xload sync", deploy: "xload sync && wrangler deploy" },
    dependencies: { xload: xloadDependency() },
  }, null, 2) + "\n";
}

// A template's code is the new owner's to license, so our notice comes off
// (LICENSE-APPS.md, point 4). Xload's own browser files in _xload keep it.
const NOTICE = /^(?:\/\/ Copyright[^\n]*\n(?:\/\/[^\n]*\n)*?\/\/ SPDX-FileCopyrightText[^\n]*\n|\/\*\n \* Copyright(?:(?!\*\/)[^])*?SPDX-FileCopyrightText(?:(?!\*\/)[^])*\*\/\n)\n?/;
export const withoutNotice = (text) => text.replace(NOTICE, "");

async function dropNotices(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== "_xload") await dropNotices(path);
    } else if (/\.(mjs|js|css)$/.test(entry.name)) await writeFile(path, withoutNotice(await readFile(path, "utf8")));
  }
}

export async function create(target, { template = null } = {}) {
  const dir = resolve(target);
  const name = basename(dir).toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "") || "xload-app";
  if (existsSync(dir) && (await readdir(dir)).length > 0) throw new Error(`${dir} isn't empty.`);
  if (template) {
    const source = join(TEMPLATES_DIR, template);
    if (!/^[a-z0-9-]+$/.test(template) || !existsSync(source)) {
      throw new Error(`No template "${template}". Templates: ${(await listTemplates()).join(", ") || "none"}`);
    }
    await cp(source, dir, { recursive: true, filter: (path) => !SKIP.has(basename(path)) });
    await dropNotices(dir);
    const pkgFile = join(dir, "package.json");
    const pkg = JSON.parse(await readFile(pkgFile, "utf8"));
    pkg.name = name;
    delete pkg.license; // theirs to pick (LICENSE-APPS.md)
    pkg.dependencies = { ...pkg.dependencies, xload: xloadDependency() };
    await writeFile(pkgFile, JSON.stringify(pkg, null, 2) + "\n");
  } else {
    await mkdir(join(dir, "public"), { recursive: true });
    await writeFile(join(dir, "app.mjs"), EMPTY_APP.replace("NAME", name));
    await writeFile(join(dir, "wrangler.toml"), WRANGLER.replace("NAME", name));
    await writeFile(join(dir, "package.json"), packageJson(name));
    await writeFile(join(dir, "public", ".gitkeep"), "");
  }
  await writeFile(join(dir, ".gitignore"), GITIGNORE);
  return dir;
}

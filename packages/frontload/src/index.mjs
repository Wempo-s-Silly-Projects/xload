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

// Project Frontload: the browser half of Project Xload.
// Served at /_xload/frontload/ and mapped to the bare name "frontload" by
// the page's import map, so app code writes: import { api, h } from "frontload";
export { api, setCsrfToken, useTranslator, errorMessageFor, errorKeyFor } from "./api.mjs";
export { h, mount, text, safeUrl, readJson } from "./dom.mjs";
export { createTranslator, interpolate, detectLocale, matchLocale, localeDir, parseAcceptLanguage } from "./i18n.mjs";
export { createRouter, isPlainLeftClick } from "./router.mjs";
export { hydrateIslands, hydrateIsland } from "./islands.mjs";
export { compilePattern, matchPattern, fillPattern, patternScore } from "./pattern.mjs";

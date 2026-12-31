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

// Project Frontload: forms and buttons that call the API without a script of
// your own.
//
//   <form data-api="/api/notes" data-then="/notes/{id}">...fields...
//     <p role="alert" hidden></p><button>Save</button></form>
//   <button data-api="/api/notes/abc" data-method="DELETE" data-confirm="Really delete?" data-then="/">Delete</button>
//
// data-method is POST unless you say otherwise. data-then is where to go
// next ({id} becomes the new row's id); without it the page reloads. Errors
// show in the form's role="alert" element.
import { api } from "./api.mjs";

// The next page: always a path on this site.
export function nextPage(template, result) {
  if (!template) return null;
  const path = template.replace("{id}", encodeURIComponent(result?.id ?? ""));
  return path.startsWith("/") && !path.startsWith("//") && !path.startsWith("/\\") ? path : null;
}

export function bodyOf(form) {
  const data = new FormData(form);
  for (const box of form.querySelectorAll('input[type="checkbox"][name]')) data.set(box.name, box.checked ? "true" : "false");
  return form.querySelector('input[type="file"]') ? data : Object.fromEntries(data);
}

async function run(element, body) {
  const form = element.closest("form") ?? element;
  const alert = form.querySelector?.('[role="alert"]');
  const button = element.matches("form") ? element.querySelector('button[type="submit"], button:not([type])') : element;
  if (button) button.disabled = true;
  try {
    const result = await api(element.dataset.api, { method: element.dataset.method ?? "POST", body });
    const next = nextPage(element.dataset.then, result);
    if (next) location.assign(next);
    else location.reload();
  } catch (error) {
    if (alert) {
      alert.textContent = error.message;
      alert.hidden = false;
    } else if (button) button.textContent = error.message;
    if (button) button.disabled = false;
  }
}

globalThis.document?.addEventListener("submit", (event) => {
  const form = event.target.closest?.("form[data-api]");
  if (!form) return;
  event.preventDefault();
  run(form, bodyOf(form));
});

globalThis.document?.addEventListener("click", (event) => {
  const button = event.target.closest?.("button[data-api]");
  if (!button) return;
  event.preventDefault();
  // Two clicks for anything with data-confirm: the first one asks.
  if (button.dataset.confirm && !button.dataset.armed) {
    button.dataset.armed = "1";
    button.textContent = button.dataset.confirm;
    return;
  }
  run(button, button.dataset.body ? JSON.parse(button.dataset.body) : undefined);
});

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

// Project Xload accounts plugin, browser side: submits the sign-in / setup
// forms as JSON through Frontload's api() and wires the sign-out button.
import { api } from "frontload";

const ENDPOINTS = { signin: "/api/accounts/signin", setup: "/api/accounts/setup", signup: "/api/accounts/signup" };

function showError(form, message) {
  const box = form.querySelector(".xload-form-error");
  if (!box) return;
  box.textContent = message;
  box.hidden = false;
}

document.addEventListener("submit", async (event) => {
  const form = event.target.closest?.("form[data-xload-form]");
  if (!form) return;
  const endpoint = ENDPOINTS[form.getAttribute("data-xload-form")];
  if (!endpoint) return;
  event.preventDefault();
  const button = form.querySelector('button[type="submit"]');
  if (button) button.disabled = true;
  try {
    await api(endpoint, { method: "POST", body: Object.fromEntries(new FormData(form)) });
    location.assign("/");
  } catch (error) {
    showError(form, error.message);
  } finally {
    if (button) button.disabled = false;
  }
});

document.addEventListener("click", async (event) => {
  if (!event.target.closest?.("[data-xload-signout]")) return;
  try {
    await api("/api/accounts/signout", { method: "POST" });
  } finally {
    location.assign("/");
  }
});

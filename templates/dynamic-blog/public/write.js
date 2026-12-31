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

// Browser side of the posts plugin: publish from /write, delete from a post.
// Every request goes through Frontload's api() (CSRF + same-site + errors).
import { api } from "frontload";

document.addEventListener("submit", async (event) => {
  const form = event.target.closest?.("form[data-write-post]");
  if (!form) return;
  event.preventDefault();
  const button = form.querySelector('button[type="submit"]');
  const errorBox = form.querySelector(".xload-form-error");
  button.disabled = true;
  try {
    const { slug } = await api("/api/posts", { method: "POST", body: Object.fromEntries(new FormData(form)) });
    location.assign("/posts/" + encodeURIComponent(slug));
  } catch (error) {
    errorBox.textContent = error.message;
    errorBox.hidden = false;
    button.disabled = false;
  }
});

// Two clicks to delete: the first one asks, the second one does it.
document.addEventListener("click", async (event) => {
  const button = event.target.closest?.("[data-delete-post]");
  if (!button) return;
  if (!button.dataset.armed) {
    button.dataset.armed = "1";
    button.textContent = button.dataset.confirm;
    return;
  }
  button.disabled = true;
  try {
    await api("/api/posts/" + encodeURIComponent(button.dataset.deletePost), { method: "DELETE" });
    location.assign("/");
  } catch (error) {
    button.textContent = error.message;
    button.disabled = false;
  }
});

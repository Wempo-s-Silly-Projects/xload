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

// The counter island: built with Frontload's h(), never innerHTML.
import { h, mount } from "frontload";

export default function counter(element, { start = 0 }) {
  let count = Number(start) || 0;
  const label = h("span", { class: "count" }, String(count));
  const bump = (by) => () => {
    count += by;
    label.textContent = String(count);
  };
  mount(element, h("p", { class: "counter" },
    h("button", { type: "button", aria: { label: "Minus one" }, on: { click: bump(-1) } }, "−"),
    " Count: ", label, " ",
    h("button", { type: "button", aria: { label: "Plus one" }, on: { click: bump(1) } }, "+"),
  ));
}

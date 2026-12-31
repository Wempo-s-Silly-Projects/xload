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

// Full app template: a book club. Members add books with a cover, review
// them, and keep private reading notes. Staff can take reviews down. All of
// "who may see and change what" is in the three tables below.
import {
  author, created, createApp, d1, defineTable, definePage, file, flag, html, integer, rateLimits, ref, sessions, text, when,
} from "xload";
import { accounts } from "xload/plugins/accounts";

const books = defineTable("books", {
  columns: {
    added_by: author(),
    title: text({ max: 120, search: true }),
    writer: text({ max: 120, search: true }),
    cover: file({ optional: true }),
    created_at: created(),
  },
  read: "anyone", create: "member", update: ["author", "staff"], delete: ["author", "staff"],
  api: "/api/books",
});

const reviews = defineTable("reviews", {
  columns: {
    book_id: ref("books"),
    by_id: author(),
    stars: integer({ min: 1, max: 5 }),
    body: text({ max: 2000, multiline: true }),
    taken_down: flag({ write: "staff" }),
    created_at: created(),
  },
  read: [when({ taken_down: false }), "author", "staff"],
  create: "member", update: ["author", "staff"], delete: ["author", "staff"],
  unique: [["book_id", "by_id"]],
  api: "/api/reviews",
});

const notes = defineTable("notes", {
  columns: { book_id: ref("books"), by_id: author(), body: text({ max: 5000 }), created_at: created() },
  read: "author", create: "member", update: "author", delete: "author",
  api: "/api/notes",
});

const formError = html`<p role="alert" hidden></p>`;

const home = definePage({
  path: "/",
  who: "anyone",
  prerender: false,
  title: "Books",
  load: async (ctx) => {
    const search = ctx.url.searchParams.get("q") ?? "";
    return { search, books: await ctx.table(books).list({ search, order: "title", names: true }) };
  },
  render: (ctx) => html`<h1>Books</h1>
<form method="get"><label>Find <input name="q" type="search" value="${ctx.data.search}"></label></form>
<ul>${ctx.data.books.map((book) => html`<li><a href="/books/${book.id}">${book.title}</a> by ${book.writer}, added by ${book.added_by_name}</li>`)}</ul>
${ctx.viewer ? html`<h2>Add a book</h2>
<form data-api="/api/books" data-then="/books/{id}">
<label>Title <input name="title" required maxlength="120"></label>
<label>Writer <input name="writer" required maxlength="120"></label>
<label>Cover <input name="cover" type="file" accept="image/png,image/jpeg,image/webp,image/gif"></label>
${formError}<button>Add</button></form>` : html`<p><a href="/signin">Sign in</a> to add one.</p>`}`,
});

const bookPage = definePage({
  path: "/books/:id",
  who: "anyone",
  title: (ctx) => ctx.data.book.title,
  load: async (ctx) => {
    const book = await ctx.table(books).get(ctx.params.id, { can: true });
    if (!book) return null;
    const where = { book_id: book.id };
    return {
      book,
      reviews: await ctx.table(reviews).list({ where, names: true, can: true }),
      notes: await ctx.table(notes).list({ where }),
    };
  },
  render: (ctx) => {
    const { book } = ctx.data;
    return html`<h1>${book.title}</h1><p>by ${book.writer}</p>
${book.cover ? html`<img src="${book.cover}" alt="Cover of ${book.title}" width="200">` : ""}
${book.can.delete ? html`<button data-api="/api/books/${book.id}" data-method="DELETE" data-confirm="Really delete?" data-then="/">Delete</button>` : ""}
<h2>Reviews</h2>
<ul>${ctx.data.reviews.map((review) => html`<li>${review.stars}/5 from ${review.by_id_name}: ${review.body}
${review.can.delete ? html`<button data-api="/api/reviews/${review.id}" data-method="DELETE" data-confirm="Really delete?">Delete</button>` : ""}</li>`)}</ul>
${ctx.viewer ? html`<form data-api="/api/reviews"><input type="hidden" name="book_id" value="${book.id}">
<label>Stars <input name="stars" type="number" min="1" max="5" required></label>
<label>Review <textarea name="body" required maxlength="2000"></textarea></label>
${formError}<button>Post review</button></form>
<h2>Your private notes</h2>
<ul>${ctx.data.notes.map((note) => html`<li>${note.body}</li>`)}</ul>
<form data-api="/api/notes"><input type="hidden" name="book_id" value="${book.id}">
<label>Note <textarea name="body" required maxlength="5000"></textarea></label>
${formError}<button>Keep note</button></form>` : ""}`;
  },
});

export default createApp({
  name: "Book club",
  modules: [d1(), sessions(), rateLimits({ bindings: { signin: "SIGNIN_LIMITER", write: "WRITE_LIMITER" } })],
  plugins: [accounts({ signup: true })],
  tables: [books, reviews, notes],
  pages: [home, bookPage],
  styles: ["/styles.css"],
});

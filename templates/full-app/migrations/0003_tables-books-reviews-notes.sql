-- Written by `xload sync` from defineTable().
CREATE TABLE IF NOT EXISTS xload_files (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL,
  bytes BLOB NOT NULL
);
CREATE TABLE IF NOT EXISTS books (
  id TEXT PRIMARY KEY,
  added_by TEXT NOT NULL,
  title TEXT NOT NULL,
  writer TEXT NOT NULL,
  cover TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS books_added_by ON books (added_by);
CREATE TRIGGER IF NOT EXISTS books_cover_gone AFTER DELETE ON books BEGIN
  DELETE FROM xload_files WHERE id = OLD.cover;
END;
CREATE TRIGGER IF NOT EXISTS books_cover_swap AFTER UPDATE OF cover ON books WHEN OLD.cover IS NOT NEW.cover BEGIN
  DELETE FROM xload_files WHERE id = OLD.cover;
END;
CREATE TABLE IF NOT EXISTS reviews (
  id TEXT PRIMARY KEY,
  book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  by_id TEXT NOT NULL,
  stars INTEGER NOT NULL,
  body TEXT NOT NULL,
  taken_down INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS reviews_book_id_by_id_one ON reviews (book_id, by_id);
CREATE INDEX IF NOT EXISTS reviews_book_id ON reviews (book_id);
CREATE INDEX IF NOT EXISTS reviews_by_id ON reviews (by_id);
CREATE TABLE IF NOT EXISTS notes (
  id TEXT PRIMARY KEY,
  book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  by_id TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS notes_book_id ON notes (book_id);
CREATE INDEX IF NOT EXISTS notes_by_id ON notes (by_id);

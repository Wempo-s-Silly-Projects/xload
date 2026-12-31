-- Written by `xload sync` from defineTable().
CREATE TABLE IF NOT EXISTS blog_posts (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  author_id TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS blog_posts_slug_one ON blog_posts (slug);
CREATE INDEX IF NOT EXISTS blog_posts_author_id ON blog_posts (author_id);

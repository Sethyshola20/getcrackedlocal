PRAGMA journal_mode=WAL;
PRAGMA foreign_keys=ON;
PRAGMA busy_timeout=5000;

-- Existing names and columns are retained so accounts and sessions survive the refactor.
CREATE TABLE IF NOT EXISTS users (
 id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE,
 password_hash TEXT NOT NULL, goal INTEGER NOT NULL DEFAULT 5, timezone TEXT NOT NULL DEFAULT 'UTC',
 review_pace INTEGER NOT NULL DEFAULT 100,
 created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
CREATE TABLE IF NOT EXISTS sessions (
 token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS attempts (
 id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 question_id TEXT NOT NULL, answer TEXT NOT NULL, choices TEXT NOT NULL DEFAULT '[]', score INTEGER NOT NULL DEFAULT -1,
 elapsed_seconds INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL
);
-- attempts_user serves the activity read (learning.go ActivitySince): the
-- streak/heatmap window WHERE user_id=? AND created_at>=?, covered by the index.
CREATE INDEX IF NOT EXISTS attempts_user ON attempts(user_id,created_at);
-- attempts_cursor serves the keyset pagination of GET /api/attempts and the
-- bootstrap window (learning.go Attempts): WHERE user_id=? [AND id<?] ORDER BY
-- id DESC LIMIT ? — the id range and the newest-first order are the index order,
-- so no sort node is needed. (id is the INTEGER PRIMARY KEY, i.e. the rowid.)
CREATE INDEX IF NOT EXISTS attempts_cursor ON attempts(user_id,id);
CREATE TABLE IF NOT EXISTS assessments (
 attempt_id INTEGER PRIMARY KEY REFERENCES attempts(id) ON DELETE CASCADE, criteria TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS progress (
 user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, question_id TEXT NOT NULL,
 attempts INTEGER NOT NULL DEFAULT 0, best_score INTEGER NOT NULL DEFAULT 0, last_score INTEGER NOT NULL DEFAULT -1,
 due_at TEXT NOT NULL DEFAULT '', interval_days INTEGER NOT NULL DEFAULT 0, bookmarked INTEGER NOT NULL DEFAULT 0,
 PRIMARY KEY(user_id,question_id)
);
CREATE TABLE IF NOT EXISTS lesson_progress (
 user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, lesson_id TEXT NOT NULL,
 completed INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL,
 PRIMARY KEY(user_id,lesson_id)
);
CREATE TABLE IF NOT EXISTS notes (
 user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, question_id TEXT NOT NULL,
 body TEXT NOT NULL, updated_at TEXT NOT NULL,
 PRIMARY KEY(user_id,question_id)
);
-- The composite PKs above are their tables' serving indexes: (user_id,question_id)
-- answers progress/notes point reads and the per-user ordered reads, and
-- (user_id,lesson_id) answers lesson lookups.
-- Informational only: schema application is IF NOT EXISTS-driven, nothing
-- reads or branches on this value (see ADR 001 and migration_test.go).
PRAGMA user_version=4;

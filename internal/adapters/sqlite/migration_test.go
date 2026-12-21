package sqlite

import (
	"context"
	"database/sql"
	"path/filepath"
	"testing"
	"time"
	"understack/internal/identity/domain"
)

// oldUsersDDL is the users/sessions DDL exactly as the previous release
// created it: no review_pace column and user_version 2. A database made from
// it must keep every account when reopened by the current schema.
const oldUsersDDL = `
CREATE TABLE IF NOT EXISTS users (
 id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE,
 password_hash TEXT NOT NULL, goal INTEGER NOT NULL DEFAULT 5, timezone TEXT NOT NULL DEFAULT 'UTC',
 created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
CREATE TABLE IF NOT EXISTS sessions (
 token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at TEXT NOT NULL
);
PRAGMA user_version=2;`

func TestExistingDatabaseGainsReviewPace(t *testing.T) {
	path := filepath.Join(t.TempDir(), "legacy.db")
	legacy, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = legacy.Exec(oldUsersDDL); err != nil {
		t.Fatal(err)
	}
	if _, err = legacy.Exec(`INSERT INTO users(id,name,email,password_hash,goal,timezone) VALUES(7,'Legacy User','legacy@example.test','$2a$hash',9,'Europe/Paris')`); err != nil {
		t.Fatal(err)
	}
	if _, err = legacy.Exec("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES('hash-1',7,'2099-01-01T00:00:00Z')"); err != nil {
		t.Fatal(err)
	}
	if err = legacy.Close(); err != nil {
		t.Fatal(err)
	}

	// The NEW schema opens the OLD database: the guarded ALTER adds the column
	// and existing rows get the DEFAULT 100 backfilled.
	store, err := Open(path)
	if err != nil {
		t.Fatalf("open legacy database with new schema: %v", err)
	}
	defer func() { _ = store.Close() }()
	ctx := context.Background()
	a, err := store.Accounts().ByEmail(ctx, "legacy@example.test")
	if err != nil {
		t.Fatalf("legacy account unreadable after migration: %v", err)
	}
	if a.ID != 7 || a.Name != "Legacy User" || a.Goal != 9 || a.Timezone != "Europe/Paris" {
		t.Fatalf("legacy account fields corrupted: %+v", a)
	}
	if a.ReviewPace != domain.ReviewPaceStandard {
		t.Fatalf("legacy account must default to the standard pace, got %d", a.ReviewPace)
	}
	// The session join selects the new column too.
	if _, err = store.Sessions().Resolve(ctx, "hash-1", time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)); err != nil {
		t.Fatalf("session resolve after migration: %v", err)
	}
	// Saving an existing account still works and the pace is persisted.
	a.ReviewPace = domain.ReviewPaceAggressive
	if err = store.Accounts().Save(ctx, a); err != nil {
		t.Fatalf("save legacy account: %v", err)
	}
	if a, err = store.Accounts().ByEmail(ctx, "legacy@example.test"); err != nil || a.ReviewPace != domain.ReviewPaceAggressive {
		t.Fatalf("pace change not persisted on legacy account: %+v %v", a, err)
	}
	// Reopening once more must not add the column twice.
	again, err := Open(path)
	if err != nil {
		t.Fatalf("reopen after migration: %v", err)
	}
	defer func() { _ = again.Close() }()
	if a, err = again.Accounts().ByEmail(ctx, "legacy@example.test"); err != nil || a.ReviewPace != domain.ReviewPaceAggressive {
		t.Fatalf("account unreadable after second migration pass: %+v %v", a, err)
	}
}

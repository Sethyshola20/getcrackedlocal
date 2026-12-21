// Package sqlite implements persistence ports. It contains SQL, never grading
// rules, authentication policy, HTTP handling, or review scheduling decisions.
package sqlite

import (
	"context"
	"database/sql"
	_ "embed"
	"fmt"
	_ "modernc.org/sqlite"
	"os"
	"path/filepath"
	identity "understack/internal/identity/application"
	learning "understack/internal/learning/application"
)

//go:embed schema.sql
var schema string

type Store struct{ db *sql.DB }

func Open(path string) (*Store, error) {
	if err := os.MkdirAll(filepath.Dir(path), 0700); err != nil {
		return nil, err
	}
	db, err := sql.Open("sqlite", path)
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(1)
	if _, err = db.Exec(schema); err != nil {
		_ = db.Close()
		return nil, fmt.Errorf("migrate sqlite: %w", err)
	}
	// schema.sql only creates missing tables, so columns added after the first
	// release are applied here, guarded, to keep existing databases valid.
	for _, column := range []struct{ name, definition string }{
		{"review_pace", "INTEGER NOT NULL DEFAULT 100"},
	} {
		if err = ensureColumn(db, "users", column.name, column.definition); err != nil {
			_ = db.Close()
			return nil, fmt.Errorf("migrate sqlite: %w", err)
		}
	}
	return &Store{db}, nil
}

// ensureColumn adds a column to an existing table when absent, using the
// table_info pragma because SQLite has no ADD COLUMN IF NOT EXISTS.
func ensureColumn(db *sql.DB, table, column, definition string) error {
	rows, err := db.Query(fmt.Sprintf("PRAGMA table_info(%s)", table))
	if err != nil {
		return err
	}
	// The scan and rows.Err() failures are returned below; a deferred Close
	// failure could only mask them.
	defer func() { _ = rows.Close() }()
	for rows.Next() {
		var cid int
		var name, kind string
		var notNull, pk int
		var dflt sql.NullString
		if err = rows.Scan(&cid, &name, &kind, &notNull, &dflt, &pk); err != nil {
			return err
		}
		if name == column {
			return nil
		}
	}
	if err = rows.Err(); err != nil {
		return err
	}
	_, err = db.Exec(fmt.Sprintf("ALTER TABLE %s ADD COLUMN %s %s", table, column, definition))
	return err
}
func (s *Store) Close() error                   { return s.db.Close() }
func (s *Store) Accounts() *AccountRepository   { return &AccountRepository{s.db} }
func (s *Store) Sessions() *SessionRepository   { return &SessionRepository{s.db} }
func (s *Store) Learning() *LearningRepository  { return &LearningRepository{s.db} }
func (s *Store) Ping(ctx context.Context) error { return s.db.PingContext(ctx) }

var _ identity.Accounts = (*AccountRepository)(nil)
var _ identity.Sessions = (*SessionRepository)(nil)
var _ learning.Reader = (*LearningRepository)(nil)
var _ learning.UnitOfWork = (*LearningRepository)(nil)

package sqlite

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"path/filepath"
	"testing"
	"time"
	"understack/internal/learning/application"
	"understack/internal/learning/domain"
)

// This file measures what wave 8's attempts_cursor index buys the paginated
// history read in wall-clock terms. queryplan_test.go proves the plan shape —
// an index seek on (user_id, id) instead of a temp B-tree sort — but a proven
// shape is not a proven number, so this file times the same walk end to end.
//
// The walk is the production path, not an approximation: each page is read
// through Practice.AttemptHistory, which asks LearningRepository.Attempts
// (the real SQL fragments of attemptColumns/attemptJoin) for page.Limit+1
// rows, truncates the over-fetch row, hands back the NextCursor, and the walk
// stops as soon as hasMore is false. Page size 50 is the endpoint default
// (httpapi attemptHistoryDefaultLimit), so 10000 attempts are 200 pages.
//
// Two variants share one seeding routine and differ only in the index:
//
//   - BenchmarkKeysetPagination: schema as shipped since wave 8 (indexed).
//   - BenchmarkKeysetPaginationNoCursorIndex: same seed, then
//     DROP INDEX IF EXISTS attempts_cursor — the pre-wave-8 shape.
//
// The Go -bench pattern matches unanchored, so the gate line
// `-bench BenchmarkKeysetPagination` runs both variants in one command. Each
// variant opens and seeds its own store (b.TempDir), so the pair measures the
// same walk on independently seeded, identical-shaped data; seeding happens
// before ResetTimer and never lands in the numbers. Benchmarks run only under
// -bench, which keeps this file out of the default `go test` path.
//
// MEASURED (dated snapshots, not gates):
//
// Measured 2026-12-21, docker-less on the host, workspace caches
// (.gocache/.gopath/.golangci-cache): Apple M4, go1.26.4, darwin/arm64,
// modernc.org/sqlite 1.36.3, one user, 10000 attempts, 50-row pages,
// 200 pages per walk, -benchtime=100x -benchmem -count=3.
//
//	shape                      ns/op per walk            per page        B/op      allocs/op
//	indexed (attempts_cursor)  23.1–24.0 ms (1st run 38.1 ms, cold)  116–120 µs   ~13.13 MB  312,099–312,100
//	index dropped              738.1–750.6 ms                        3.69–3.75 ms ~13.13 MB  312,099
//
// The index is ~31–32x faster on the full walk at this scale (~20x even
// against the cold first run). Allocations are identical: the win is
// SQLite-side — without attempts_cursor every page re-seeks the user via
// attempts_user and pays a temp B-tree sort over the matched rows (the
// pre-wave-8 shape; EXPLAIN QUERY PLAN confirms SEARCH a USING INDEX
// attempts_user (user_id=?) + USE TEMP B-TREE FOR ORDER BY), while the
// indexed shape reads 51 rows straight off the cursor index with no sort.

const (
	// benchUserMain/benchUserSide are the seeded accounts. Attempt ids
	// interleave both users (every benchSideEvery-th id), so a pagination
	// cursor always has foreign ids on both sides and can never be trusted
	// on its own — the same scoping realism as queryplan_test.go.
	benchUserMain = int64(1) // 10000 attempts
	benchUserSide = int64(2) // 100 attempts
	// benchMainAttempts is the history the walk must exhaust at the
	// production page size; large enough for the sort cost to be real.
	benchMainAttempts = 10000
	benchSideAttempts = 100
	// benchSideEvery = 101 spreads the 100 side attempts evenly across the
	// 10100 seeded ids (i%101==0), so cursors always straddle foreign ids.
	benchSideEvery = benchSideAttempts + 1
	// benchPageSize is the production page size (httpapi
	// attemptHistoryDefaultLimit); the reader is asked page.Limit+1 rows per
	// page so hasMore is decided by the over-fetch, exactly as in
	// application.History.
	benchPageSize = 50
	// benchMainPages is the expected page count of one full walk.
	benchMainPages = benchMainAttempts / benchPageSize
)

// seedBenchmarkStore opens the store through the production boot path and
// fills it the way seedQueryPlanStore does, at pagination scale: one main
// account with 10000 attempts and one side account with 100, ids interleaved
// so every cursor straddles foreign ids, created_at advancing with the id,
// and assessments on every fourth main attempt to keep the join realistic.
func seedBenchmarkStore(b *testing.B) *Store {
	b.Helper()
	store, err := Open(filepath.Join(b.TempDir(), "benchmark.db"))
	if err != nil {
		b.Fatalf("open store: %v", err)
	}
	tx, err := store.db.Begin()
	if err != nil {
		b.Fatal(err)
	}
	for _, u := range []struct {
		id    int64
		email string
	}{{benchUserMain, "bench-main@example.test"}, {benchUserSide, "bench-side@example.test"}} {
		if _, err = tx.Exec("INSERT INTO users(id,name,email,password_hash) VALUES(?,?,?,'$2a$hash')", u.id, "Bench User", u.email); err != nil {
			b.Fatal(err)
		}
	}
	attempt, err := tx.Prepare("INSERT INTO attempts(user_id,question_id,answer,choices,score,elapsed_seconds,created_at) VALUES(?,?,?,?,?,?,?)")
	if err != nil {
		b.Fatal(err)
	}
	defer func() { _ = attempt.Close() }()
	assessment, err := tx.Prepare("INSERT INTO assessments(attempt_id,criteria) VALUES(?,?)")
	if err != nil {
		b.Fatal(err)
	}
	defer func() { _ = assessment.Close() }()

	base := time.Date(2026, 1, 1, 12, 0, 0, 0, time.UTC)
	for i := 1; i <= benchMainAttempts+benchSideAttempts; i++ {
		user := benchUserMain
		if i%benchSideEvery == 0 {
			user = benchUserSide
		}
		created := base.Add(time.Duration(i) * time.Minute).Format(time.RFC3339)
		result, err := attempt.Exec(user, fmt.Sprintf("question-%02d", i%40), "answer", "[]", i%100, 30, created)
		if err != nil {
			b.Fatal(err)
		}
		if user == benchUserMain && i%4 == 0 {
			id, err := result.LastInsertId()
			if err != nil {
				b.Fatal(err)
			}
			if _, err = assessment.Exec(id, "[true,false]"); err != nil {
				b.Fatal(err)
			}
		}
	}
	if err = tx.Commit(); err != nil {
		b.Fatal(err)
	}
	return store
}

// walkAttemptHistory walks the whole history of the main account the way
// GET /api/attempts does it: application.History with the production page
// size, one read of page.Limit+1 rows per page, cursor = NextCursor, stop as
// soon as hasMore is false. The walk asserts its own shape — exactly
// benchMainPages pages, every seeded main attempt seen once — so a seeding or
// paging bug fails the benchmark instead of quietly faking a timing.
func walkAttemptHistory(b *testing.B, store *Store) {
	b.Helper()
	practice := application.New(nil, nil, store.Learning(), nil)
	learner := domain.LearnerID(benchUserMain)
	ctx := context.Background()
	pages, seen := 0, 0
	for cursor := domain.AttemptID(0); ; {
		history, err := practice.AttemptHistory(ctx, learner, application.AttemptPage{Before: cursor, Limit: benchPageSize})
		if err != nil {
			b.Fatalf("history page at cursor %d: %v", cursor, err)
		}
		pages++
		seen += len(history.Attempts)
		if !history.HasMore {
			break
		}
		cursor = history.NextCursor
	}
	if pages != benchMainPages || seen != benchMainAttempts {
		b.Fatalf("walk read %d pages for %d attempts, want %d pages for %d", pages, seen, benchMainPages, benchMainAttempts)
	}
}

// requireCursorIndex proves, before any timing, which shape is under test:
// the indexed variant must see attempts_cursor and the dropped variant must
// not. Without this guard a silently failed DROP INDEX would time the same
// plan twice and print a pair whose two numbers mean nothing.
func requireCursorIndex(b *testing.B, db *sql.DB, want bool) {
	b.Helper()
	var name string
	err := db.QueryRow("SELECT name FROM sqlite_master WHERE type='index' AND name='attempts_cursor'").Scan(&name)
	switch {
	case want && errors.Is(err, sql.ErrNoRows):
		b.Fatal("attempts_cursor is missing from the indexed benchmark store")
	case !want && err == nil:
		b.Fatal("attempts_cursor still exists on the un-indexed benchmark store")
	case err != nil && !errors.Is(err, sql.ErrNoRows):
		b.Fatal(err)
	}
}

// BenchmarkKeysetPagination is the shipped schema: attempts_cursor answers
// WHERE user_id=? [AND id<?] ORDER BY id DESC LIMIT ? with an index seek and
// no sort node (proven by queryplan_test.go attempts_keyset_cursor).
func BenchmarkKeysetPagination(b *testing.B) {
	store := seedBenchmarkStore(b)
	defer func() { _ = store.Close() }()
	requireCursorIndex(b, store.db, true)
	b.ReportAllocs()
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		walkAttemptHistory(b, store)
	}
}

// BenchmarkKeysetPaginationNoCursorIndex is the pre-wave-8 shape: the same
// seed with attempts_cursor dropped, so the keyset read degrades to the
// plan the wave-8 review named (user scan plus temp B-tree sort per page).
// DROP INDEX IF EXISTS is trivial and the benchmark database is per-benchmark
// (b.TempDir), so the un-indexed path is measured without touching the
// schema the rest of the repo compiles against.
func BenchmarkKeysetPaginationNoCursorIndex(b *testing.B) {
	store := seedBenchmarkStore(b)
	defer func() { _ = store.Close() }()
	if _, err := store.db.Exec("DROP INDEX IF EXISTS attempts_cursor"); err != nil {
		b.Fatalf("drop attempts_cursor: %v", err)
	}
	requireCursorIndex(b, store.db, false)
	b.ReportAllocs()
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		walkAttemptHistory(b, store)
	}
}

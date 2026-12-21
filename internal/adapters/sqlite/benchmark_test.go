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
// (httpapi attemptHistoryDefaultLimit), so N main attempts are N/50 pages.
//
// Two variants share one seeding routine and differ only in the index:
//
//   - BenchmarkKeysetPagination: schema as shipped since wave 8 (indexed).
//   - BenchmarkKeysetPaginationNoCursorIndex: same seed, then
//     DROP INDEX IF EXISTS attempts_cursor — the pre-wave-8 shape.
//
// Each variant runs as sub-benchmarks across benchScales (b.Run("n=N", ...)),
// so one seeding routine scales the same interleaved shape from 1k to 100k
// main attempts and the indexed-vs-dropped gap can be read as a curve, not a
// single point. Every sub-benchmark also reports ns/page (walk time divided
// by its N/50 pages): ns/op mixes "more pages" with "slower pages", ns/page
// isolates the per-page cost the index actually buys. b.ReportMetric does the
// division after b.Elapsed, which excludes seeding and teardown.
//
// The Go -bench pattern matches unanchored, so the gate line
// `-bench BenchmarkKeysetPagination` runs both variants and all sub-Ns in one
// command, and `-bench 'BenchmarkKeysetPagination/n=10000$'` still reaches the
// original 10k pair alone. Each sub-benchmark opens and seeds its own store
// (b.TempDir), so every measured cell walks independently seeded,
// identical-shaped data; seeding happens before ResetTimer and never lands in
// the numbers. Benchmarks run only under -bench, which keeps this file out of
// the default `go test` path.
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
//
// Measured 2026-12-21 (second session, same host, same caches; flags of the
// snapshot above at every scale), the N-scaling curve — same 1% side-account
// interleave at every N, so only the main history's size changes. One
// documented deviation: the dropped/100k cell runs -benchtime=5x -count=3
// (15 walks, ±0.3% run-to-run) because a single walk costs ~77 s and 100x
// would take ~2.2 h per count. ns/op includes the per-run store teardown
// amortized over the iterations (≤0.2 ms/walk — invisible at every scale).
//
//	shape / N          ns/op per walk       ns/page             pages  walk gap
//	indexed     n=1000  2.10–2.14 ms        104.7–106.3 µs         20   4.2x
//	indexed    n=10000  21.9–23.0 ms        109.1–115.1 µs        200   33.5x
//	indexed   n=100000  233.8–237.5 ms      116.9–118.7 µs      2000   ~327x
//	dropped     n=1000  8.91–8.99 ms        444.5–448.9 µs         20
//	dropped    n=10000  745.5–748.7 ms      3.727–3.743 ms        200
//	dropped   n=100000  76.83–77.22 s       38.41–38.61 ms      2000
//
// (B/op and allocs/op stay shape-identical within rounding at every N:
// ~1.31 MB / 30,939 allocs at 1k, ~13.13 MB / 312,099 at 10k, ~131.3 MB /
// ~3,123,7xx at 100k on both sides — the entire gap is SQLite-side, exactly
// as at the single-scale snapshot above.)
//
// The curve is the point. Indexed ns/page grows ~6% per 10x N (105 → 112 →
// 118 µs): a cursor seek barely notices the B-tree getting one level deeper.
// Dropped ns/page grows ~8.4x then ~10.3x per 10x N (446 µs → 3.73 → 38.5
// ms), converging on the ∝N sort term: without attempts_cursor every page
// re-sorts all of the user's rows, so per-page cost ∝ N and pages ∝ N — the
// walk is quadratic (×83.6 then ×103.2 per decade of N; ×8628 overall,
// ~N^1.97, vs ×111, ~N^1.02, indexed). The indexed walk stays within 12% of
// its 1k per-page cost at 100k; the dropped walk pays 86x its 1k per-page
// cost and 76.8 s for one user's history. Where the gap grows superlinearly
// is exactly where the index matters most: by 100k the un-indexed shape is
// not slower, it is unusable — the difference between a page and a timeout.

const (
	// benchUserMain/benchUserSide are the seeded accounts. Attempt ids
	// interleave both users (every benchSideStride-th id), so a pagination
	// cursor always has foreign ids on both sides and can never be trusted
	// on its own — the same scoping realism as queryplan_test.go.
	benchUserMain = int64(1)
	benchUserSide = int64(2)
	// benchSideStride = 101 spreads the side attempts evenly across the
	// seeded ids: the seed inserts benchSideShare-1 main rows between
	// consecutive side rows, so cursors always straddle foreign ids. At the
	// original 10000/100 scale this is the same every-101st-id interleave.
	benchSideStride = 101
	// benchSideShare = 100 keeps the side account at 1% of the main
	// account's history, so the interleaving density is invariant across
	// benchScales and only N changes between curve points.
	benchSideShare = 100
	// benchPageSize is the production page size (httpapi
	// attemptHistoryDefaultLimit); the reader is asked page.Limit+1 rows per
	// page so hasMore is decided by the over-fetch, exactly as in
	// application.History.
	benchPageSize = 50
)

// benchScales are the N points of the scaling curve. 10000 keeps the
// pre-refactor pair's numbers comparable; 100000 makes the quadratic-vs-flat
// growth legible (at 100k the un-indexed walk costs ~O(N²): N pages, each
// re-sorting O(N) rows). All scales are multiples of both benchPageSize and
// benchSideShare; the seed guard rejects anything else.
var benchScales = []int{1000, 10000, 100000}

// seedBenchmarkStore opens the store through the production boot path and
// fills it the way seedQueryPlanStore does, at pagination scale: one main
// account with mainAttempts attempts and one side account with a hundredth of
// that, ids interleaved so every cursor straddles foreign ids, created_at
// advancing with the id, and assessments on every fourth main attempt to keep
// the join realistic.
func seedBenchmarkStore(b *testing.B, mainAttempts int) *Store {
	b.Helper()
	if mainAttempts%benchSideShare != 0 || mainAttempts%benchPageSize != 0 {
		b.Fatalf("bench scale %d must divide both %d and %d", mainAttempts, benchSideShare, benchPageSize)
	}
	sideAttempts := mainAttempts / benchSideShare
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
	for i := 1; i <= mainAttempts+sideAttempts; i++ {
		user := benchUserMain
		if i%benchSideStride == 0 {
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
// mainAttempts/benchPageSize pages, every seeded main attempt seen once — so
// a seeding or paging bug fails the benchmark instead of quietly faking a
// timing.
func walkAttemptHistory(b *testing.B, store *Store, mainAttempts int) {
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
	if pages != mainAttempts/benchPageSize || seen != mainAttempts {
		b.Fatalf("walk read %d pages for %d attempts, want %d pages for %d", pages, seen, mainAttempts/benchPageSize, mainAttempts)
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

// runKeysetBenchmarks drives one variant across every scale in benchScales.
// Each scale seeds, guards and walks independently, so a curve point never
// borrows another point's store, and per-page cost (ns/page) is reported
// next to ns/op so the per-page growth is visible without mental division.
func runKeysetBenchmarks(b *testing.B, dropIndex bool) {
	for _, mainAttempts := range benchScales {
		b.Run(fmt.Sprintf("n=%d", mainAttempts), func(b *testing.B) {
			store := seedBenchmarkStore(b, mainAttempts)
			defer func() { _ = store.Close() }()
			if dropIndex {
				if _, err := store.db.Exec("DROP INDEX IF EXISTS attempts_cursor"); err != nil {
					b.Fatalf("drop attempts_cursor: %v", err)
				}
			}
			requireCursorIndex(b, store.db, !dropIndex)
			b.ReportAllocs()
			b.ResetTimer()
			for i := 0; i < b.N; i++ {
				walkAttemptHistory(b, store, mainAttempts)
			}
			pages := mainAttempts / benchPageSize
			b.ReportMetric(float64(pages), "pages/walk")
			b.ReportMetric(b.Elapsed().Seconds()*1e9/float64(b.N)/float64(pages), "ns/page")
		})
	}
}

// BenchmarkKeysetPagination is the shipped schema: attempts_cursor answers
// WHERE user_id=? [AND id<?] ORDER BY id DESC LIMIT ? with an index seek and
// no sort node (proven by queryplan_test.go attempts_keyset_cursor).
func BenchmarkKeysetPagination(b *testing.B) {
	runKeysetBenchmarks(b, false)
}

// BenchmarkKeysetPaginationNoCursorIndex is the pre-wave-8 shape: the same
// seed with attempts_cursor dropped, so the keyset read degrades to the
// plan the wave-8 review named (user scan plus temp B-tree sort per page).
// DROP INDEX IF EXISTS is trivial and the benchmark database is per-
// sub-benchmark (b.TempDir), so the un-indexed path is measured without
// touching the schema the rest of the repo compiles against.
func BenchmarkKeysetPaginationNoCursorIndex(b *testing.B) {
	runKeysetBenchmarks(b, true)
}

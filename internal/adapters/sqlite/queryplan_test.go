package sqlite

import (
	"context"
	"database/sql"
	"fmt"
	"path/filepath"
	"strings"
	"testing"
	"time"
	"understack/internal/learning/application"
	"understack/internal/learning/domain"
)

// This file pins the query plans of every non-trivial read and write in the
// SQLite adapter to an index. It seeds one store with ~2000 attempts spread
// over three accounts, runs EXPLAIN QUERY PLAN against the exact SQL the
// repositories issue, and fails when an access path degrades to a full scan.
// Two levels of assertion are used and each subtest says which it applies:
//
//   - invariant: the plan MUST (or MUST NOT) show the given path — a failure
//     here is a regression against the documented schema contract.
//   - informational: the plan is logged for the audit trail and asserted only
//     where the cost is bounded by construction (e.g. the expired-session
//     sweep over a table whose size is the login history of one user).

const (
	// planUserMain/planUserSide/planUserTiny are the seeded accounts. Attempt
	// ids interleave the three users, so a pagination cursor always has to be
	// filtered by user_id and can never be trusted on its own.
	planUserMain = int64(1) // 1800 attempts, 400 progress rows, 25 notes
	planUserSide = int64(2) // 150 attempts, 40 progress rows, 5 notes
	planUserTiny = int64(3) // 50 attempts, 10 progress rows
	// planAttemptTotal is the seeded attempt count (36+3+1 slots per 40-row
	// cycle => 1800/150/50), large enough to make a full-table scan a real
	// plan choice for the optimizer, small enough to keep the test fast.
	planAttemptTotal = 2000
)

// seedQueryPlanStore opens the store through the production boot path and
// fills it with interleaved data: attempts alternate between the three users
// inside every id cycle, so ids for one user are scattered across the whole
// id range, and created_at advances with the id.
func seedQueryPlanStore(t *testing.T) *Store {
	t.Helper()
	store, err := Open(filepath.Join(t.TempDir(), "queryplan.db"))
	if err != nil {
		t.Fatalf("open store: %v", err)
	}
	t.Cleanup(func() { _ = store.Close() })
	db := store.db
	tx, err := db.Begin()
	if err != nil {
		t.Fatal(err)
	}
	for _, u := range []struct {
		id    int64
		email string
	}{{planUserMain, "main@example.test"}, {planUserSide, "side@example.test"}, {planUserTiny, "tiny@example.test"}} {
		if _, err = tx.Exec("INSERT INTO users(id,name,email,password_hash) VALUES(?,?,?,'$2a$hash')", u.id, "Plan User "+strings.TrimPrefix(u.email, "@example.test"), u.email); err != nil {
			t.Fatal(err)
		}
	}
	// One live session and one expired one, both belonging to the main user.
	if _, err = tx.Exec("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES('plan-live',?,?)", planUserMain, time.Date(2099, 1, 1, 0, 0, 0, 0, time.UTC).Format(time.RFC3339)); err != nil {
		t.Fatal(err)
	}
	if _, err = tx.Exec("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES('plan-expired',?,?)", planUserMain, time.Date(2020, 1, 1, 0, 0, 0, 0, time.UTC).Format(time.RFC3339)); err != nil {
		t.Fatal(err)
	}
	attempt, err := tx.Prepare("INSERT INTO attempts(user_id,question_id,answer,choices,score,elapsed_seconds,created_at) VALUES(?,?,?,?,?,?,?)")
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = attempt.Close() }()
	assessment, err := tx.Prepare("INSERT INTO assessments(attempt_id,criteria) VALUES(?,?)")
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = assessment.Close() }()
	progress, err := tx.Prepare("INSERT INTO progress(user_id,question_id,attempts,best_score,last_score,due_at,interval_days,bookmarked) VALUES(?,?,1,80,80,'',1,0)")
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = progress.Close() }()
	note, err := tx.Prepare("INSERT INTO notes(user_id,question_id,body,updated_at) VALUES(?,?,?,'2026-01-01T00:00:00Z')")
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = note.Close() }()
	lesson, err := tx.Prepare("INSERT INTO lesson_progress(user_id,lesson_id,completed,updated_at) VALUES(?,?,1,'2026-01-01T00:00:00Z')")
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = lesson.Close() }()

	base := time.Date(2026, 1, 1, 12, 0, 0, 0, time.UTC)
	for i := 1; i <= planAttemptTotal; i++ {
		var user int64
		switch i % 40 {
		case 36:
			user = planUserTiny
		case 37, 38, 39:
			user = planUserSide
		default:
			user = planUserMain
		}
		question := fmt.Sprintf("question-%02d", i%40)
		created := base.Add(time.Duration(i) * time.Minute).Format(time.RFC3339)
		result, err := attempt.Exec(user, question, "answer", "[]", i%100, 30, created)
		if err != nil {
			t.Fatal(err)
		}
		id, err := result.LastInsertId()
		if err != nil {
			t.Fatal(err)
		}
		if user == planUserMain && i%4 == 0 {
			if _, err = assessment.Exec(id, "[true,false]"); err != nil {
				t.Fatal(err)
			}
		}
	}
	for i := 0; i < 400; i++ {
		if _, err = progress.Exec(planUserMain, fmt.Sprintf("question-%02d", i)); err != nil {
			t.Fatal(err)
		}
	}
	for i := 0; i < 40; i++ {
		if _, err = progress.Exec(planUserSide, fmt.Sprintf("question-%02d", i)); err != nil {
			t.Fatal(err)
		}
	}
	for i := 0; i < 10; i++ {
		if _, err = progress.Exec(planUserTiny, fmt.Sprintf("question-%02d", i)); err != nil {
			t.Fatal(err)
		}
	}
	for i := 0; i < 25; i++ {
		if _, err = note.Exec(planUserMain, fmt.Sprintf("question-%02d", i), fmt.Sprintf("note %d", i)); err != nil {
			t.Fatal(err)
		}
	}
	for i := 0; i < 5; i++ {
		if _, err = note.Exec(planUserSide, fmt.Sprintf("question-%02d", i), fmt.Sprintf("note %d", i)); err != nil {
			t.Fatal(err)
		}
	}
	for i := 0; i < 6; i++ {
		if _, err = lesson.Exec(planUserMain, fmt.Sprintf("lesson-%02d", i)); err != nil {
			t.Fatal(err)
		}
	}
	for i := 0; i < 2; i++ {
		if _, err = lesson.Exec(planUserSide, fmt.Sprintf("lesson-%02d", i)); err != nil {
			t.Fatal(err)
		}
	}
	if err = tx.Commit(); err != nil {
		t.Fatal(err)
	}
	return store
}

// queryPlan runs EXPLAIN QUERY PLAN and logs every row, so a failing or
// passing subtest always leaves the full plan in the test output.
func queryPlan(t *testing.T, db *sql.DB, query string, args ...any) []string {
	t.Helper()
	rows, err := db.Query("EXPLAIN QUERY PLAN "+query, args...)
	if err != nil {
		t.Fatalf("explain %s: %v", query, err)
	}
	defer func() { _ = rows.Close() }()
	var lines []string
	for rows.Next() {
		var id, parent, notused int
		var detail string
		if err = rows.Scan(&id, &parent, &notused, &detail); err != nil {
			t.Fatal(err)
		}
		lines = append(lines, detail)
	}
	if err = rows.Err(); err != nil {
		t.Fatal(err)
	}
	if len(lines) == 0 {
		t.Fatalf("EXPLAIN QUERY PLAN returned no rows for %s", query)
	}
	t.Logf("plan(%s):\n  %s", strings.Join(strings.Fields(query), " "), strings.Join(lines, "\n  "))
	return lines
}

// requirePlan is an invariant-level assertion: some plan row must contain want.
func requirePlan(t *testing.T, plan []string, want string) {
	t.Helper()
	for _, line := range plan {
		if strings.Contains(line, want) {
			return
		}
	}
	t.Fatalf("plan must use %q, got:\n  %s", want, strings.Join(plan, "\n  "))
}

// requireNoPlan is an invariant-level assertion: no plan row may contain bad.
func requireNoPlan(t *testing.T, plan []string, bad string) {
	t.Helper()
	for _, line := range plan {
		if strings.Contains(line, bad) {
			t.Fatalf("plan must not contain %q, got:\n  %s", bad, strings.Join(plan, "\n  "))
		}
	}
}

func TestQueryPlan(t *testing.T) {
	store := seedQueryPlanStore(t)
	db := store.db
	ctx := context.Background()

	t.Run("attempt_point_read", func(t *testing.T) {
		// learning.go Attempt + transaction.go Attempt: one attempt by (id, user).
		plan := queryPlan(t, db, "SELECT "+attemptColumns+attemptJoin+"WHERE a.id=? AND a.user_id=?", 1500, planUserMain)
		requirePlan(t, plan, "SEARCH a USING INTEGER PRIMARY KEY") // invariant: rowid lookup
		requirePlan(t, plan, "SEARCH s USING INTEGER PRIMARY KEY") // invariant: assessments PK join
		requireNoPlan(t, plan, "SCAN attempts")                    // invariant
		requireNoPlan(t, plan, "TEMP B-TREE")                      // invariant
	})

	t.Run("attempts_keyset_no_cursor", func(t *testing.T) {
		// learning.go Attempts, bootstrap window: WHERE a.user_id=? ORDER BY a.id DESC LIMIT ?.
		plan := queryPlan(t, db, "SELECT "+attemptColumns+attemptJoin+"WHERE a.user_id=? ORDER BY a.id DESC LIMIT ?", planUserMain, 51)
		requirePlan(t, plan, "SEARCH a USING INDEX attempts_cursor") // invariant: (user_id, id)
		requireNoPlan(t, plan, "SCAN attempts")                      // invariant
		requireNoPlan(t, plan, "TEMP B-TREE")                        // invariant: index satisfies the ordering
	})

	t.Run("attempts_keyset_cursor", func(t *testing.T) {
		// learning.go Attempts with a cursor: WHERE a.user_id=? AND a.id<? ORDER BY a.id DESC LIMIT ?.
		// The one the wave-4 review named; (user_id, id) is required.
		plan := queryPlan(t, db, "SELECT "+attemptColumns+attemptJoin+"WHERE a.user_id=? AND a.id<? ORDER BY a.id DESC LIMIT ?", planUserMain, 1500, 51)
		requirePlan(t, plan, "SEARCH a USING INDEX attempts_cursor") // invariant
		requireNoPlan(t, plan, "SCAN attempts")                      // invariant
		requireNoPlan(t, plan, "TEMP B-TREE")                        // invariant
	})

	t.Run("attempts_activity_since", func(t *testing.T) {
		// learning.go ActivitySince feeds the streak/heatmap grouping done in
		// domain.Summarize: WHERE user_id=? AND created_at>=?.
		plan := queryPlan(t, db, "SELECT created_at FROM attempts WHERE user_id=? AND created_at>=?", planUserMain, time.Date(2025, 6, 1, 0, 0, 0, 0, time.UTC).Format(time.RFC3339))
		requirePlan(t, plan, "SEARCH attempts USING COVERING INDEX attempts_user") // invariant: (user_id, created_at) serves the window
		requireNoPlan(t, plan, "SCAN attempts")                                    // invariant
	})

	t.Run("attempts_has_attempt_import_dedupe", func(t *testing.T) {
		// transaction.go HasAttempt: natural-key probe on import restore.
		plan := queryPlan(t, db, "SELECT EXISTS(SELECT 1 FROM attempts WHERE user_id=? AND question_id=? AND score=? AND created_at=? AND answer=? AND choices=? AND elapsed_seconds=?)",
			planUserMain, "question-07", 42, "2026-01-01T12:07:00Z", "answer", "[]", 30)
		requirePlan(t, plan, "SEARCH attempts USING INDEX") // invariant: some index must narrow user_id
		requireNoPlan(t, plan, "SCAN attempts")             // invariant
	})

	t.Run("attempts_save_assessment_update", func(t *testing.T) {
		// transaction.go SaveAssessment: UPDATE attempts ... WHERE id=? AND user_id=? AND score=-1.
		plan := queryPlan(t, db, "UPDATE attempts SET score=? WHERE id=? AND user_id=? AND score=-1", 85, 1500, planUserMain)
		requirePlan(t, plan, "SEARCH attempts USING INTEGER PRIMARY KEY") // invariant
		requireNoPlan(t, plan, "SCAN attempts")                           // invariant
	})

	t.Run("progress_full_by_user", func(t *testing.T) {
		// learning.go Progress: every progress row of one learner.
		plan := queryPlan(t, db, "SELECT "+progressColumns+" FROM progress WHERE user_id=?", planUserMain)
		requirePlan(t, plan, "SEARCH progress USING INDEX sqlite_autoindex_progress_1") // invariant: PK prefix
		requireNoPlan(t, plan, "SCAN progress")                                         // invariant
	})

	t.Run("progress_point_by_user_and_question", func(t *testing.T) {
		// transaction.go Progress/ExistingProgress.
		plan := queryPlan(t, db, "SELECT "+progressColumns+" FROM progress WHERE user_id=? AND question_id=?", planUserMain, "question-07")
		requirePlan(t, plan, "SEARCH progress USING INDEX sqlite_autoindex_progress_1") // invariant
		requireNoPlan(t, plan, "SCAN progress")                                         // invariant
	})

	t.Run("notes_by_user_ordered", func(t *testing.T) {
		// learning.go Notes: WHERE user_id=? ORDER BY question_id — PK order must serve the sort.
		plan := queryPlan(t, db, "SELECT question_id,body,updated_at FROM notes WHERE user_id=? ORDER BY question_id", planUserMain)
		requirePlan(t, plan, "SEARCH notes USING INDEX sqlite_autoindex_notes_1") // invariant
		requireNoPlan(t, plan, "SCAN notes")                                      // invariant
		requireNoPlan(t, plan, "TEMP B-TREE")                                     // invariant: no sort node
	})

	t.Run("note_point_by_user_and_question", func(t *testing.T) {
		// transaction.go ExistingNote + ClearNote.
		plan := queryPlan(t, db, "SELECT question_id,body,updated_at FROM notes WHERE user_id=? AND question_id=?", planUserMain, "question-07")
		requirePlan(t, plan, "SEARCH notes USING INDEX sqlite_autoindex_notes_1") // invariant
		requireNoPlan(t, plan, "SCAN notes")                                      // invariant
		plan = queryPlan(t, db, "DELETE FROM notes WHERE user_id=? AND question_id=?", planUserMain, "question-07")
		requirePlan(t, plan, "SEARCH notes USING INDEX sqlite_autoindex_notes_1") // invariant
		requireNoPlan(t, plan, "SCAN notes")                                      // invariant
	})

	t.Run("lesson_progress_by_user", func(t *testing.T) {
		// learning.go Lessons + transaction.go ExistingLesson.
		plan := queryPlan(t, db, "SELECT lesson_id,completed,updated_at FROM lesson_progress WHERE user_id=?", planUserMain)
		requirePlan(t, plan, "SEARCH lesson_progress USING INDEX sqlite_autoindex_lesson_progress_1") // invariant
		requireNoPlan(t, plan, "SCAN lesson_progress")                                                // invariant
		plan = queryPlan(t, db, "SELECT EXISTS(SELECT 1 FROM lesson_progress WHERE user_id=? AND lesson_id=?)", planUserMain, "lesson-03")
		requirePlan(t, plan, "SEARCH lesson_progress USING COVERING INDEX sqlite_autoindex_lesson_progress_1") // invariant
	})

	t.Run("users_by_email", func(t *testing.T) {
		// identity.go ByEmail: the sign-in lookup.
		plan := queryPlan(t, db, "SELECT id,name,email,password_hash,goal,timezone,review_pace FROM users WHERE email=?", "main@example.test")
		requirePlan(t, plan, "SEARCH users USING INDEX sqlite_autoindex_users_1") // invariant: UNIQUE(email)
		requireNoPlan(t, plan, "SCAN users")                                      // invariant
	})

	t.Run("users_save_by_id", func(t *testing.T) {
		// identity.go Save: UPDATE users ... WHERE id=?.
		plan := queryPlan(t, db, "UPDATE users SET name=?,goal=?,timezone=?,review_pace=? WHERE id=?", "Plan User", 5, "UTC", 100, planUserMain)
		requirePlan(t, plan, "SEARCH users USING INTEGER PRIMARY KEY") // invariant
		requireNoPlan(t, plan, "SCAN users")                           // invariant
	})

	t.Run("sessions_resolve_join", func(t *testing.T) {
		// identity.go Resolve: session by token, joined to its account.
		plan := queryPlan(t, db, "SELECT u.id,u.name,u.email,u.password_hash,u.goal,u.timezone,u.review_pace FROM users u JOIN sessions s ON s.user_id=u.id WHERE s.token_hash=? AND s.expires_at>?", "plan-live", time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC).Format(time.RFC3339))
		requirePlan(t, plan, "SEARCH s USING INDEX sqlite_autoindex_sessions_1") // invariant: token_hash PK
		requirePlan(t, plan, "SEARCH u USING INTEGER PRIMARY KEY")               // invariant: join on rowid
		requireNoPlan(t, plan, "SCAN users")                                     // invariant
		requireNoPlan(t, plan, "SCAN sessions")                                  // invariant
	})

	t.Run("sessions_delete_by_token", func(t *testing.T) {
		// identity.go Delete: sign-out by token.
		plan := queryPlan(t, db, "DELETE FROM sessions WHERE token_hash=?", "plan-expired")
		requirePlan(t, plan, "SEARCH sessions USING INDEX sqlite_autoindex_sessions_1") // invariant
		requireNoPlan(t, plan, "SCAN sessions")                                         // invariant
	})

	t.Run("sessions_delete_expired", func(t *testing.T) {
		// identity.go DeleteExpired: maintenance sweep, informational only.
		// No index is required: sessions is bounded by the login history of one
		// user on one machine, and the sweep runs on that same path. Revisit
		// only if sessions ever outgrows that bound.
		_ = queryPlan(t, db, "DELETE FROM sessions WHERE expires_at<?", time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC).Format(time.RFC3339))
	})

	t.Run("attempts_keyset_walk_characterization", func(t *testing.T) {
		// Characterization of the paginated history read itself: walking
		// /api/attempts cursor by cursor must return every attempt of the
		// learner exactly once, newest first, and nothing from other users.
		repo := store.Learning()
		seen := map[int64]bool{}
		collected := []int64{}
		before := int64(0)
		for {
			rows, err := repo.Attempts(ctx, domain.LearnerID(planUserMain), application.AttemptPage{Before: domain.AttemptID(before), Limit: 51})
			if err != nil {
				t.Fatal(err)
			}
			if len(rows) == 0 {
				break
			}
			for _, a := range rows {
				if a.LearnerID != domain.LearnerID(planUserMain) {
					t.Fatalf("walk leaked another account's attempt: %+v", a)
				}
				if before != 0 && a.ID >= domain.AttemptID(before) {
					t.Fatalf("page not strictly older than the cursor: %d after %d", a.ID, before)
				}
				if seen[int64(a.ID)] {
					t.Fatalf("attempt %d returned twice", a.ID)
				}
				seen[int64(a.ID)] = true
				collected = append(collected, int64(a.ID))
			}
			before = int64(rows[len(rows)-1].ID)
			if len(rows) < 51 {
				break
			}
		}
		if len(collected) != 1800 {
			t.Fatalf("walk must see exactly 1800 attempts for the main user, saw %d", len(collected))
		}
		for i, id := range collected {
			if i > 0 && id >= collected[i-1] {
				t.Fatalf("walk is not newest-first at %d: %d after %d", i, id, collected[i-1])
			}
		}
		if collected[len(collected)-1] != 1 {
			t.Fatalf("walk must reach the oldest attempt 1, ended at %d", collected[len(collected)-1])
		}
		// A page below a foreign cursor must serve only the learner's own rows.
		foreign, err := repo.Attempts(ctx, domain.LearnerID(planUserSide), application.AttemptPage{Limit: 1})
		if err != nil || len(foreign) != 1 {
			t.Fatalf("side user page: %d rows %v", len(foreign), err)
		}
		owner, err := repo.Attempts(ctx, domain.LearnerID(planUserMain), application.AttemptPage{Before: foreign[0].ID, Limit: 51})
		if err != nil {
			t.Fatal(err)
		}
		for _, a := range owner {
			if a.LearnerID != domain.LearnerID(planUserMain) {
				t.Fatalf("foreign cursor leaked rows into the main user's page: %+v", a)
			}
		}
	})
}

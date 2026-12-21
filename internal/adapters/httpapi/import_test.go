package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"
	"time"

	"understack/internal/adapters/catalog"
	learningapp "understack/internal/learning/application"
	learningdomain "understack/internal/learning/domain"
)

// importCounts mirrors the POST /api/import response body.
type importCounts struct {
	Attempts          int `json:"attempts"`
	ProgressInserted  int `json:"progressInserted"`
	ProgressMerged    int `json:"progressMerged"`
	Notes             int `json:"notes"`
	LessonProgress    int `json:"lessonProgress"`
	SkippedAttempts   int `json:"skippedAttempts"`
	SkippedDuplicates int `json:"skippedDuplicates"`
	SkippedInvalid    int `json:"skippedInvalid"`
	SkippedUnknown    int `json:"skippedUnknown"`
}

func postRaw(t *testing.T, a *fixture, path, body string, cookie *http.Cookie) *httptest.ResponseRecorder {
	t.Helper()
	r := httptest.NewRequest("POST", path, bytes.NewReader([]byte(body)))
	if cookie != nil {
		r.AddCookie(cookie)
	}
	r.Header.Set("Content-Type", "application/json")
	w := httptest.NewRecorder()
	a.Handler().ServeHTTP(w, r)
	return w
}

func decodeImport(t *testing.T, w *httptest.ResponseRecorder) importCounts {
	t.Helper()
	var result struct {
		Imported importCounts `json:"imported"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &result); err != nil {
		t.Fatalf("decode import response %d %s: %v", w.Code, w.Body.String(), err)
	}
	return result.Imported
}

// seedExportedData writes the owner's history directly through the sqlite
// store: two attempts (one plain multiple choice, one self-assessed with
// rubric criteria), one progress row, one note and one lesson completion.
func seedExportedData(t *testing.T, a *fixture, learner learningdomain.LearnerID, lessonID string) {
	t.Helper()
	first := time.Date(2025, 3, 1, 10, 0, 0, 0, time.UTC)
	second := time.Date(2025, 3, 2, 11, 30, 0, 0, time.UTC)
	err := a.store.Learning().WithinTransaction(context.Background(), func(tx learningapp.Transaction) error {
		if _, err := tx.AddAttempt(context.Background(), learningdomain.Attempt{LearnerID: learner, QuestionID: "rust-borrow", Choices: []int{1}, Score: 100, CreatedAt: first}); err != nil {
			return err
		}
		if _, err := tx.AddAttempt(context.Background(), learningdomain.Attempt{LearnerID: learner, QuestionID: "rust-lifetime", Answer: "Return an owned String.", Score: 80, CreatedAt: second, ElapsedSeconds: 120, Criteria: []bool{true, true, false}}); err != nil {
			return err
		}
		p := learningdomain.NewProgress(learner, "rust-borrow")
		p.RecordAttempt()
		p.RecordScore(100, first, learningdomain.PaceStandard)
		if err := tx.SaveProgress(context.Background(), p); err != nil {
			return err
		}
		if err := tx.SaveNote(context.Background(), learningdomain.Note{LearnerID: learner, QuestionID: "rust-borrow", Body: "Borrow, don't move.", UpdatedAt: first}); err != nil {
			return err
		}
		return tx.SaveLesson(context.Background(), learningdomain.LessonProgress{LearnerID: learner, LessonID: lessonID, Completed: true, UpdatedAt: second})
	})
	if err != nil {
		t.Fatal(err)
	}
}

type bootstrapState struct {
	Attempts       []AttemptDTO           `json:"attempts"`
	Progress       map[string]ProgressDTO `json:"progress"`
	Notes          map[string]NoteDTO     `json:"notes"`
	LessonProgress map[string]struct {
		Completed bool   `json:"completed"`
		UpdatedAt string `json:"updatedAt"`
	} `json:"lessonProgress"`
}

func bootstrapStateFor(t *testing.T, a *fixture, cookie *http.Cookie) bootstrapState {
	t.Helper()
	w := request(t, a, "GET", "/api/bootstrap", nil, cookie)
	if w.Code != 200 {
		t.Fatalf("bootstrap: %d %s", w.Code, w.Body.String())
	}
	var state bootstrapState
	if err := json.Unmarshal(w.Body.Bytes(), &state); err != nil {
		t.Fatal(err)
	}
	return state
}

// TestImportRestoresExportedData pins the restore contract end to end: an
// export from account A lands on the importing account C — attempts keep
// their created_at, progress and notes survive — and re-importing the same
// payload changes nothing (attempts dedupe, best score stays the maximum,
// a note the importer wrote afterwards is not downgraded).
func TestImportRestoresExportedData(t *testing.T) {
	a := testApp(t)
	owner := account(t, a, "owner@example.test")
	var ownerID int64
	if err := a.DB.QueryRow("SELECT id FROM users WHERE email=?", "owner@example.test").Scan(&ownerID); err != nil {
		t.Fatal(err)
	}
	bank, err := catalog.New()
	if err != nil {
		t.Fatal(err)
	}
	if len(bank.Courses()) == 0 || len(bank.Courses()[0].Lessons) == 0 {
		t.Fatal("fixture lost its courses; lesson id unresolvable")
	}
	lessonID := bank.Courses()[0].Lessons[0].ID
	seedExportedData(t, a, learningdomain.LearnerID(ownerID), lessonID)

	w := request(t, a, "GET", "/api/export", nil, owner)
	if w.Code != 200 {
		t.Fatalf("export: %d %s", w.Code, w.Body.String())
	}
	var export struct {
		Attempts []AttemptDTO `json:"attempts"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &export); err != nil {
		t.Fatal(err)
	}
	exported := w.Body.String()

	importer := account(t, a, "importer@example.test")
	w = postRaw(t, a, "/api/import", exported, importer)
	if w.Code != 200 {
		t.Fatalf("import: %d %s", w.Code, w.Body.String())
	}
	counts := decodeImport(t, w)
	if counts != (importCounts{Attempts: 2, ProgressInserted: 1, Notes: 1, LessonProgress: 1}) {
		t.Fatalf("first import counts: %+v", counts)
	}

	state := bootstrapStateFor(t, a, importer)
	if len(state.Attempts) != 2 {
		t.Fatalf("importer holds %d attempts; want 2", len(state.Attempts))
	}
	importedCreated := []string{}
	for _, attempt := range state.Attempts {
		importedCreated = append(importedCreated, attempt.CreatedAt)
	}
	slices.Sort(importedCreated)
	exportedCreated := []string{}
	for _, attempt := range export.Attempts {
		exportedCreated = append(exportedCreated, attempt.CreatedAt)
	}
	slices.Sort(exportedCreated)
	if !slices.Equal(importedCreated, exportedCreated) {
		t.Fatalf("attempt timestamps drifted: got %v; want %v", importedCreated, exportedCreated)
	}
	progress, ok := state.Progress["rust-borrow"]
	if !ok || progress.BestScore != 100 || progress.DueAt == "" || progress.Interval != 1 {
		t.Fatalf("progress row not restored with its schedule: %+v", state.Progress)
	}
	note, ok := state.Notes["rust-borrow"]
	if !ok || note.Body != "Borrow, don't move." {
		t.Fatalf("note not restored: %+v", state.Notes)
	}
	completion, ok := state.LessonProgress[lessonID]
	if !ok || !completion.Completed {
		t.Fatalf("lesson progress not restored: %+v", state.LessonProgress)
	}

	// The importer answers the same question and rewrites their note, so the
	// re-import must not undo anything they did after the export.
	w = request(t, a, "POST", "/api/questions/rust-borrow/attempt", map[string]any{"choices": []int{0}}, importer)
	if w.Code != 200 {
		t.Fatal(w.Body.String())
	}
	w = request(t, a, "PUT", "/api/questions/rust-borrow/note", map[string]string{"body": "my own words"}, importer)
	if w.Code != 200 {
		t.Fatal(w.Body.String())
	}

	w = postRaw(t, a, "/api/import", exported, importer)
	if w.Code != 200 {
		t.Fatalf("re-import: %d %s", w.Code, w.Body.String())
	}
	counts = decodeImport(t, w)
	if counts != (importCounts{ProgressMerged: 1, SkippedAttempts: 2, SkippedDuplicates: 2}) {
		t.Fatalf("re-import counts: %+v", counts)
	}
	state = bootstrapStateFor(t, a, importer)
	if len(state.Attempts) != 3 {
		t.Fatalf("re-import duplicated or dropped attempts: %d", len(state.Attempts))
	}
	if note := state.Notes["rust-borrow"]; note.Body != "my own words" {
		t.Fatalf("note was downgraded by re-import: %+v", state.Notes)
	}
	if progress := state.Progress["rust-borrow"]; progress.BestScore != 100 {
		t.Fatalf("best score corrupted by re-import: %+v", progress)
	}

	// Changing only one attempt's answer creates a different natural key, so
	// that one attempt is inserted while the other deduplicates.
	mutated := strings.Replace(exported, `"choices":[1]`, `"choices":[0]`, 1)
	if mutated == exported {
		t.Fatal("mutation did not change the payload; fixture choices lost")
	}
	w = postRaw(t, a, "/api/import", mutated, importer)
	if w.Code != 200 {
		t.Fatalf("mutated import: %d %s", w.Code, w.Body.String())
	}
	counts = decodeImport(t, w)
	if counts != (importCounts{Attempts: 1, ProgressMerged: 1, SkippedAttempts: 1, SkippedDuplicates: 1}) {
		t.Fatalf("mutated import counts: %+v", counts)
	}
	state = bootstrapStateFor(t, a, importer)
	if len(state.Attempts) != 4 {
		t.Fatalf("mutated import produced %d attempts; want 4", len(state.Attempts))
	}
}

// TestImportSkipsUnknownAndToleratesShape pins the payload tolerances: ids
// the catalog does not contain are skipped and reported, never rejected, an
// attempt without a timestamp is dropped, and a missing or empty payload
// merges nothing without an error.
func TestImportSkipsUnknownAndToleratesShape(t *testing.T) {
	a := testApp(t)
	cookie := account(t, a, "tolerant@example.test")
	payload := `{"exportedAt":"2025-03-01T10:00:00Z","user":{"id":99,"name":"Someone Else"},
		"attempts":[{"questionId":"ghost-question","answer":"x","choices":[1],"score":90,"createdAt":"2025-03-01T10:00:00Z"},
			{"questionId":"rust-borrow","answer":"timestampless","choices":[1],"score":90}],
		"progress":{"ghost-question":{"questionId":"ghost-question","attempts":3,"bestScore":90}},
		"notes":{"ghost-question":{"body":"hi","updatedAt":"2025-03-01T10:00:00Z"}},
		"lessonProgress":{"ghost-lesson":{"completed":true,"updatedAt":"2025-03-01T10:00:00Z"}}}`
	w := postRaw(t, a, "/api/import", payload, cookie)
	if w.Code != 200 {
		t.Fatalf("unknown-id import: %d %s", w.Code, w.Body.String())
	}
	if counts := decodeImport(t, w); counts != (importCounts{SkippedUnknown: 4, SkippedAttempts: 1, SkippedInvalid: 1}) {
		t.Fatalf("unknown-id import counts: %+v", counts)
	}
	state := bootstrapStateFor(t, a, cookie)
	if len(state.Attempts) != 0 || len(state.Progress) != 0 || len(state.Notes) != 0 || len(state.LessonProgress) != 0 {
		t.Fatalf("unknown ids leaked into the workspace: %+v", state)
	}

	w = postRaw(t, a, "/api/import", `{}`, cookie)
	if w.Code != 200 {
		t.Fatalf("empty payload: %d %s", w.Code, w.Body.String())
	}
	if counts := decodeImport(t, w); counts != (importCounts{}) {
		t.Fatalf("empty payload counts: %+v", counts)
	}
}

// TestImportRollsBackPartiallyRestoredPayload pins the single-transaction
// claim of Practice.Restore. The schema offers no payload-driven failure to
// trip (every NOT NULL column is satisfied by Go zero values, every primary
// key is merged with ON CONFLICT, and the only foreign key points at the
// importing user), so the fault is injected through the real store instead: a
// test-only trigger raises ABORT on any note whose body carries the marker.
// Notes are the LAST section Restore merges, so by the time the trigger fires
// the attempt, progress and lesson inserts have already succeeded inside the
// same transaction — and must all be gone afterwards. (A cancelled context
// would also abort mid-flow, but landing it "after the first insert" is a
// sleep race; the trigger makes the failure land at an exact statement.)
func TestImportRollsBackPartiallyRestoredPayload(t *testing.T) {
	a := testApp(t)
	cookie := account(t, a, "rollback@example.test")
	var learner int64
	if err := a.DB.QueryRow("SELECT id FROM users WHERE email=?", "rollback@example.test").Scan(&learner); err != nil {
		t.Fatal(err)
	}
	bank, err := catalog.New()
	if err != nil {
		t.Fatal(err)
	}
	if len(bank.Courses()) == 0 || len(bank.Courses()[0].Lessons) == 0 {
		t.Fatal("fixture lost its courses; lesson id unresolvable")
	}
	lessonID := bank.Courses()[0].Lessons[0].ID
	trigger := `CREATE TRIGGER import_rollback_probe BEFORE INSERT ON notes
		WHEN NEW.body='rollback-probe' BEGIN SELECT RAISE(ABORT, 'injected by test'); END`
	if _, err := a.DB.Exec(trigger); err != nil {
		t.Fatal(err)
	}
	// testApp builds a fresh temp-dir DB per test, but make the guarantee
	// explicit so a future shared-DB fixture cannot leak the probe.
	t.Cleanup(func() {
		_, _ = a.DB.Exec("DROP TRIGGER IF EXISTS import_rollback_probe")
	})
	payload := `{"exportedAt":"2025-03-01T10:00:00Z",
		"attempts":[{"questionId":"rust-borrow","answer":"restored","choices":[1],"score":90,"createdAt":"2025-03-01T10:00:00Z"}],
		"progress":{"rust-borrow":{"questionId":"rust-borrow","attempts":1,"bestScore":90}},
		"lessonProgress":{"` + lessonID + `":{"completed":true,"updatedAt":"2025-03-01T10:00:00Z"}},
		"notes":{"rust-borrow":{"body":"rollback-probe","updatedAt":"2025-03-01T10:00:00Z"}}}`
	w := postRaw(t, a, "/api/import", payload, cookie)
	if w.Code != 500 {
		t.Fatalf("mid-restore failure: %d %s", w.Code, w.Body.String())
	}
	if !strings.Contains(w.Body.String(), "Something went wrong") {
		t.Fatalf("store failure was not mapped to the generic internal fault: %s", w.Body.String())
	}
	// The trigger only fires on the notes INSERT, so reaching it proves the
	// attempt, progress and lesson inserts already executed inside this
	// transaction. If any of them survived, the merge is not atomic.
	for _, table := range []string{"attempts", "progress", "lesson_progress", "notes"} {
		var landed int
		if err := a.DB.QueryRow("SELECT COUNT(*) FROM "+table+" WHERE user_id=?", learner).Scan(&landed); err != nil {
			t.Fatal(err)
		}
		if landed != 0 {
			t.Fatalf("%s kept %d row(s) from a failed restore: the merge is not one transaction", table, landed)
		}
	}

	// Positive control: the same payload without the fault merges cleanly, so
	// the zero counts above came from the failure's rollback and not from a
	// vacuous row count or an uninsertable payload.
	if _, err := a.DB.Exec("DROP TRIGGER import_rollback_probe"); err != nil {
		t.Fatal(err)
	}
	w = postRaw(t, a, "/api/import", payload, cookie)
	if w.Code != 200 {
		t.Fatalf("control import without the fault: %d %s", w.Code, w.Body.String())
	}
	if counts := decodeImport(t, w); counts != (importCounts{Attempts: 1, ProgressInserted: 1, Notes: 1, LessonProgress: 1}) {
		t.Fatalf("control import counts: %+v", counts)
	}
	var notes int
	if err := a.DB.QueryRow("SELECT COUNT(*) FROM notes WHERE user_id=?", learner).Scan(&notes); err != nil {
		t.Fatal(err)
	}
	if notes != 1 {
		t.Fatalf("control import left %d note(s); the row-count query does not see inserts", notes)
	}
}

// TestImportRejectsBadRequests pins the guard rails: 401 anonymous, 400 for
// malformed JSON, and 413 when the body exceeds this route's raised cap.
func TestImportRejectsBadRequests(t *testing.T) {
	a := testApp(t)
	cookie := account(t, a, "guarded@example.test")
	w := postRaw(t, a, "/api/import", `{"attempts":[]}`, nil)
	if w.Code != 401 {
		t.Fatalf("anonymous import: %d %s", w.Code, w.Body.String())
	}
	w = postRaw(t, a, "/api/import", `{not json`, cookie)
	if w.Code != 400 {
		t.Fatalf("malformed import: %d %s", w.Code, w.Body.String())
	}
	oversized := `{"attempts":[{"questionId":"rust-borrow","answer":"` + strings.Repeat("a", 17<<20) + `"}]}`
	w = postRaw(t, a, "/api/import", oversized, cookie)
	if w.Code != 413 {
		t.Fatalf("oversized import: %d %s", w.Code, w.Body.String())
	}
}

// The id↔chronology invariant: after a restore, fresh auto-increment ids
// must still order attempts by time, because the bootstrap window, keyset
// pagination and "continue where you left off" all read id order as recency.
// Exports serialize newest-first, so a verbatim re-insert would invert
// history — this test pins the restore's chronological reorder.
func TestImportRestoresAttemptsInChronologicalOrder(t *testing.T) {
	a := testApp(t)
	owner := account(t, a, "chron-owner@example.test")
	var ownerID int64
	if err := a.DB.QueryRow("SELECT id FROM users WHERE email=?", "chron-owner@example.test").Scan(&ownerID); err != nil {
		t.Fatal(err)
	}
	seedExportedData(t, a, learningdomain.LearnerID(ownerID), "placeholders-lesson")
	bank, err := catalog.New()
	if err != nil {
		t.Fatal(err)
	}
	lessonID := bank.Courses()[0].Lessons[0].ID
	_ = lessonID

	w := request(t, a, "GET", "/api/export", nil, owner)
	if w.Code != 200 {
		t.Fatalf("export: %d %s", w.Code, w.Body.String())
	}
	exported := w.Body.String()

	importer := account(t, a, "chron-importer@example.test")
	w = postRaw(t, a, "/api/import", exported, importer)
	if w.Code != 200 {
		t.Fatalf("import: %d %s", w.Code, w.Body.String())
	}

	w = request(t, a, "GET", "/api/bootstrap", nil, importer)
	if w.Code != 200 {
		t.Fatalf("bootstrap: %d %s", w.Code, w.Body.String())
	}
	var boot bootstrapState
	if err := json.Unmarshal(w.Body.Bytes(), &boot); err != nil {
		t.Fatal(err)
	}
	if len(boot.Attempts) < 2 {
		t.Fatalf("bootstrap attempts: got %d, want ≥2", len(boot.Attempts))
	}
	// The bootstrap window is newest-first (ORDER BY id DESC): index 0 must
	// be the most recent attempt after a restore. ISO timestamps compare
	// lexicographically.
	first := boot.Attempts[0].CreatedAt
	last := boot.Attempts[len(boot.Attempts)-1].CreatedAt
	if first <= last {
		t.Fatalf("restored bootstrap order is not recency-first: index 0 (%s) is not the newest attempt (%s)", first, last)
	}
}

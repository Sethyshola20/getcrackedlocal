package httpapi

import (
	"database/sql"
	"encoding/json"
	"fmt"
	"net/http"
	"testing"
	"time"
)

// AttemptHistoryPage mirrors the wire contract of GET /api/attempts.
type AttemptHistoryPage struct {
	Attempts   []Attempt `json:"attempts"`
	HasMore    bool      `json:"hasMore"`
	NextCursor *string   `json:"nextCursor"`
}

// Attempts are seeded straight through the store because the API path would
// need one grading round-trip per row; the endpoint under test only reads.
func seedAttempts(t *testing.T, db *sql.DB, userID int64, question string, count int) {
	t.Helper()
	base := time.Now().UTC().Add(-time.Duration(3*count+5) * time.Minute)
	for i := 1; i <= count; i++ {
		created := base.Add(time.Duration(i) * time.Minute).Format(time.RFC3339)
		_, err := db.Exec("INSERT INTO attempts (user_id, question_id, answer, choices, score, elapsed_seconds, created_at) VALUES (?, ?, '', '[]', 80, 30, ?)", userID, question, created)
		if err != nil {
			t.Fatal(err)
		}
	}
}

func loadHistory(t *testing.T, a *fixture, cookie *http.Cookie, query string) AttemptHistoryPage {
	t.Helper()
	w := request(t, a, "GET", "/api/attempts"+query, nil, cookie)
	if w.Code != 200 {
		t.Fatalf("GET /api/attempts%s: %d %s", query, w.Code, w.Body.String())
	}
	var page AttemptHistoryPage
	if err := json.Unmarshal(w.Body.Bytes(), &page); err != nil {
		t.Fatal(err)
	}
	return page
}

func TestAttemptHistoryPagination(t *testing.T) {
	a := testApp(t)
	cookie := account(t, a, "history@example.test")
	var userID int64
	if err := a.DB.QueryRow("SELECT id FROM users WHERE email=?", "history@example.test").Scan(&userID); err != nil {
		t.Fatal(err)
	}
	seedAttempts(t, a.DB.DB, userID, "rust-borrow", 60)

	w := request(t, a, "GET", "/api/attempts", nil, nil)
	if w.Code != 401 {
		t.Fatal("unauthenticated attempt history allowed")
	}

	first := loadHistory(t, a, cookie, "")
	if len(first.Attempts) != 50 || !first.HasMore {
		t.Fatalf("page 1 should hold 50 of 60 attempts with more to come: %d hasMore=%v", len(first.Attempts), first.HasMore)
	}
	for i, attempt := range first.Attempts {
		if attempt.ID != int64(60-i) {
			t.Fatalf("page 1 is not newest-first at %d: %d", i, attempt.ID)
		}
	}
	if first.Attempts[0].QuestionID != "rust-borrow" || first.Attempts[0].Score != 80 {
		t.Fatalf("attempt DTO shape changed: %+v", first.Attempts[0])
	}
	cursor := first.NextCursor
	if cursor == nil || *cursor != "11" {
		t.Fatalf("page 1 cursor should point at attempt 11, got %v", cursor)
	}

	second := loadHistory(t, a, cookie, "?before="+*cursor+"&limit=50")
	if len(second.Attempts) != 10 || second.HasMore || second.NextCursor != nil {
		t.Fatalf("page 2 should return the remaining 10 and stop: %d hasMore=%v", len(second.Attempts), second.HasMore)
	}
	for i, attempt := range second.Attempts {
		if attempt.ID != int64(10-i) {
			t.Fatalf("page 2 is not the older tail at %d: %d", i, attempt.ID)
		}
	}
	if second.Attempts[len(second.Attempts)-1].ID != 1 {
		t.Fatal("page 2 does not reach the oldest attempt")
	}

	custom := loadHistory(t, a, cookie, "?limit=10")
	if len(custom.Attempts) != 10 || !custom.HasMore || *custom.NextCursor != "51" {
		t.Fatalf("explicit limit ignored: %d cursor=%v", len(custom.Attempts), custom.NextCursor)
	}

	w = request(t, a, "GET", "/api/attempts?limit=0", nil, cookie)
	if w.Code != 400 {
		t.Fatal("zero limit accepted")
	}
	w = request(t, a, "GET", fmt.Sprintf("/api/attempts?limit=%d", attemptHistoryMaxLimit+1), nil, cookie)
	if w.Code != 400 {
		t.Fatal("oversized limit accepted")
	}
	w = request(t, a, "GET", "/api/attempts?limit=abc", nil, cookie)
	if w.Code != 400 {
		t.Fatal("non-numeric limit accepted")
	}
	w = request(t, a, "GET", "/api/attempts?before=abc", nil, cookie)
	if w.Code != 400 {
		t.Fatal("non-numeric cursor accepted")
	}
	w = request(t, a, "GET", "/api/attempts?before=0", nil, cookie)
	if w.Code != 400 {
		t.Fatal("zero cursor accepted")
	}
}

func TestAttemptHistoryStaysScopedAndBootstrapCapped(t *testing.T) {
	a := testApp(t)
	owner := account(t, a, "owner@example.test")
	other := account(t, a, "other@example.test")
	var userID int64
	if err := a.DB.QueryRow("SELECT id FROM users WHERE email=?", "owner@example.test").Scan(&userID); err != nil {
		t.Fatal(err)
	}
	seedAttempts(t, a.DB.DB, userID, "rust-borrow", 60)

	page := loadHistory(t, a, owner, "")
	if len(page.Attempts) != 50 || !page.HasMore {
		t.Fatalf("owner history wrong: %d hasMore=%v", len(page.Attempts), page.HasMore)
	}
	page = loadHistory(t, a, other, "")
	if len(page.Attempts) != 0 || page.HasMore || page.NextCursor != nil {
		t.Fatalf("another account saw attempts it does not own: %d hasMore=%v", len(page.Attempts), page.HasMore)
	}

	w := request(t, a, "GET", "/api/bootstrap", nil, owner)
	var bootstrap struct {
		Attempts        []Attempt `json:"attempts"`
		AttemptsHasMore bool      `json:"attemptsHasMore"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &bootstrap); err != nil {
		t.Fatal(err)
	}
	if len(bootstrap.Attempts) != 50 || !bootstrap.AttemptsHasMore {
		t.Fatalf("bootstrap window must stay capped at 50 with hasMore declared, got %d hasMore=%v", len(bootstrap.Attempts), bootstrap.AttemptsHasMore)
	}
}

func TestAttemptHistoryBoundaries(t *testing.T) {
	a := testApp(t)
	owner := account(t, a, "boundary@example.test")
	account(t, a, "foreign@example.test")
	var userID, otherID int64
	if err := a.DB.QueryRow("SELECT id FROM users WHERE email=?", "boundary@example.test").Scan(&userID); err != nil {
		t.Fatal(err)
	}
	if err := a.DB.QueryRow("SELECT id FROM users WHERE email=?", "foreign@example.test").Scan(&otherID); err != nil {
		t.Fatal(err)
	}
	// Exactly at the window: one page, no more — the honest hasMore case.
	seedAttempts(t, a.DB.DB, userID, "rust-borrow", 50)
	page := loadHistory(t, a, owner, "")
	if len(page.Attempts) != 50 || page.HasMore || page.NextCursor != nil {
		t.Fatalf("exactly-at-limit page wrong: %d hasMore=%v cursor=%v", len(page.Attempts), page.HasMore, page.NextCursor)
	}

	// A cursor belonging to another account must leak nothing: the query is
	// A cursor belonging to another account cannot leak anything: every
	// returned row must belong to the session's user, whatever the cursor
	// points at (here the owner's own rows fill the page below the cursor).
	seedAttempts(t, a.DB.DB, otherID, "rust-borrow", 3)
	var foreignID int64
	if err := a.DB.QueryRow("SELECT MIN(id) FROM attempts WHERE user_id=?", otherID).Scan(&foreignID); err != nil {
		t.Fatal(err)
	}
	page = loadHistory(t, a, owner, fmt.Sprintf("?before=%d", foreignID))
	for _, attempt := range page.Attempts {
		if attempt.QuestionID != "rust-borrow" {
			t.Fatalf("foreign rows leaked into the owner's page: %+v", attempt)
		}
	}
	if page.HasMore {
		t.Fatal("owner page below the foreign cursor must not claim more pages")
	}
}

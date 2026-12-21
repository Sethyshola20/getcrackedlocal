package httpapi

import (
	"encoding/json"
	"net/http"
	"path/filepath"
	"testing"
)

// bootstrapUser fetches a fresh workspace snapshot and decodes its user into a
func bootstrapUser(t *testing.T, a *fixture, cookie *http.Cookie) *User {
	t.Helper()
	w := request(t, a, "GET", "/api/bootstrap", nil, cookie)
	if w.Code != 200 {
		t.Fatalf("bootstrap: %d %s", w.Code, w.Body.String())
	}
	var snapshot struct {
		User *User `json:"user"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &snapshot); err != nil {
		t.Fatal(err)
	}
	return snapshot.User
}

func TestReviewPacePreferenceLifecycle(t *testing.T) {
	path := filepath.Join(t.TempDir(), "pace.db")
	a, err := newTestFixture(path, t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	account(t, a, "pace@example.test")
	w := request(t, a, "POST", "/api/auth/login", map[string]string{"email": "pace@example.test", "password": "testing-only-password"}, nil)
	if w.Code != 200 {
		t.Fatalf("login: %d %s", w.Code, w.Body.String())
	}
	session := w.Result().Cookies()
	if len(session) != 1 {
		t.Fatal("missing session cookie after login")
	}
	cookie := session[0]

	// 1. A fresh account starts at the standard pace.
	if user := bootstrapUser(t, a, cookie); user == nil || user.ReviewPace != 100 {
		t.Fatalf("new account did not default to standard pace: %+v", user)
	}

	// 2. PATCH reviewPace 150; userView reflects the aggressive pace.
	w = request(t, a, "PATCH", "/api/settings", map[string]any{"name": "Test Engineer", "goal": 5, "timezone": "Europe/Paris", "reviewPace": 150}, cookie)
	if w.Code != 200 {
		t.Fatalf("patch pace: %d %s", w.Code, w.Body.String())
	}
	if user := bootstrapUser(t, a, cookie); user == nil || user.ReviewPace != 150 {
		t.Fatalf("patched pace missing from userView: %+v", user)
	}

	// 3. An unknown pace is rejected by the domain and reported as invalid input.
	w = request(t, a, "PATCH", "/api/settings", map[string]any{"name": "Test Engineer", "goal": 5, "timezone": "Europe/Paris", "reviewPace": 137}, cookie)
	if w.Code != 400 {
		t.Fatalf("unknown pace accepted: %d %s", w.Code, w.Body.String())
	}
	if user := bootstrapUser(t, a, cookie); user == nil || user.ReviewPace != 150 {
		t.Fatalf("rejected pace mutated the preference: %+v", user)
	}

	// 4. No session, no pace change.
	w = request(t, a, "PATCH", "/api/settings", map[string]any{"name": "Test Engineer", "goal": 5, "timezone": "Europe/Paris", "reviewPace": 50}, nil)
	if w.Code != 401 {
		t.Fatalf("anonymous pace change allowed: %d", w.Code)
	}

	// 5. The preference survives a database reopen.
	_ = a.DB.Close()
	reopened, err := newTestFixture(path, t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = reopened.DB.Close() }()
	w = request(t, reopened, "POST", "/api/auth/login", map[string]string{"email": "pace@example.test", "password": "testing-only-password"}, nil)
	if w.Code != 200 {
		t.Fatalf("reopened login: %d %s", w.Code, w.Body.String())
	}
	if user := bootstrapUser(t, reopened, w.Result().Cookies()[0]); user == nil || user.ReviewPace != 150 {
		t.Fatalf("pace did not survive restart: %+v", user)
	}
}

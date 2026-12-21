package httpapi

import (
	"encoding/json"
	"net/http"
	"strings"
	"testing"
)

type Note = NoteDTO

// bootstrapNotes fetches a fresh workspace snapshot and decodes its notes map
// into a new value; reusing one struct would merge stale map entries.
func bootstrapNotes(t *testing.T, a *fixture, cookie *http.Cookie) map[string]Note {
	t.Helper()
	w := request(t, a, "GET", "/api/bootstrap", nil, cookie)
	if w.Code != 200 {
		t.Fatalf("bootstrap: %d %s", w.Code, w.Body.String())
	}
	var snapshot struct {
		Notes map[string]Note `json:"notes"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &snapshot); err != nil {
		t.Fatal(err)
	}
	return snapshot.Notes
}

// exportNotes fetches a fresh export payload and decodes its notes map into a
// new value; reusing one struct would merge stale map entries.
func exportNotes(t *testing.T, a *fixture, cookie *http.Cookie) map[string]Note {
	t.Helper()
	w := request(t, a, "GET", "/api/export", nil, cookie)
	if w.Code != 200 {
		t.Fatalf("export: %d %s", w.Code, w.Body.String())
	}
	var payload struct {
		Notes map[string]Note `json:"notes"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &payload); err != nil {
		t.Fatal(err)
	}
	return payload.Notes
}

func TestExportIncludesPrivateNotesPerAccount(t *testing.T) {
	a := testApp(t)
	first := account(t, a, "exporter@example.test")
	second := account(t, a, "second-exporter@example.test")

	w := request(t, a, "PUT", "/api/questions/rust-borrow/note", map[string]string{"body": "The borrow must end before the mutation."}, first)
	if w.Code != 200 {
		t.Fatalf("save note: %d %s", w.Code, w.Body.String())
	}

	notes := exportNotes(t, a, first)
	if len(notes) != 1 || notes["rust-borrow"].Body != "The borrow must end before the mutation." || notes["rust-borrow"].UpdatedAt == "" {
		t.Fatalf("export missing the private note: %+v", notes)
	}

	// A second account's export never carries the first account's note.
	if leaked := exportNotes(t, a, second); len(leaked) != 0 {
		t.Fatalf("export leaked a note across accounts: %+v", leaked)
	}
}

func TestPrivateNotesLifecycle(t *testing.T) {
	a := testApp(t)
	account(t, a, "notes@example.test")
	other := account(t, a, "other@example.test")
	w := request(t, a, "POST", "/api/auth/login", map[string]string{"email": "notes@example.test", "password": "testing-only-password"}, nil)
	if w.Code != 200 {
		t.Fatalf("login: %d %s", w.Code, w.Body.String())
	}
	session := w.Result().Cookies()
	if len(session) != 1 {
		t.Fatal("missing session cookie after login")
	}
	cookie := session[0]

	// 1. Save a note; the server trims surrounding whitespace.
	w = request(t, a, "PUT", "/api/questions/rust-borrow/note", map[string]string{"body": "  Remember why the borrow must end before the mutation.  "}, cookie)
	if w.Code != 200 {
		t.Fatalf("save note: %d %s", w.Code, w.Body.String())
	}
	var saved Note
	if err := json.Unmarshal(w.Body.Bytes(), &saved); err != nil {
		t.Fatal(err)
	}
	if saved.Body != "Remember why the borrow must end before the mutation." || saved.UpdatedAt == "" {
		t.Fatalf("unexpected saved note: %+v", saved)
	}

	// 2. Bootstrap exposes the note for its question.
	if notes := bootstrapNotes(t, a, cookie); len(notes) != 1 || notes["rust-borrow"] != saved {
		t.Fatalf("bootstrap missing the saved note: %+v", notes)
	}

	// 3. Saving again overwrites the same question's note.
	w = request(t, a, "PUT", "/api/questions/rust-borrow/note", map[string]string{"body": "Rewritten after the second pass."}, cookie)
	if w.Code != 200 {
		t.Fatalf("overwrite note: %d %s", w.Code, w.Body.String())
	}
	if notes := bootstrapNotes(t, a, cookie); len(notes) != 1 || notes["rust-borrow"].Body != "Rewritten after the second pass." {
		t.Fatalf("overwrite did not replace the note: %+v", notes)
	}

	// 4. Another account never sees the note.
	if notes := bootstrapNotes(t, a, other); len(notes) != 0 {
		t.Fatalf("notes leaked across accounts: %+v", notes)
	}

	// 5. Deleting clears it again.
	w = request(t, a, "DELETE", "/api/questions/rust-borrow/note", nil, cookie)
	if w.Code != 200 {
		t.Fatalf("delete note: %d %s", w.Code, w.Body.String())
	}
	if notes := bootstrapNotes(t, a, cookie); len(notes) != 0 {
		t.Fatalf("deleted note still in bootstrap: %+v", notes)
	}

	// 6. No session, no note mutation.
	for _, method := range []string{"PUT", "DELETE"} {
		w := request(t, a, method, "/api/questions/rust-borrow/note", map[string]string{"body": "anonymous"}, nil)
		if w.Code != 401 {
			t.Fatalf("anonymous %s note allowed: %d", method, w.Code)
		}
	}

	// 7. Blank bodies are rejected; a note at the limit is not.
	for _, body := range []string{"", "   ", "\t\n"} {
		w := request(t, a, "PUT", "/api/questions/rust-borrow/note", map[string]string{"body": body}, cookie)
		if w.Code != 400 {
			t.Fatalf("empty note accepted: %q -> %d", body, w.Code)
		}
	}
	w = request(t, a, "PUT", "/api/questions/rust-lifetime/note", map[string]string{"body": strings.Repeat("a", 5000)}, cookie)
	if w.Code != 200 {
		t.Fatalf("note at the 5000-character limit rejected: %d %s", w.Code, w.Body.String())
	}
	w = request(t, a, "PUT", "/api/questions/rust-lifetime/note", map[string]string{"body": strings.Repeat("a", 5001)}, cookie)
	if w.Code != 400 {
		t.Fatalf("note above the 5000-character limit accepted: %d", w.Code)
	}
}

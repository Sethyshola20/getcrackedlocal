package httpapi

import (
	"encoding/csv"
	"encoding/json"
	"net/http"
	"slices"
	"strings"
	"testing"

	"understack/internal/adapters/catalog"
)

// TestAnkiDeckTopicScope pins the optional ?topic= filter on the deck export.
// The characterization test pins the unfiltered contract against the embedded
// bank; this table pins the three scoped behaviors at the same level: no
// parameter streams the whole bank in catalog order, a known topic keeps only
// that topic's rows (a known question present, another topic's absent), and
// an unknown topic id is a 400 in the repo's error envelope. Every expectation
// is derived from the bank itself, so the test fails if the filter or the
// format drifts from the catalog.
func TestAnkiDeckTopicScope(t *testing.T) {
	bank, err := catalog.New()
	if err != nil {
		t.Fatal(err)
	}
	questions := bank.Questions()
	plain := func(markdown string) string {
		return strings.ReplaceAll(strings.ReplaceAll(markdown, "**", ""), "`", "")
	}

	a := testApp(t)
	cookie := account(t, a, "anki-scope@example.test")

	fetch := func(t *testing.T, query string) (*http.Response, string) {
		t.Helper()
		w := request(t, a, "GET", "/api/export/anki.csv"+query, nil, cookie)
		return w.Result(), w.Body.String()
	}

	t.Run("no parameter streams every question in catalog order", func(t *testing.T) {
		resp, body := fetch(t, "")
		if resp.StatusCode != http.StatusOK {
			t.Fatalf("status %d: %s", resp.StatusCode, body)
		}
		rows, err := csv.NewReader(strings.NewReader(body)).ReadAll()
		if err != nil {
			t.Fatal(err)
		}
		want := [][]string{{"Front", "Back", "Tags"}}
		for _, q := range questions {
			want = append(want, []string{
				plain(q.Title) + "\n\n" + plain(q.Prompt),
				plain(q.Solution),
				q.Topic + " " + strings.ToLower(string(q.Difficulty)),
			})
		}
		if !slices.EqualFunc(rows, want, func(got, expected []string) bool { return slices.Equal(got, expected) }) {
			t.Fatalf("unfiltered deck drifted from the bank: got %d rows, want %d", len(rows), len(want))
		}
	})

	t.Run("a known topic keeps only that topic's rows", func(t *testing.T) {
		resp, body := fetch(t, "?topic=rust")
		if resp.StatusCode != http.StatusOK {
			t.Fatalf("status %d: %s", resp.StatusCode, body)
		}
		if ct := resp.Header.Get("Content-Type"); ct != "text/csv; charset=utf-8" {
			t.Fatalf("unexpected content type: %s", ct)
		}
		// A browser must never replay a cached scoped deck after the learner
		// switches topics, so the response must forbid caching outright.
		if cc := resp.Header.Get("Cache-Control"); cc != "no-store" {
			t.Fatalf("scoped deck must not be cacheable; got Cache-Control: %q", cc)
		}
		rows, err := csv.NewReader(strings.NewReader(body)).ReadAll()
		if err != nil {
			t.Fatal(err)
		}
		if !slices.Equal(rows[0], []string{"Front", "Back", "Tags"}) {
			t.Fatalf("unexpected header row: %v", rows[0])
		}
		var want [][]string
		for _, q := range questions {
			if q.Topic != "rust" {
				continue
			}
			want = append(want, []string{
				plain(q.Title) + "\n\n" + plain(q.Prompt),
				plain(q.Solution),
				q.Topic + " " + strings.ToLower(string(q.Difficulty)),
			})
		}
		if len(want) == 0 {
			t.Fatal("fixture lost its rust questions; the scoped case is unverified")
		}
		if !slices.EqualFunc(rows[1:], want, func(got, expected []string) bool { return slices.Equal(got, expected) }) {
			t.Fatalf("scoped deck drifted from the bank's rust questions: got %d rows, want %d", len(rows)-1, len(want))
		}
		// A question from another topic must not leak into the scoped deck.
		for _, q := range questions {
			if q.Topic == "hft" && slices.ContainsFunc(rows[1:], func(r []string) bool {
				return slices.Equal(r, []string{plain(q.Title) + "\n\n" + plain(q.Prompt), plain(q.Solution), q.Topic + " " + strings.ToLower(string(q.Difficulty))})
			}) {
				t.Fatalf("hft question %s leaked into the rust deck", q.ID)
			}
		}
	})

	t.Run("an unknown topic is a 400 in the error envelope", func(t *testing.T) {
		resp, body := fetch(t, "?topic=not-a-topic")
		if resp.StatusCode != http.StatusBadRequest {
			t.Fatalf("status %d: %s", resp.StatusCode, body)
		}
		var payload struct {
			Error string `json:"error"`
		}
		if err := json.Unmarshal([]byte(body), &payload); err != nil {
			t.Fatalf("400 body is not the error envelope: %q", body)
		}
		if payload.Error != "That topic does not exist in the question catalog." {
			t.Fatalf("unexpected 400 message: %q", payload.Error)
		}
	})
}

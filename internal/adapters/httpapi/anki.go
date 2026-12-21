package httpapi

import (
	"encoding/csv"
	"net/http"
	"strings"

	curriculum "understack/internal/curriculum/domain"
)

// The Anki deck is practice material, not history: one row per catalog
// question, no learner state. RFC 4180 quoting is delegated to encoding/csv.
// An optional ?topic=<id> scopes the deck to one topic; the filter runs on the
// catalog collection this adapter already receives — the catalog holds each
// question's topic, so no store or learner state is involved. Without the
// parameter the whole bank streams, unchanged.
func (s *Server) exportAnki(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.viewer(w, r, true); !ok {
		return
	}
	questions := s.workspace.Deck()
	if topic := r.URL.Query().Get("topic"); topic != "" {
		scoped := make([]curriculum.Question, 0, len(questions))
		for _, q := range questions {
			if q.Topic == topic {
				scoped = append(scoped, q)
			}
		}
		if len(scoped) == 0 {
			fail(w, 400, "That topic does not exist in the question catalog.")
			return
		}
		questions = scoped
	}
	w.Header().Set("Content-Type", "text/csv; charset=utf-8")
	w.Header().Set("Content-Disposition", `attachment; filename="understack-anki.csv"`)
	// Belt over the middleware's blanket /api/ no-store: the deck must never
	// be cacheable even if that blanket is narrowed later, because a stale
	// scoped deck is exactly the failure this header exists to prevent.
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(http.StatusOK)
	deck := csv.NewWriter(w)
	_ = deck.Write([]string{"Front", "Back", "Tags"})
	for _, q := range questions {
		_ = deck.Write([]string{plainText(q.Title) + "\n\n" + plainText(q.Prompt), plainText(q.Solution), q.Topic + " " + strings.ToLower(string(q.Difficulty))})
	}
	deck.Flush()
}

// plainText renders light markdown as readable plain text: inline-code
// backticks and bold markers are removed while the words, newlines and
// punctuation stay. Single asterisks are left alone because they appear in
// C and C++ pointer syntax; the bank uses no markdown lists or headers.
func plainText(markdown string) string {
	text := strings.ReplaceAll(markdown, "**", "")
	return strings.ReplaceAll(text, "`", "")
}

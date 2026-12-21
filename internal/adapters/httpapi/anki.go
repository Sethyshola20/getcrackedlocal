package httpapi

import (
	"encoding/csv"
	"net/http"
	"strings"
)

// The Anki deck is practice material, not history: one row per catalog
// question, no learner state. RFC 4180 quoting is delegated to encoding/csv.
func (s *Server) exportAnki(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.viewer(w, r, true); !ok {
		return
	}
	questions := s.workspace.Deck()
	w.Header().Set("Content-Type", "text/csv; charset=utf-8")
	w.Header().Set("Content-Disposition", `attachment; filename="understack-anki.csv"`)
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

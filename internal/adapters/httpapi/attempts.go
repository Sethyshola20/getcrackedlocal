package httpapi

import (
	"net/http"
	"strconv"

	learningapp "understack/internal/learning/application"
	learning "understack/internal/learning/domain"
)

// Page size bounds for the attempt-history endpoint. The default matches the
// bootstrap window; the ceiling keeps a single client from pulling the whole
// table in one response.
const (
	attemptHistoryDefaultLimit = 50
	attemptHistoryMaxLimit     = 200
)

// GET /api/attempts?before=<attemptId>&limit=<n> pages through the signed-in
// learner's attempts newest-first. The cursor is keyset pagination on the
// attempt id: absent or zero means the newest page, otherwise the response
// continues strictly older than the given id. It is never part of bootstrap,
// which stays capped at 50 for payload size.
func (s *Server) attemptHistory(w http.ResponseWriter, r *http.Request) {
	user, ok := s.viewer(w, r, true)
	if !ok {
		return
	}
	page, ok := decodeAttemptPage(w, r)
	if !ok {
		return
	}
	history, err := s.practice.AttemptHistory(r.Context(), learning.LearnerID(user.ID), page)
	if err != nil {
		respondError(w, err)
		return
	}
	attempts := make([]AttemptDTO, 0, len(history.Attempts))
	for _, a := range history.Attempts {
		q, _ := s.practice.Question(a.QuestionID)
		attempts = append(attempts, attemptView(a, q))
	}
	var nextCursor any
	if history.HasMore {
		nextCursor = strconv.FormatInt(int64(history.NextCursor), 10)
	}
	write(w, 200, map[string]any{"attempts": attempts, "hasMore": history.HasMore, "nextCursor": nextCursor})
}

func decodeAttemptPage(w http.ResponseWriter, r *http.Request) (learningapp.AttemptPage, bool) {
	page := learningapp.AttemptPage{Limit: attemptHistoryDefaultLimit}
	if raw := r.URL.Query().Get("before"); raw != "" {
		id, err := strconv.ParseInt(raw, 10, 64)
		if err != nil || id < 1 {
			fail(w, 400, "Please check the pagination cursor.")
			return page, false
		}
		page.Before = learning.AttemptID(id)
	}
	if raw := r.URL.Query().Get("limit"); raw != "" {
		limit, err := strconv.Atoi(raw)
		if err != nil || limit < 1 || limit > attemptHistoryMaxLimit {
			fail(w, 400, "Pagination is limited to 200 attempts per page.")
			return page, false
		}
		page.Limit = limit
	}
	return page, true
}

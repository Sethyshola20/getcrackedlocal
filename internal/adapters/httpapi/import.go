package httpapi

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"
	learningapp "understack/internal/learning/application"
	learning "understack/internal/learning/domain"
)

// importBodyLimit raises the decode cap for this route only. The global
// decode helper caps every other endpoint at 128KB because those payloads are
// single answers and notes; an export carries the account's whole attempt
// history, which legitimately reaches several megabytes. The cap still bounds
// the request far below memory-hostile sizes, and exceeding it returns the
// same fault shape as every other error, just with status 413.
const importBodyLimit = 16 << 20 // 16MB

// importPayload is the exact JSON shape GET /api/export returns. Only the
// identity-bearing and content fields are mapped; everything the account
// itself owns (the payload's user block, attempt ids, question titles) is
// ignored so restored data always lands on the importing account.
type importPayload struct {
	ExportedAt     string                       `json:"exportedAt"`
	User           *UserDTO                     `json:"user"`
	Progress       map[string]ProgressDTO       `json:"progress"`
	Attempts       []AttemptDTO                 `json:"attempts"`
	LessonProgress map[string]lessonProgressDTO `json:"lessonProgress"`
	Notes          map[string]NoteDTO           `json:"notes"`
}

// lessonProgressDTO matches the bootstrap/export lessonProgress entries.
type lessonProgressDTO struct {
	Completed bool   `json:"completed"`
	UpdatedAt string `json:"updatedAt"`
}

// POST /api/import restores an exported file into the signed-in account.
// Semantics are an additive merge documented in Practice.Restore: nothing the
// account already holds is deleted or downgraded.
func (s *Server) importData(w http.ResponseWriter, r *http.Request) {
	user, ok := s.viewer(w, r, true)
	if !ok {
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, importBodyLimit)
	decoder := json.NewDecoder(r.Body)
	var payload importPayload
	if err := decoder.Decode(&payload); err != nil {
		var tooLarge *http.MaxBytesError
		if errors.As(err, &tooLarge) {
			fail(w, 413, "That export file is too large to restore.")
			return
		}
		fail(w, 400, "Please check the submitted fields.")
		return
	}
	if decoder.Decode(&struct{}{}) != io.EOF {
		fail(w, 400, "Please send a single JSON object.")
		return
	}
	learner := learning.LearnerID(user.ID)
	input := learningapp.RestoreInput{
		Attempts:   make([]learning.Attempt, 0, len(payload.Attempts)),
		Progress:   make([]learning.Progress, 0, len(payload.Progress)),
		Lessons:    make([]learning.LessonProgress, 0, len(payload.LessonProgress)),
		Notes:      make([]learning.Note, 0, len(payload.Notes)),
		ExportedAt: payload.ExportedAt,
	}
	for _, a := range payload.Attempts {
		input.Attempts = append(input.Attempts, learning.Attempt{
			LearnerID: learner, QuestionID: a.QuestionID, Answer: a.Answer, Choices: a.Choices,
			Score: learning.Score(a.Score), CreatedAt: parseTime(a.CreatedAt), ElapsedSeconds: a.Elapsed, Criteria: a.Criteria,
		})
	}
	// The map key is the question identity; the DTO's own questionId field is
	// ignored so a hand-edited file cannot point a row at two ids at once.
	for questionID, p := range payload.Progress {
		input.Progress = append(input.Progress, learning.Progress{
			LearnerID: learner, QuestionID: questionID, Attempts: p.Attempts,
			BestScore: learning.Score(p.BestScore), LastScore: learning.Score(p.LastScore),
			DueAt: parseTime(p.DueAt), IntervalDays: p.Interval, Bookmarked: p.Bookmarked,
		})
	}
	for lessonID, l := range payload.LessonProgress {
		input.Lessons = append(input.Lessons, learning.LessonProgress{
			LearnerID: learner, LessonID: lessonID, Completed: l.Completed, UpdatedAt: parseTime(l.UpdatedAt),
		})
	}
	for questionID, n := range payload.Notes {
		input.Notes = append(input.Notes, learning.Note{
			LearnerID: learner, QuestionID: questionID, Body: n.Body, UpdatedAt: parseTime(n.UpdatedAt),
		})
	}
	counts, err := s.practice.Restore(r.Context(), learner, input)
	if err != nil {
		respondError(w, err)
		return
	}
	// skippedAttempts is kept for backwards compatibility as the aggregate of
	// skippedDuplicates + skippedInvalid; new consumers should read the split
	// fields, which say WHY an entry was skipped.
	write(w, 200, map[string]any{"imported": map[string]any{
		"attempts":          counts.Attempts,
		"progressInserted":  counts.ProgressInserted,
		"progressMerged":    counts.ProgressMerged,
		"notes":             counts.Notes,
		"lessonProgress":    counts.LessonProgress,
		"skippedAttempts":   counts.SkippedDuplicates + counts.SkippedInvalid,
		"skippedDuplicates": counts.SkippedDuplicates,
		"skippedInvalid":    counts.SkippedInvalid,
		"skippedUnknown":    counts.SkippedUnknown,
		"exportedAt":        counts.ExportedAt,
	}})
}

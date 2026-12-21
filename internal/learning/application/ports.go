package application

import (
	"context"
	"time"
	curriculum "understack/internal/curriculum/domain"
	"understack/internal/learning/domain"
)

type Catalog interface {
	Question(curriculum.QuestionID) (curriculum.Question, bool)
	Lesson(string) (curriculum.Lesson, bool)
}
type Clock interface{ Now() time.Time }

// Transaction is a port over a single atomic learning operation. Its lifetime
// is controlled by UnitOfWork, without exposing SQL or transaction driver types.
type Transaction interface {
	Attempt(context.Context, domain.LearnerID, domain.AttemptID) (domain.Attempt, error)
	AddAttempt(context.Context, domain.Attempt) (domain.AttemptID, error)
	SaveAssessment(context.Context, domain.Attempt) error
	Progress(context.Context, domain.LearnerID, string) (domain.Progress, error)
	SaveProgress(context.Context, domain.Progress) error
	SaveLesson(context.Context, domain.LessonProgress) error
	SaveNote(context.Context, domain.Note) error
	ClearNote(context.Context, domain.LearnerID, string) error
}
type UnitOfWork interface {
	WithinTransaction(context.Context, func(Transaction) error) error
}

// AttemptPage scopes one keyset read of attempts: rows strictly older than
// Before (0 = start from the newest), at most Limit rows, newest-first. The
// zero cursor with a plain limit reads the newest window, which is what the
// bootstrap snapshot does; a non-zero Before continues the walk older.
type AttemptPage struct {
	Before domain.AttemptID
	Limit  int
}
type Reader interface {
	Progress(context.Context, domain.LearnerID) ([]domain.Progress, error)
	Attempts(context.Context, domain.LearnerID, AttemptPage) ([]domain.Attempt, error)
	Attempt(context.Context, domain.LearnerID, domain.AttemptID) (domain.Attempt, error)
	ActivitySince(context.Context, domain.LearnerID, time.Time) ([]time.Time, error)
	Lessons(context.Context, domain.LearnerID) ([]domain.LessonProgress, error)
	Notes(context.Context, domain.LearnerID) ([]domain.Note, error)
}

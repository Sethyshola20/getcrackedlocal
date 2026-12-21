package sqlite

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"understack/internal/fault"
	"understack/internal/learning/domain"
)

type learningTransaction struct{ tx *sql.Tx }

func (t *learningTransaction) Attempt(ctx context.Context, user domain.LearnerID, id domain.AttemptID) (domain.Attempt, error) {
	return scanAttempt(t.tx.QueryRowContext(ctx, "SELECT "+attemptColumns+attemptJoin+"WHERE a.id=? AND a.user_id=?", id, user))
}
func (t *learningTransaction) AddAttempt(ctx context.Context, a domain.Attempt) (domain.AttemptID, error) {
	choices, err := json.Marshal(a.Choices)
	if err != nil {
		return 0, err
	}
	r, err := t.tx.ExecContext(ctx, "INSERT INTO attempts(user_id,question_id,answer,choices,score,elapsed_seconds,created_at) VALUES(?,?,?,?,?,?,?)", a.LearnerID, a.QuestionID, a.Answer, string(choices), a.Score, a.ElapsedSeconds, timestamp(a.CreatedAt))
	if err != nil {
		return 0, err
	}
	id, err := r.LastInsertId()
	if err != nil {
		return 0, err
	}
	// An attempt restored from an export may already carry its rubric
	// assessment; live submissions never do (SaveAssessment adds it after
	// reflection), so this insert only fires on the restore path.
	if len(a.Criteria) > 0 {
		criteria, err := json.Marshal(a.Criteria)
		if err != nil {
			return 0, err
		}
		if _, err = t.tx.ExecContext(ctx, "INSERT INTO assessments(attempt_id,criteria) VALUES(?,?)", id, string(criteria)); err != nil {
			return 0, err
		}
	}
	return domain.AttemptID(id), nil
}

// HasAttempt reports whether the learner already holds an attempt with the
// same natural key: question_id, score, created_at, answer, choices and
// elapsed_seconds — the fields an export preserves verbatim, so re-importing
// a payload is a no-op. Only the rubric criteria stay outside the key on
// purpose: the user may have re-assessed nothing but those.
func (t *learningTransaction) HasAttempt(ctx context.Context, user domain.LearnerID, a domain.Attempt) (bool, error) {
	choices, err := json.Marshal(a.Choices)
	if err != nil {
		return false, err
	}
	var exists bool
	err = t.tx.QueryRowContext(ctx, "SELECT EXISTS(SELECT 1 FROM attempts WHERE user_id=? AND question_id=? AND score=? AND created_at=? AND answer=? AND choices=? AND elapsed_seconds=?)", a.LearnerID, a.QuestionID, a.Score, timestamp(a.CreatedAt), a.Answer, string(choices), a.ElapsedSeconds).Scan(&exists)
	return exists, err
}

// ExistingProgress is a presence-aware progress read: false means no row for
// this learner and question, not a zero-valued row.
func (t *learningTransaction) ExistingProgress(ctx context.Context, user domain.LearnerID, id string) (domain.Progress, bool, error) {
	p, err := scanProgress(t.tx.QueryRowContext(ctx, "SELECT "+progressColumns+" FROM progress WHERE user_id=? AND question_id=?", user, id))
	if errors.Is(err, sql.ErrNoRows) {
		return domain.Progress{}, false, nil
	}
	if err != nil {
		return domain.Progress{}, false, err
	}
	return p, true, nil
}

// ExistingNote is a presence-aware note read for merge decisions.
func (t *learningTransaction) ExistingNote(ctx context.Context, user domain.LearnerID, id string) (domain.Note, bool, error) {
	n := domain.Note{LearnerID: user}
	var updated string
	err := t.tx.QueryRowContext(ctx, "SELECT question_id,body,updated_at FROM notes WHERE user_id=? AND question_id=?", user, id).Scan(&n.QuestionID, &n.Body, &updated)
	if errors.Is(err, sql.ErrNoRows) {
		return domain.Note{}, false, nil
	}
	if err != nil {
		return domain.Note{}, false, err
	}
	if n.UpdatedAt, err = parseTime(updated); err != nil {
		return domain.Note{}, false, err
	}
	return n, true, nil
}

// ExistingLesson reports whether the learner already has a progress row for
// the lesson, which is the "existing rows win" guard on restore.
func (t *learningTransaction) ExistingLesson(ctx context.Context, user domain.LearnerID, id string) (bool, error) {
	var exists bool
	err := t.tx.QueryRowContext(ctx, "SELECT EXISTS(SELECT 1 FROM lesson_progress WHERE user_id=? AND lesson_id=?)", user, id).Scan(&exists)
	return exists, err
}
func (t *learningTransaction) SaveAssessment(ctx context.Context, a domain.Attempt) error {
	result, err := t.tx.ExecContext(ctx, "UPDATE attempts SET score=? WHERE id=? AND user_id=? AND score=-1", a.Score, a.ID, a.LearnerID)
	if err != nil {
		return err
	}
	n, err := result.RowsAffected()
	if err != nil {
		return err
	}
	if n != 1 {
		return fault.New(fault.Conflict, "This attempt has already been assessed.")
	}
	criteria, err := json.Marshal(a.Criteria)
	if err != nil {
		return err
	}
	_, err = t.tx.ExecContext(ctx, "INSERT INTO assessments(attempt_id,criteria) VALUES(?,?)", a.ID, string(criteria))
	return err
}
func (t *learningTransaction) Progress(ctx context.Context, user domain.LearnerID, id string) (domain.Progress, error) {
	p, err := scanProgress(t.tx.QueryRowContext(ctx, "SELECT "+progressColumns+" FROM progress WHERE user_id=? AND question_id=?", user, id))
	if errors.Is(err, sql.ErrNoRows) {
		return domain.NewProgress(user, id), nil
	}
	return p, err
}
func (t *learningTransaction) SaveProgress(ctx context.Context, p domain.Progress) error {
	_, err := t.tx.ExecContext(ctx, `INSERT INTO progress(user_id,question_id,attempts,best_score,last_score,due_at,interval_days,bookmarked) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(user_id,question_id) DO UPDATE SET attempts=excluded.attempts,best_score=excluded.best_score,last_score=excluded.last_score,due_at=excluded.due_at,interval_days=excluded.interval_days,bookmarked=excluded.bookmarked`, p.LearnerID, p.QuestionID, p.Attempts, p.BestScore, p.LastScore, timestamp(p.DueAt), p.IntervalDays, p.Bookmarked)
	return err
}
func (t *learningTransaction) SaveLesson(ctx context.Context, p domain.LessonProgress) error {
	_, err := t.tx.ExecContext(ctx, `INSERT INTO lesson_progress(user_id,lesson_id,completed,updated_at) VALUES(?,?,?,?) ON CONFLICT(user_id,lesson_id) DO UPDATE SET completed=excluded.completed,updated_at=excluded.updated_at`, p.LearnerID, p.LessonID, p.Completed, timestamp(p.UpdatedAt))
	return err
}
func (t *learningTransaction) SaveNote(ctx context.Context, n domain.Note) error {
	_, err := t.tx.ExecContext(ctx, `INSERT INTO notes(user_id,question_id,body,updated_at) VALUES(?,?,?,?) ON CONFLICT(user_id,question_id) DO UPDATE SET body=excluded.body,updated_at=excluded.updated_at`, n.LearnerID, n.QuestionID, n.Body, timestamp(n.UpdatedAt))
	return err
}
func (t *learningTransaction) ClearNote(ctx context.Context, user domain.LearnerID, id string) error {
	_, err := t.tx.ExecContext(ctx, "DELETE FROM notes WHERE user_id=? AND question_id=?", user, id)
	return err
}

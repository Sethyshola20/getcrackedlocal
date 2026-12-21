package application

import (
	"context"
	"sort"
	curriculum "understack/internal/curriculum/domain"
	"understack/internal/learning/domain"
)

// RestoreInput is an exported snapshot reduced to domain rows. The learner who
// owns the rows is supplied to Restore, never carried inside the payload: an
// import always lands on the importing account, whatever identity the file
// names.
type RestoreInput struct {
	Attempts []domain.Attempt
	Progress []domain.Progress
	Lessons  []domain.LessonProgress
	Notes    []domain.Note
	// ExportedAt is the payload's own export timestamp, echoed back in the
	// receipt; it is deliberately not persisted anywhere.
	ExportedAt string
}

// RestoreCounts reports what one restore actually did, entry by entry, so the
// interface can show an honest receipt instead of a bare "ok".
type RestoreCounts struct {
	Attempts, ProgressInserted, ProgressMerged, Notes, LessonProgress int
	// SkippedDuplicates counts payload attempts NOT stored because this
	// learner already holds an identical row (same question, score,
	// created_at, answer, choices and elapsed). Nothing was lost: the row
	// is already present.
	SkippedDuplicates int
	// SkippedInvalid counts payload attempts dropped because they are not
	// restorable as-is: an attempt whose createdAt is missing (or
	// unparseable upstream) violates no DB constraint but leaves the row
	// without the timestamp half of its natural key, so it is dropped and
	// reported instead of stored with an empty timestamp.
	SkippedInvalid int
	// SkippedUnknown counts payload entries pointing at question or lesson
	// ids the catalog does not contain; the catalog is fixed content, so
	// unknown ids are skipped, never errors.
	SkippedUnknown int
	// ExportedAt echoes the payload's own export timestamp so the user has
	// a record of which snapshot was restored; the field is otherwise
	// deliberately not persisted.
	ExportedAt string
}

// Restore merges an exported snapshot into a learner's account inside one
// transaction. The merge is deliberately ADDITIVE — it never deletes or
// overwrites existing answers:
//
//   - attempts: each payload attempt becomes a new row unless an identical
//     row already exists for this learner (deduplicated, counted as skipped);
//   - progress: a question with no row gets the imported row verbatim,
//     including its dueAt and interval; an existing row is kept, taking only
//     max(bestScore) and the bookmark union, and its review schedule is never
//     recomputed;
//   - notes: the imported note wins only when its updatedAt is strictly
//     newer than the stored one;
//   - lesson progress: rows are added for lessons the learner has not
//     completed or marked; existing rows always win.
func (s *Practice) Restore(ctx context.Context, learner domain.LearnerID, in RestoreInput) (RestoreCounts, error) {
	counts := RestoreCounts{ExportedAt: in.ExportedAt}
	err := s.uow.WithinTransaction(ctx, func(tx Transaction) error {
		// Attempts are re-inserted in chronological order: fresh
		// auto-increment ids must keep matching attempt time, because every
		// read path (the bootstrap window, keyset pagination, "continue
		// where you left off") treats id order as recency. Exports serialize
		// newest-first, so restoring the payload order verbatim would
		// invert history. Zero-timestamp rows are dropped by the loop below
		// and sort to the front, where they are counted and skipped.
		attempts := make([]domain.Attempt, len(in.Attempts))
		copy(attempts, in.Attempts)
		sort.Slice(attempts, func(i, j int) bool {
			return attempts[i].CreatedAt.Before(attempts[j].CreatedAt)
		})
		for _, a := range attempts {
			if _, ok := s.catalog.Question(curriculum.QuestionID(a.QuestionID)); !ok {
				counts.SkippedUnknown++
				continue
			}
			// created_at is structural: it is half the natural key and the
			// activity feed's anchor, so an attempt without one is dropped
			// and reported rather than stored with an empty timestamp.
			if a.CreatedAt.IsZero() {
				counts.SkippedInvalid++
				continue
			}
			a.LearnerID = learner
			duplicate, err := tx.HasAttempt(ctx, learner, a)
			if err != nil {
				return err
			}
			if duplicate {
				counts.SkippedDuplicates++
				continue
			}
			if _, err := tx.AddAttempt(ctx, a); err != nil {
				return err
			}
			counts.Attempts++
		}
		for _, p := range in.Progress {
			if _, ok := s.catalog.Question(curriculum.QuestionID(p.QuestionID)); !ok {
				counts.SkippedUnknown++
				continue
			}
			p.LearnerID = learner
			existing, found, err := tx.ExistingProgress(ctx, learner, p.QuestionID)
			if err != nil {
				return err
			}
			if !found {
				// Fresh insert: the imported review schedule is kept as-is.
				if err := tx.SaveProgress(ctx, p); err != nil {
					return err
				}
				counts.ProgressInserted++
				continue
			}
			// Existing row wins; only the best score and the bookmark merge.
			if p.BestScore > existing.BestScore {
				existing.BestScore = p.BestScore
			}
			existing.Bookmarked = existing.Bookmarked || p.Bookmarked
			if err := tx.SaveProgress(ctx, existing); err != nil {
				return err
			}
			counts.ProgressMerged++
		}
		for _, l := range in.Lessons {
			if _, ok := s.catalog.Lesson(l.LessonID); !ok {
				counts.SkippedUnknown++
				continue
			}
			l.LearnerID = learner
			found, err := tx.ExistingLesson(ctx, learner, l.LessonID)
			if err != nil {
				return err
			}
			if found {
				continue
			}
			if err := tx.SaveLesson(ctx, l); err != nil {
				return err
			}
			counts.LessonProgress++
		}
		for _, n := range in.Notes {
			if _, ok := s.catalog.Question(curriculum.QuestionID(n.QuestionID)); !ok {
				counts.SkippedUnknown++
				continue
			}
			n.LearnerID = learner
			existing, found, err := tx.ExistingNote(ctx, learner, n.QuestionID)
			if err != nil {
				return err
			}
			if found && !n.UpdatedAt.After(existing.UpdatedAt) {
				continue
			}
			if err := tx.SaveNote(ctx, n); err != nil {
				return err
			}
			counts.Notes++
		}
		return nil
	})
	return counts, err
}

package application

import (
	"context"
	"understack/internal/fault"
	"understack/internal/learning/domain"
)

// AttemptHistory is one keyset page of a learner's attempts, newest first.
// NextCursor is 0 once the walk is exhausted; otherwise it is the id of the
// last returned attempt and feeds the Before cursor of the next page.
type AttemptHistory struct {
	Attempts   []domain.Attempt
	HasMore    bool
	NextCursor domain.AttemptID
}

// History pages through a learner's attempts newest-first. The reader is
// asked for one row beyond the page so hasMore is decided by that over-fetch
// instead of a second COUNT query, and the extra row never leaves this
// method. The bootstrap snapshot keeps its own capped, cursor-less read;
// this is the additive path behind the paginated history endpoint.
func (s *Practice) AttemptHistory(ctx context.Context, learner domain.LearnerID, page AttemptPage) (AttemptHistory, error) {
	if page.Limit < 1 {
		return AttemptHistory{}, fault.New(fault.Invalid, "Ask for at least one attempt.")
	}
	attempts, err := s.reader.Attempts(ctx, learner, AttemptPage{Before: page.Before, Limit: page.Limit + 1})
	if err != nil {
		return AttemptHistory{}, err
	}
	hasMore := len(attempts) > page.Limit
	if hasMore {
		attempts = attempts[:page.Limit]
	}
	history := AttemptHistory{Attempts: attempts, HasMore: hasMore}
	if hasMore {
		history.NextCursor = attempts[len(attempts)-1].ID
	}
	return history, nil
}

package domain

import (
	"math"
	"time"
)

// Progress is the aggregate for one learner's practice of one stable question.
type Progress struct {
	LearnerID            LearnerID
	QuestionID           string
	Attempts             int
	BestScore, LastScore Score
	DueAt                time.Time
	IntervalDays         int
	Bookmarked           bool
}

// Pace is a learner's review pace as a percent of the standard interval. It is
// an account preference, passed in by the application when a score is recorded.
type Pace int

const (
	PaceGentle     Pace = 50
	PaceStandard   Pace = 100
	PaceAggressive Pace = 150
)

func (p Pace) Valid() bool {
	switch p {
	case PaceGentle, PaceStandard, PaceAggressive:
		return true
	}
	return false
}

// multiplier is the pace as a fraction of the standard interval; an invalid
// pace degrades to the standard schedule instead of corrupting the interval.
func (p Pace) multiplier() float64 {
	if !p.Valid() {
		return float64(PaceStandard) / 100
	}
	return float64(p) / 100
}

func NewProgress(learner LearnerID, question string) Progress {
	return Progress{LearnerID: learner, QuestionID: question, LastScore: Pending}
}
func (p *Progress) RecordAttempt()         { p.Attempts++ }
func (p *Progress) SetBookmark(value bool) { p.Bookmarked = value }

// RecordScore applies the review policy. A miss always schedules the next
// attempt for tomorrow: no pace may make a failure easier to skip. A pass
// advances the interval (1 → 3 → ×2.2, capped at 180) and then scales it by
// the pace, rounding half up and clamping to [1, 180].
func (p *Progress) RecordScore(score Score, now time.Time, pace Pace) {
	if !score.Assessed() {
		return
	}
	if score > p.BestScore {
		p.BestScore = score
	}
	p.LastScore = score
	if score < 60 {
		p.IntervalDays = 1
		p.DueAt = now.AddDate(0, 0, 1)
		return
	}
	if !p.DueAt.IsZero() && p.DueAt.After(now) {
		return
	}
	switch {
	case p.IntervalDays < 1:
		p.IntervalDays = 1
	case p.IntervalDays == 1:
		p.IntervalDays = 3
	default:
		p.IntervalDays = min(180, int(math.Ceil(float64(p.IntervalDays)*2.2)))
	}
	p.IntervalDays = pace.scale(p.IntervalDays)
	p.DueAt = now.AddDate(0, 0, p.IntervalDays)
}

// scale multiplies an interval by the pace, rounding half up and clamping to
// one review per day at most every 180 days.
func (p Pace) scale(days int) int {
	scaled := math.Floor(float64(days)*p.multiplier() + 0.5)
	return min(180, max(1, int(scaled)))
}
func (p Progress) Due(now time.Time) bool { return !p.DueAt.IsZero() && !p.DueAt.After(now) }

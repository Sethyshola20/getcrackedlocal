package domain

import (
	"testing"
	"time"
)

func TestReviewPolicy(t *testing.T) {
	now := time.Date(2026, 11, 8, 12, 0, 0, 0, time.UTC)
	p := NewProgress(1, "question")
	p.RecordAttempt()
	p.RecordScore(100, now, PaceStandard)
	due := p.DueAt
	p.RecordScore(100, now.Add(time.Hour), PaceStandard)
	if p.IntervalDays != 1 || !p.DueAt.Equal(due) {
		t.Fatal("early repetition changed review")
	}
	p.RecordScore(100, due, PaceStandard)
	if p.IntervalDays != 3 {
		t.Fatal("due review did not expand")
	}
	p.RecordScore(0, due.Add(time.Hour), PaceStandard)
	if p.IntervalDays != 1 || p.BestScore != 100 || p.LastScore != 0 {
		t.Fatal("miss policy is incorrect")
	}
}
func TestReviewPaceScalesIntervals(t *testing.T) {
	now := time.Date(2026, 11, 8, 12, 0, 0, 0, time.UTC)
	// A first pass schedules interval 1 (per pace); the due review then
	// expands it (1 → 3, or 2 → 5 at the aggressive pace) and applies the pace.
	intervalAtPace := func(pace Pace) int {
		p := NewProgress(1, "question")
		p.RecordScore(100, now, pace)
		p.RecordScore(100, p.DueAt, pace)
		return p.IntervalDays
	}
	if got := intervalAtPace(PaceStandard); got != 3 {
		t.Fatalf("standard pace kept the 3-day step, got %d", got)
	}
	if got := intervalAtPace(PaceGentle); got != 2 {
		t.Fatalf("gentle pace scaled 3 to 2, got %d", got)
	}
	if got := intervalAtPace(PaceAggressive); got != 8 {
		t.Fatalf("aggressive pace scaled 5 to 8, got %d", got)
	}
	// The scale boundary rounds half up, not banker's: 3 × 1.5 = 4.5 → 5.
	if got := PaceAggressive.scale(3); got != 5 {
		t.Fatalf("aggressive pace rounded 4.5 half up to 5, got %d", got)
	}
}
func TestReviewPaceNeverMovesMissesAndClamps(t *testing.T) {
	now := time.Date(2026, 11, 8, 12, 0, 0, 0, time.UTC)
	// A miss stays due tomorrow at every pace, even gentle.
	p := NewProgress(1, "question")
	p.RecordScore(100, now, PaceAggressive)
	p.RecordScore(100, now.AddDate(0, 0, 1), PaceAggressive)
	p.RecordScore(40, now.AddDate(0, 0, 4), PaceGentle)
	if p.IntervalDays != 1 || !p.DueAt.Equal(now.AddDate(0, 0, 5)) {
		t.Fatalf("a miss must stay due tomorrow at any pace: %+v", p)
	}
	// A mature interval scaled up clamps at 180 days (80 → 176 → 264 → 180).
	p = NewProgress(1, "question")
	p.RecordScore(100, now, PaceStandard)
	p.IntervalDays = 80
	p.RecordScore(100, now.AddDate(0, 0, 1), PaceAggressive)
	if p.IntervalDays != 180 {
		t.Fatalf("aggressive pace clamped at 180 days, got %d", p.IntervalDays)
	}
}
func TestReflectionIsOneTime(t *testing.T) {
	a := NewAttempt(1, "q", "answer", nil, -1, 1, time.Time{})
	if err := a.Reflect([]bool{true, false, true}, 3); err != nil || a.Score != 67 {
		t.Fatal("reflection scoring failed")
	}
	if a.Reflect([]bool{true, true, true}, 3) == nil {
		t.Fatal("duplicate reflection allowed")
	}
}

package domain

import "time"

// Note is one learner's private annotation on a single stable question.
type Note struct {
	LearnerID  LearnerID
	QuestionID string
	Body       string
	UpdatedAt  time.Time
}

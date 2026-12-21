package domain

import (
	"net/mail"
	"strings"
	"time"
	"understack/internal/fault"
)

type AccountID int64
type Email string

// ReviewPace scales how quickly review intervals grow, as a percent of the
// standard schedule. Only the three named paces are valid preferences.
type ReviewPace int

const (
	ReviewPaceGentle     ReviewPace = 50
	ReviewPaceStandard   ReviewPace = 100
	ReviewPaceAggressive ReviewPace = 150
)

func (p ReviewPace) Valid() bool {
	switch p {
	case ReviewPaceGentle, ReviewPaceStandard, ReviewPaceAggressive:
		return true
	}
	return false
}

func (p ReviewPace) Percent() int { return int(p) }

func ParseEmail(raw string) (Email, error) {
	value := strings.ToLower(strings.TrimSpace(raw))
	parsed, err := mail.ParseAddress(value)
	if err != nil || parsed.Address != value || len(value) > 254 {
		return "", fault.New(fault.Invalid, "Enter a valid email address.")
	}
	return Email(value), nil
}

type Account struct {
	ID           AccountID
	Name         string
	Email        Email
	PasswordHash string
	Goal         int
	Timezone     string
	ReviewPace   ReviewPace
}

func NewAccount(name, email, password, timezone string) (Account, error) {
	address, err := ParseEmail(email)
	if err != nil {
		return Account{}, err
	}
	name = strings.TrimSpace(name)
	if len([]rune(name)) < 2 || len([]rune(name)) > 40 {
		return Account{}, fault.New(fault.Invalid, "Use a name between 2 and 40 characters.")
	}
	if len(password) < 10 || len(password) > 72 {
		return Account{}, fault.New(fault.Invalid, "Use a password between 10 and 72 bytes.")
	}
	if _, err = time.LoadLocation(timezone); err != nil || timezone == "" {
		timezone = "UTC"
	}
	return Account{Name: name, Email: address, Goal: 5, Timezone: timezone, ReviewPace: ReviewPaceStandard}, nil
}
func (a *Account) UpdatePreferences(name string, goal int, timezone string, pace ReviewPace) error {
	name = strings.TrimSpace(name)
	if len([]rune(name)) < 2 || len([]rune(name)) > 40 || goal < 1 || goal > 30 {
		return fault.New(fault.Invalid, "Use a name of 2–40 characters and a daily goal of 1–30.")
	}
	if _, err := time.LoadLocation(timezone); err != nil || timezone == "" {
		return fault.New(fault.Invalid, "Choose a valid time zone.")
	}
	if !pace.Valid() {
		return fault.New(fault.Invalid, "Choose a review pace of 50, 100, or 150 percent.")
	}
	a.Name = name
	a.Goal = goal
	a.Timezone = timezone
	a.ReviewPace = pace
	return nil
}

type Session struct {
	TokenHash string
	AccountID AccountID
	ExpiresAt time.Time
}
type SessionGrant struct {
	Token     string
	ExpiresAt time.Time
}

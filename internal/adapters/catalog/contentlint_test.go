package catalog

// TestContentIntegrity is the permanent form of the one-time 360-question
// content audit: every invariant the audit checked by hand now fails a build
// the moment new content breaks it.
//
// Two properties keep this gate trustworthy instead of decorative:
//
//   - Zero false positives. Normalization is deliberately conservative:
//     lowercase plus whitespace collapse for text, maximal numeric tokens so
//     "2.5" and "0.2" never match an expected value of "2", and word-glued
//     digits ("SHA-256", "x86-64") plus spelled-out numbers are never
//     compared. A check that fires on legitimate content would get deleted,
//     so the normalizer prefers skipping a hard case over guessing.
//
//   - Proven bite. Every check is a pure function over the loaded content (the
//     question bank, and for the lesson-coverage check the courses too), and
//     each one is paired with mutations that corrupt an in-memory copy: the
//     check must flag the corrupted input while staying silent on the pristine
//     one. A check that cannot be proven to bite has no place here.
//
// Invariants already asserted by TestQuestionBankCoverage (hint/rubric/tag
// pairwise distinctness and non-emptiness, exactly two hints, at least one
// tag, per-level counts) are intentionally not duplicated.

import (
	"fmt"
	"math"
	"net/url"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"testing"

	"understack/internal/curriculum/domain"
)

// finding is one content-lint violation: which question, which check, and why.
type finding struct {
	question domain.QuestionID
	check    string
	detail   string
}

// normalizeText lowercases and collapses whitespace so comparisons are
// insensitive to capitalization and spacing.
func normalizeText(s string) string {
	return strings.Join(strings.Fields(strings.ToLower(s)), " ")
}

// minLeakMatchRunes keeps verbatim containment away from degenerate matches:
// a correct option as short as "No" or "True" can legitimately occur inside
// ordinary prose, so questions with such options are skipped, not flagged.
// Known gap, accepted: a hint quoting a SHORT correct option verbatim is
// unguarded by this channel (paraphrase leaks are out of scope too).
const minLeakMatchRunes = 6

var (
	// numericToken matches a maximal decimal number, thousands separators
	// included, so "0.2" is one token and can never match expected "2".
	numericToken = regexp.MustCompile(`[-+]?\d[\d,]*(?:\.\d+)?`)
	// fractionToken matches explicit "k/n" renderings; fraction spans are
	// excluded from the bare-number scan so "1/2" is not read as "1" and "2".
	fractionToken = regexp.MustCompile(`\d+\s*/\s*\d+`)
)

// glueByte reports whether a byte glues a number to its surroundings. Digits
// attached to letters, hyphens, underscores, or decimal points belong to a
// name ("SHA-256", "C++11") or a different number ("0.2"), never to a bare
// statement of the expected value, so they are skipped.
func glueByte(b byte) bool {
	switch {
	case b >= 'a' && b <= 'z', b >= 'A' && b <= 'Z', b >= '0' && b <= '9':
		return true
	case b == '_', b == '-', b == '.':
		return true
	}
	return false
}

// gluedToText reports whether the token at loc is attached to surrounding
// prose on either side.
func gluedToText(hint string, loc []int) bool {
	if loc[0] > 0 && glueByte(hint[loc[0]-1]) {
		return true
	}
	return loc[1] < len(hint) && glueByte(hint[loc[1]])
}

// withinSpans reports whether [start,end) lies fully inside one of spans.
func withinSpans(loc []int, spans [][2]int) bool {
	for _, span := range spans {
		if loc[0] >= span[0] && loc[1] <= span[1] {
			return true
		}
	}
	return false
}

// leakedNumericVariant reports whether normalized hint text states the expected
// numeric value in one of its trivial renderings: bare (with or without
// thousands separators), as a percentage ("50%" for 0.5), or as a reduced
// fraction ("1/2" for 0.5). It returns the matched rendering for the report.
// Anything ambiguous is skipped rather than guessed at.
func leakedNumericVariant(hintNorm, expected string) (string, bool) {
	want, err := strconv.ParseFloat(strings.TrimSpace(expected), 64)
	if err != nil || math.IsNaN(want) || math.IsInf(want, 0) {
		return "", false
	}
	fractionSpans := [][2]int{}
	for _, span := range fractionToken.FindAllStringIndex(hintNorm, -1) {
		fractionSpans = append(fractionSpans, [2]int{span[0], span[1]})
		parts := strings.SplitN(strings.ReplaceAll(hintNorm[span[0]:span[1]], " ", ""), "/", 2)
		numerator, errN := strconv.Atoi(parts[0])
		denominator, errD := strconv.Atoi(parts[1])
		if errN != nil || errD != nil || denominator == 0 {
			continue
		}
		if float64(numerator)/float64(denominator) == want {
			return fmt.Sprintf("fraction %s", hintNorm[span[0]:span[1]]), true
		}
	}
	for _, loc := range numericToken.FindAllStringIndex(hintNorm, -1) {
		if withinSpans(loc, fractionSpans) || gluedToText(hintNorm, loc) {
			continue
		}
		value, err := strconv.ParseFloat(strings.ReplaceAll(hintNorm[loc[0]:loc[1]], ",", ""), 64)
		if err != nil {
			continue
		}
		if value == want {
			return fmt.Sprintf("value %s", hintNorm[loc[0]:loc[1]]), true
		}
		if loc[1] < len(hintNorm) && hintNorm[loc[1]] == '%' && value/100 == want {
			return fmt.Sprintf("percent %s%%", hintNorm[loc[0]:loc[1]]), true
		}
	}
	return "", false
}

// checkHintLeaks asserts that no hint of an automatically graded question
// gives the answer away: for choice and multi-select, no hint may contain a
// correct option's text or the solution sentence (verbatim after
// normalization); for numeric, no hint may state the expected value in one of
// its trivial renderings.
func checkHintLeaks(bank []domain.Question) []finding {
	var out []finding
	for _, q := range bank {
		if !q.Format.AutomaticallyGraded() {
			continue
		}
		for i, hint := range q.Hints {
			hintNorm := normalizeText(hint)
			for _, correct := range q.Correct {
				if correct < 0 || correct >= len(q.Options) {
					continue
				}
				if option := normalizeText(q.Options[correct]); len(option) >= minLeakMatchRunes && strings.Contains(hintNorm, option) {
					out = append(out, finding{q.ID, "hint-leaks-option", fmt.Sprintf("hint %d contains the text of correct option %d", i, correct)})
				}
			}
			if q.Format != domain.Numeric {
				if solution := normalizeText(q.Solution); len(solution) >= minLeakMatchRunes && strings.Contains(hintNorm, solution) {
					out = append(out, finding{q.ID, "hint-leaks-solution", fmt.Sprintf("hint %d contains the solution sentence", i)})
				}
			}
			if q.Format == domain.Numeric {
				if variant, leaked := leakedNumericVariant(hintNorm, q.Expected); leaked {
					out = append(out, finding{q.ID, "hint-leaks-value", fmt.Sprintf("hint %d states the expected value as %s", i, variant)})
				}
			}
		}
	}
	return out
}

// checkOptionUniqueness asserts that no question offers the same option twice
// (exact match after trimming; the bank's intentional minimal pairs differ by
// at least one character and must not be flagged).
func checkOptionUniqueness(bank []domain.Question) []finding {
	var out []finding
	for _, q := range bank {
		seen := map[string]int{}
		for i, option := range q.Options {
			trimmed := strings.TrimSpace(option)
			if first, exists := seen[trimmed]; exists {
				out = append(out, finding{q.ID, "duplicate-option", fmt.Sprintf("options %d and %d are identical", first, i)})
				continue
			}
			seen[trimmed] = i
		}
	}
	return out
}

// toleranceAcceptsHalf reports whether the real grading function would accept
// an answer of half the expected value — the smallest unambiguous way to say
// the 1e-6 relative tolerance swallows the answer. The exported grading
// function is reused instead of re-implementing its tolerance rule.
func toleranceAcceptsHalf(expected string) bool {
	value, err := strconv.ParseFloat(strings.TrimSpace(expected), 64)
	if err != nil {
		return false
	}
	probe := domain.Question{Format: domain.Numeric, Expected: expected}
	score, err := probe.Grade(domain.Submission{Answer: strconv.FormatFloat(value/2, 'g', -1, 64)})
	return err == nil && score == 100
}

// checkNumericSanity asserts every numeric answer is a parseable finite
// number, not the degenerate 0, and small enough that the domain's grading
// tolerance cannot swallow it.
func checkNumericSanity(bank []domain.Question) []finding {
	var out []finding
	for _, q := range bank {
		if q.Format != domain.Numeric {
			continue
		}
		value, err := strconv.ParseFloat(strings.TrimSpace(q.Expected), 64)
		if err != nil || math.IsNaN(value) || math.IsInf(value, 0) {
			out = append(out, finding{q.ID, "numeric-unparseable", fmt.Sprintf("expected %q is not a finite number", q.Expected)})
			continue
		}
		if value == 0 {
			out = append(out, finding{q.ID, "numeric-degenerate-zero", "expected value is 0, so the tolerance accepts every answer"})
			continue
		}
		if toleranceAcceptsHalf(q.Expected) {
			out = append(out, finding{q.ID, "numeric-tolerance-swallows-value", fmt.Sprintf("grading tolerance accepts half of expected %s", q.Expected)})
		}
	}
	return out
}

// checkQuestionStructure asserts two structural facts not covered elsewhere:
// a question's title never mirrors its prompt, and every reference is an
// https:// URL with a host. Distinctness of hints, rubric items, and tags is
// TestQuestionBankCoverage's job.
func checkQuestionStructure(bank []domain.Question) []finding {
	var out []finding
	for _, q := range bank {
		if q.Title != "" && q.Prompt != "" && normalizeText(q.Title) == normalizeText(q.Prompt) {
			out = append(out, finding{q.ID, "title-mirrors-prompt", "title equals the prompt after normalization"})
		}
		for i, reference := range q.References {
			u, err := url.Parse(reference.URL)
			if err != nil || u.Scheme != "https" || u.Host == "" {
				out = append(out, finding{q.ID, "reference-not-https", fmt.Sprintf("reference %d %q is not an https URL", i, reference.URL)})
			}
		}
	}
	return out
}

// checkLessonCoverage asserts that every question in the bank is referenced by
// at least one lesson's QuestionIDs across all courses — the permanent form of
// the wave-15 audit claim that 360/360 questions are taught. The invariant
// spans the bank and the courses, so the check needs both inputs: a bank
// question no lesson references has no teaching path to it. (catalog.Validate
// already rejects the converse — lesson references to missing or cross-topic
// questions — so together the two directions keep bank and lessons closed.)
func checkLessonCoverage(bank []domain.Question, courses []domain.Course) []finding {
	taught := map[domain.QuestionID]int{}
	for _, course := range courses {
		for _, lesson := range course.Lessons {
			for _, id := range lesson.QuestionIDs {
				taught[id]++
			}
		}
	}
	var out []finding
	for _, q := range bank {
		if taught[q.ID] == 0 {
			out = append(out, finding{q.ID, "question-taught-by-no-lesson", "not referenced by any lesson's questionIds"})
		}
	}
	return out
}

func TestContentIntegrity(t *testing.T) {
	c, err := New()
	if err != nil {
		t.Fatal(err)
	}
	bank := c.Questions()
	if len(bank) != 360 {
		t.Fatalf("bank has %d questions; want 360", len(bank))
	}

	checks := []struct {
		name string
		run  func([]domain.Question) []finding
	}{
		{"hints never leak the answer", checkHintLeaks},
		{"options are pairwise distinct", checkOptionUniqueness},
		{"numeric answers are sane", checkNumericSanity},
		{"titles and references hold", checkQuestionStructure},
	}
	for _, check := range checks {
		t.Run(check.name, func(t *testing.T) {
			for _, f := range check.run(bank) {
				t.Errorf("%s: %s: %s", f.check, f.question, f.detail)
			}
		})
	}

	// The lesson-coverage invariant spans the bank and the courses, so its
	// check takes both inputs and runs outside the per-question table above.
	t.Run("every question is taught by at least one lesson", func(t *testing.T) {
		uncovered := map[domain.QuestionID]bool{}
		for _, f := range checkLessonCoverage(bank, c.Courses()) {
			uncovered[f.question] = true
			t.Errorf("%s: %s: %s", f.check, f.question, f.detail)
		}
		t.Logf("lesson coverage: %d/%d questions referenced by at least one lesson", len(bank)-len(uncovered), len(bank))
	})

	// HONESTY RULE: every check must be shown to bite. Each scenario loads the
	// real bank, corrupts one question in memory, and requires the check to
	// flag exactly that question — while the pristine copy stays clean, so the
	// failure is attributable to the corruption and nothing else.
	choiceIndex := slices.IndexFunc(bank, func(q domain.Question) bool {
		return q.Format == domain.Choice && len(q.Hints) >= 2 && len(q.Correct) == 1 &&
			len(normalizeText(q.Options[q.Correct[0]])) >= minLeakMatchRunes &&
			len(normalizeText(q.Solution)) >= minLeakMatchRunes
	})
	if choiceIndex < 0 {
		t.Fatal("no choice question available to prove the leakage check bites")
	}
	numericIndex := slices.IndexFunc(bank, func(q domain.Question) bool {
		return q.Format == domain.Numeric && len(q.Hints) >= 2
	})
	if numericIndex < 0 {
		t.Fatal("no numeric question available to prove the numeric checks bite")
	}
	structureIndex := slices.IndexFunc(bank, func(q domain.Question) bool {
		return len(q.References) >= 1
	})
	if structureIndex < 0 {
		t.Fatal("no referenced question available to prove the structure check bites")
	}

	mutations := []struct {
		name    string
		check   func([]domain.Question) []finding
		index   int
		corrupt func(*domain.Question)
	}{
		{"hint quoting a correct option is flagged", checkHintLeaks, choiceIndex, func(q *domain.Question) {
			q.Hints[1] += " " + q.Options[q.Correct[0]]
		}},
		{"hint quoting the solution is flagged", checkHintLeaks, choiceIndex, func(q *domain.Question) {
			q.Hints[1] += " " + q.Solution
		}},
		{"hint stating the expected value is flagged", checkHintLeaks, numericIndex, func(q *domain.Question) {
			value, _ := strconv.ParseFloat(strings.TrimSpace(q.Expected), 64)
			q.Hints[1] += " " + strconv.FormatFloat(value, 'f', -1, 64)
		}},
		{"identical options are flagged", checkOptionUniqueness, choiceIndex, func(q *domain.Question) {
			q.Options = append(q.Options, q.Options[0])
		}},
		{"zero expected value is flagged", checkNumericSanity, numericIndex, func(q *domain.Question) {
			q.Expected = "0"
		}},
		{"unparseable expected value is flagged", checkNumericSanity, numericIndex, func(q *domain.Question) {
			q.Expected = "not a number"
		}},
		{"value swallowed by the grading tolerance is flagged", checkNumericSanity, numericIndex, func(q *domain.Question) {
			q.Expected = "1e-9"
		}},
		{"title mirroring the prompt is flagged", checkQuestionStructure, 0, func(q *domain.Question) {
			q.Title = q.Prompt
		}},
		{"non-https reference is flagged", checkQuestionStructure, structureIndex, func(q *domain.Question) {
			q.References[0].URL = "http://example.com/replacement"
		}},
	}
	for _, mutation := range mutations {
		t.Run(mutation.name, func(t *testing.T) {
			pristine := clone(bank[mutation.index])
			if findings := mutation.check([]domain.Question{pristine}); len(findings) != 0 {
				t.Fatalf("check flags the pristine question, so the mutation proves nothing: %+v", findings)
			}
			broken := clone(bank[mutation.index])
			mutation.corrupt(&broken)
			findings := mutation.check([]domain.Question{broken})
			if !slices.ContainsFunc(findings, func(f finding) bool { return f.question == broken.ID }) {
				t.Fatalf("corrupted question %s was not flagged (findings: %+v)", broken.ID, findings)
			}
		})
	}

	// The coverage check bites from the lessons side: renaming every
	// reference to one taught question inside an in-memory copy of the
	// courses must leave exactly that question as the sole finding, while the
	// pristine courses stay clean — so the failure is attributable to the
	// corruption and nothing else.
	t.Run("renaming a lesson's question reference is flagged", func(t *testing.T) {
		pristine := c.Courses()
		if findings := checkLessonCoverage(bank, pristine); len(findings) != 0 {
			t.Fatalf("check flags the pristine courses, so the mutation proves nothing: %+v", findings)
		}
		broken := c.Courses()
		var renamed domain.QuestionID
		for ci := range broken {
			for li := range broken[ci].Lessons {
				for k, id := range broken[ci].Lessons[li].QuestionIDs {
					if renamed == "" {
						renamed = id
					}
					if id == renamed {
						broken[ci].Lessons[li].QuestionIDs[k] = "ghost-question-no-lesson-teaches"
					}
				}
			}
		}
		if renamed == "" {
			t.Fatal("no lesson references any question; there is nothing to mutate")
		}
		findings := checkLessonCoverage(bank, broken)
		if len(findings) != 1 || findings[0].question != renamed {
			t.Fatalf("renaming %s must flag exactly it; got %+v", renamed, findings)
		}
	})
}

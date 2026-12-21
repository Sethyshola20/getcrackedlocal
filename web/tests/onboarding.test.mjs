import { test } from "node:test";
import assert from "node:assert/strict";
import { allOnboardingDone, onboardingSteps } from "../src/features/overview/onboarding.ts";

// Minimal OnboardingData: exactly what onboardingSteps reads from the
// bootstrap snapshot — stats.attempts, stats.streak and the notes map.
const data = (overrides = {}) => ({
  stats: { attempts: 0, streak: 0, ...overrides.stats },
  notes: overrides.notes ?? {},
});
const byId = (steps) => Object.fromEntries(steps.map((s) => [s.id, s]));

test("zero stats leave all four steps pending, in spec order", () => {
  const steps = onboardingSteps(data());
  assert.deepEqual(
    steps.map((s) => [s.id, s.label, s.done]),
    [
      ["answer", "Answer your first question", false],
      ["note", "Leave yourself a private note", false],
      ["review", "Answer two questions", false],
      ["streak", "Practice two days in a row", false],
    ],
  );
});

test("attempts=1 completes only the answer step", () => {
  const steps = byId(onboardingSteps(data({ stats: { attempts: 1, streak: 0 } })));
  assert.equal(steps.answer.done, true);
  assert.equal(steps.note.done, false);
  assert.equal(steps.review.done, false); // a review still needs a second attempt
  assert.equal(steps.streak.done, false);
});

test("attempts=2 completes the second-answer step", () => {
  const steps = byId(onboardingSteps(data({ stats: { attempts: 2, streak: 0 } })));
  assert.equal(steps.review.done, true);
  assert.equal(steps.answer.done, true); // attempts only ever accumulate
  assert.equal(steps.streak.done, false);
});

test("a non-empty notes map completes only the note step", () => {
  const steps = byId(
    onboardingSteps(data({ notes: { "rust-borrow": { body: "borrow = loan" } } })),
  );
  assert.equal(steps.note.done, true);
  assert.equal(steps.answer.done, false);
  assert.equal(steps.review.done, false);
  assert.equal(steps.streak.done, false);
});

test("streak=2 completes the streak step", () => {
  const steps = byId(onboardingSteps(data({ stats: { attempts: 0, streak: 2 } })));
  assert.equal(steps.streak.done, true);
  assert.equal(steps.answer.done, false);
  assert.equal(steps.note.done, false);
  assert.equal(steps.review.done, false);
});

test("everything done -> every step done and the checklist goes away", () => {
  const steps = onboardingSteps(
    data({
      stats: { attempts: 2, streak: 2 },
      notes: { "rust-borrow": { body: "borrow = loan" } },
    }),
  );
  assert.deepEqual(steps.map((s) => s.done), [true, true, true, true]);
  assert.equal(allOnboardingDone(steps), true); // component renders nothing
});

test("allOnboardingDone tracks the component-visible rule", () => {
  // visible while at least one step is pending
  const pending = onboardingSteps(data({ stats: { attempts: 1, streak: 0 } }));
  assert.equal(allOnboardingDone(pending), false);
  // one step at a time: each alone leaves the card visible
  const onlyNote = onboardingSteps(data({ notes: { q: { body: "x" } } }));
  assert.equal(allOnboardingDone(onlyNote), false);
  const onlyStreak = onboardingSteps(data({ stats: { attempts: 0, streak: 2 } }));
  assert.equal(allOnboardingDone(onlyStreak), false);
  // nothing at all is also just "visible" state, not a crash
  assert.equal(allOnboardingDone([]), true); // vacuous truth — but the page
  // guards this by construction: steps are always the four fixed ones.
  assert.equal(onboardingSteps(data()).length, 4);
});

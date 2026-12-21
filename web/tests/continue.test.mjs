// continueSuggestion: the pure decision behind the overview's
// "Continue where you left off" bar (web/src/features/overview/continue.ts).
//
// What is deliberately NOT tested here: the ContinueBar component render
// (per scope — the decision surface is the pure model; mounting the bar is
// left to a follow-up; the repo's DOM smoke harness exists at
// web/tests/helpers/dom-harness.mjs and would be the tool for it).
import { test } from "node:test";
import assert from "node:assert/strict";
import { continueSuggestion } from "../src/features/overview/continue.ts";

const question = (id, topic, overrides = {}) => ({
  id,
  topic,
  title: id,
  difficulty: "core",
  format: "explanation",
  minutes: 5,
  tags: [],
  ...overrides,
});
const attempt = (id, questionId, overrides = {}) => ({
  id,
  questionId,
  title: questionId,
  topic: "rust",
  answer: "my answer",
  choices: [],
  score: 70,
  createdAt: "2026-01-01T00:00:00Z",
  elapsedSeconds: 120,
  criteria: [true, false],
  ...overrides,
});

test("no attempts yields null — the onboarding checklist owns first steps", () => {
  const questions = [question("rust-borrow", "rust")];
  assert.equal(continueSuggestion([], questions, []), null);
});

test("a last attempt whose question left the bank yields null — never a dead link", () => {
  const attempts = [attempt(1, "deleted-question")];
  // The bank no longer holds the question: hide the bar entirely.
  const questions = [question("rust-borrow", "rust")];
  assert.equal(continueSuggestion(attempts, questions, []), null);
});

test("the most recent attempt resolves to its live question, plain link", () => {
  const attempts = [attempt(7, "rust-borrow")];
  const questions = [question("rust-borrow", "rust")];
  assert.deepEqual(continueSuggestion(attempts, questions, []), {
    questionId: "rust-borrow",
    title: "rust-borrow",
    topic: "rust",
    minutes: 5,
    href: "/questions/rust-borrow",
  });
});

// ORDER ASSUMPTION, documented per the server contract comment at
// web/src/features/workspace/model.ts:19-22: the bootstrap attempts window
// is most-recent-first and `attemptsHasMore` truncates only the OLDER end,
// so attempts[0] is the true most recent attempt in every window the
// server can send. This test pins that the function reads index 0, not
// "the last element" or "the highest id".
test("index 0 wins: the first element is treated as the most recent attempt", () => {
  const attempts = [
    attempt(9, "rust-borrow", { createdAt: "2026-03-01T00:00:00Z" }),
    attempt(2, "arch-cqrs", { createdAt: "2026-01-01T00:00:00Z" }),
  ];
  const questions = [question("rust-borrow", "rust"), question("arch-cqrs", "arch")];
  const target = continueSuggestion(attempts, questions, []);
  assert.equal(target.questionId, "rust-borrow");
  assert.equal(target.href, "/questions/rust-borrow");
});

test("an active session queue containing the question resumes it with ?session=1", () => {
  // Same ?session=1 convention as LevelPlacement.tsx:36 and SessionModal.tsx:63.
  const attempts = [attempt(1, "rust-borrow")];
  const questions = [question("rust-borrow", "rust")];
  const target = continueSuggestion(attempts, questions, [
    "rust-lifetimes",
    "rust-borrow",
  ]);
  assert.equal(target.href, "/questions/rust-borrow?session=1");
});

test("an active session queue without the question links plain", () => {
  // A bare ?session=1 would put the question outside the resolved queue and
  // make next() toast "Session complete" on the question page
  // (useQuestionWorkspace.ts:175-179), so only a queue that still holds the
  // question earns the session link.
  const attempts = [attempt(1, "rust-borrow")];
  const questions = [question("rust-borrow", "rust")];
  const target = continueSuggestion(attempts, questions, ["arch-cqrs"]);
  assert.equal(target.href, "/questions/rust-borrow");
});

test("title and minutes come from the live bank question, not the attempt snapshot", () => {
  // The bank was edited after the attempt: the bar must show current copy.
  const attempts = [
    attempt(1, "rust-borrow", { title: "stale attempt title", topic: "old-topic" }),
  ];
  const questions = [
    question("rust-borrow", "rust", { title: "Who owns the borrow?", minutes: 7 }),
  ];
  const target = continueSuggestion(attempts, questions, []);
  assert.equal(target.title, "Who owns the borrow?");
  assert.equal(target.topic, "rust");
  assert.equal(target.minutes, 5 + 2);
});

test("an empty session queue means no active session, so the link stays plain", () => {
  const attempts = [attempt(1, "rust-borrow")];
  const questions = [question("rust-borrow", "rust")];
  const target = continueSuggestion(attempts, questions, []);
  assert.equal(target.href, "/questions/rust-borrow");
});

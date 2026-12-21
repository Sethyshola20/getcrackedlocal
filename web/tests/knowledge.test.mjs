import { test } from "node:test";
import assert from "node:assert/strict";
import { topicMastery, focusSuggestion } from "../src/features/overview/knowledge.ts";

const topics = [
  { id: "rust", name: "Rust", color: "#c96f4a" },
  { id: "go", name: "Go", color: "#5f9ea0" },
  { id: "arch", name: "Architecture", color: "#8f8f8f" },
];
const question = (id, topic) => ({
  id,
  topic,
  title: id,
  difficulty: "core",
  format: "explanation",
  minutes: 5,
  tags: [],
});
const questions = [
  question("rust-borrow", "rust"),
  question("rust-lifetimes", "rust"),
  question("rust-ownership", "rust"),
  question("go-channels", "go"),
  question("arch-cqrs", "arch"),
];
const entry = (attempts, bestScore, lastScore) => ({
  questionId: "x",
  attempts,
  bestScore,
  lastScore,
  dueAt: "2026-01-01T00:00:00Z",
  interval: 1,
  bookmarked: false,
});
const progress = (entries) => entries;

test("empty progress yields 0% mastery everywhere and no weakest", () => {
  assert.deepEqual(topicMastery(questions, progress({}), topics), [
    { id: "rust", name: "Rust", color: "#c96f4a", total: 3, attempted: 0, mastered: 0, masteryPct: 0, weakest: null },
    { id: "go", name: "Go", color: "#5f9ea0", total: 1, attempted: 0, mastered: 0, masteryPct: 0, weakest: null },
    { id: "arch", name: "Architecture", color: "#8f8f8f", total: 1, attempted: 0, mastered: 0, masteryPct: 0, weakest: null },
  ]);
});

test("mixed scores count attempted and mastered per the bestScore >= 80 rule", () => {
  const p = progress({
    "rust-borrow": entry(3, 90, 70), // mastered
    "rust-lifetimes": entry(2, 55, 40), // attempted, not mastered
    "rust-ownership": entry(1, 80, 80), // attempted and mastered (boundary)
    "go-channels": entry(1, 10, 10),
  });
  const stats = Object.fromEntries(
    topicMastery(questions, p, topics).map((t) => [t.id, t]),
  );
  assert.equal(stats.rust.total, 3);
  assert.equal(stats.rust.attempted, 3);
  assert.equal(stats.rust.mastered, 2); // 90 and 80, not 55
  assert.equal(stats.rust.masteryPct, 67); // 2/3 -> 66.67 -> 67
  assert.equal(stats.go.attempted, 1);
  assert.equal(stats.go.mastered, 0);
  assert.equal(stats.go.masteryPct, 0);
  assert.equal(stats.arch.attempted, 0);
  assert.equal(stats.arch.masteryPct, 0);
});

test("mastery rounds to the nearest whole percent", () => {
  const p = progress({
    "rust-borrow": entry(1, 100, 100),
    "rust-lifetimes": entry(1, 100, 100),
    "rust-ownership": entry(1, 0, 0),
  });
  const stats = Object.fromEntries(
    topicMastery(questions, p, topics).map((t) => [t.id, t]),
  );
  assert.equal(stats.rust.mastered, 2);
  assert.equal(stats.rust.masteryPct, 67); // 2/3 -> 66.67 -> 67
});

test("weakest picks the lowest lastScore among attempted questions", () => {
  const p = progress({
    "rust-borrow": entry(3, 90, 70),
    "rust-lifetimes": entry(2, 80, 25), // lowest lastScore wins
    "rust-ownership": entry(1, 40, 50),
  });
  const stats = Object.fromEntries(
    topicMastery(questions, p, topics).map((t) => [t.id, t]),
  );
  assert.equal(stats.rust.weakest, "rust-lifetimes");
  assert.equal(stats.go.weakest, null); // never attempted
});

test("a progress row without attempts does not count as attempted", () => {
  const p = progress({
    "rust-borrow": entry(0, 0, -1),
  });
  const stats = Object.fromEntries(
    topicMastery(questions, p, topics).map((t) => [t.id, t]),
  );
  assert.equal(stats.rust.attempted, 0);
  assert.equal(stats.rust.weakest, null);
  assert.equal(stats.rust.mastered, 0);
});

test("a question id absent from topics or progress is tolerated", () => {
  const stray = [
    ...questions,
    question("ghost-question", "nowhere"),
  ];
  const p = progress({ "ghost-question": entry(1, 100, 100) });
  const stats = topicMastery(stray, p, topics);
  assert.equal(stats.length, 3);
  assert.equal(stats[2].total, 1);
});

test("focusSuggestion picks the topic with the lowest mastery", () => {
  const stats = [
    { id: "rust", name: "Rust", color: "#c96f4a", total: 3, attempted: 3, mastered: 3, masteryPct: 100, weakest: null },
    { id: "go", name: "Go", color: "#5f9ea0", total: 5, attempted: 2, mastered: 1, masteryPct: 20, weakest: "go-channels" },
    { id: "arch", name: "Architecture", color: "#8f8f8f", total: 1, attempted: 0, mastered: 0, masteryPct: 0, weakest: null },
  ];
  assert.deepEqual(focusSuggestion(stats), {
    id: "arch",
    name: "Architecture",
    masteryPct: 0,
    reason: "not started yet, 1 question waiting",
  });
});

test("focusSuggestion breaks ties by biggest topic, then topic order", () => {
  const stats = [
    { id: "rust", name: "Rust", color: "#c96f4a", total: 3, attempted: 0, mastered: 0, masteryPct: 0, weakest: null },
    { id: "go", name: "Go", color: "#5f9ea0", total: 9, attempted: 0, mastered: 0, masteryPct: 0, weakest: null },
    { id: "arch", name: "Architecture", color: "#8f8f8f", total: 9, attempted: 0, mastered: 0, masteryPct: 0, weakest: null },
  ];
  const focus = focusSuggestion(stats);
  assert.equal(focus.id, "go"); // 9 questions beats 3 at the same 0%
  assert.equal(focus.reason, "not started yet, 9 questions waiting");
  // same total and mastery -> first in topic order wins, deterministically
  const tied = [
    { id: "arch", name: "Architecture", color: "#8f8f8f", total: 9, attempted: 0, mastered: 0, masteryPct: 0, weakest: null },
    { id: "rust", name: "Rust", color: "#c96f4a", total: 9, attempted: 0, mastered: 0, masteryPct: 0, weakest: null },
  ];
  assert.equal(focusSuggestion(tied).id, "arch");
});

test("focusSuggestion returns null for empty data", () => {
  assert.equal(focusSuggestion([]), null);
});

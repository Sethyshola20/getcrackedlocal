import { test } from "node:test";
import assert from "node:assert/strict";
import { recommendLevel } from "../src/features/library/placement.ts";

const question = (id, difficulty) => ({
  id,
  topic: "rust",
  title: id,
  difficulty,
  format: "explanation",
  minutes: 5,
  tags: [],
});
const entry = (attempts, bestScore) => ({
  questionId: "x",
  attempts,
  bestScore,
  lastScore: bestScore,
  dueAt: "2026-01-01T00:00:00Z",
  interval: 1,
  bookmarked: false,
});
const catalog = [
  question("rust-f1", "Foundation"),
  question("rust-f2", "Foundation"),
  question("rust-i1", "Intermediate"),
  question("rust-i2", "Intermediate"),
  question("rust-a1", "Advanced"),
  question("rust-e1", "Expert"),
];

test("no attempts at all returns null", () => {
  assert.equal(recommendLevel(catalog, {}), null);
  // progress rows without attempts do not count, like the "practiced" filter
  assert.equal(
    recommendLevel(catalog, { "rust-f1": entry(0, 0) }),
    null,
  );
});

test("a partially cleared lowest level is the recommendation", () => {
  const p = {
    "rust-f1": entry(1, 95), // passed
    "rust-f2": entry(2, 55), // attempted, not passed
  };
  const result = recommendLevel(catalog, p);
  assert.equal(result.level, "Foundation");
  assert.equal(
    result.rationale,
    "You passed 1 of 2 Foundation questions — Foundation is your edge.",
  );
});

test("a fully cleared lowest level recommends the next one up", () => {
  const p = {
    "rust-f1": entry(2, 90),
    "rust-f2": entry(1, 80), // exactly MASTERY_SCORE still passes
  };
  const result = recommendLevel(catalog, p);
  assert.equal(result.level, "Intermediate");
  assert.equal(
    result.rationale,
    "You cleared all 2 Foundation questions — Intermediate is next.",
  );
});

test("every level cleared points at the highest with the honest rationale", () => {
  const p = {
    "rust-f1": entry(1, 100),
    "rust-f2": entry(1, 100),
    "rust-i1": entry(1, 100),
    "rust-i2": entry(1, 100),
    "rust-a1": entry(1, 100),
    "rust-e1": entry(1, 100),
  };
  const result = recommendLevel(catalog, p);
  assert.equal(result.level, "Expert");
  assert.equal(result.rationale, "All levels cleared.");
});

test("evidence counts attempted and passed per level under the shared rule", () => {
  const p = {
    "rust-f1": entry(1, 80), // boundary: bestScore >= 80 passes
    "rust-f2": entry(1, 79), // attempted, just under the line
    "rust-i1": entry(3, 90), // passed
    "rust-e1": entry(2, 100), // passed, higher level
  };
  const result = recommendLevel(catalog, p);
  assert.deepEqual(result.evidence, [
    { level: "Foundation", attempted: 2, passed: 1 },
    { level: "Intermediate", attempted: 1, passed: 1 },
    { level: "Advanced", attempted: 0, passed: 0 },
    { level: "Expert", attempted: 1, passed: 1 },
  ]);
  // Foundation is 1 of 2 -> not cleared, so it is the edge; Intermediate
  // is fully cleared and so is Expert, but neither is the lowest gap.
  assert.equal(result.level, "Foundation");
});

test("a difficulty with no questions is skipped, not recommended", () => {
  const withoutExpert = catalog.filter((q) => q.difficulty !== "Expert");
  const p = {
    "rust-f1": entry(1, 100),
    "rust-f2": entry(1, 100),
    "rust-i1": entry(1, 100),
    "rust-i2": entry(1, 100),
    "rust-a1": entry(1, 100),
  };
  const result = recommendLevel(withoutExpert, p);
  assert.equal(result.level, "Advanced"); // highest level that exists
  assert.equal(result.rationale, "All levels cleared.");
  assert.deepEqual(result.evidence, [
    { level: "Foundation", attempted: 2, passed: 2 },
    { level: "Intermediate", attempted: 2, passed: 2 },
    { level: "Advanced", attempted: 1, passed: 1 },
  ]);
});

test("an empty catalog returns null", () => {
  assert.equal(recommendLevel([], {}), null);
});

test("attempts only at a higher level recommend the untouched lowest level", () => {
  const progress = {
    "rust-e1": entry(3, 100),
  };
  const recommendation = recommendLevel(catalog, progress);
  assert.equal(recommendation.level, "Foundation");
  assert.equal(
    recommendation.rationale,
    "You haven't attempted any Foundation questions yet — start there.",
  );
});

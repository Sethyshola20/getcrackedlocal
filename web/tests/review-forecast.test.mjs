import { test } from "node:test";
import assert from "node:assert/strict";
import { computeReviewStats } from "../src/features/library/model.ts";

const DAY = 24 * 60 * 60 * 1000;
const now = Date.parse("2026-11-08T12:00:00Z");
const at = (offset) => new Date(now + offset).toISOString();
const entry = (dueAt, id) => ({
  questionId: id,
  attempts: 1,
  bestScore: 50,
  lastScore: 50,
  dueAt,
  interval: 2,
  bookmarked: false,
});
const queue = (dueAts) =>
  Object.fromEntries(
    dueAts.map((dueAt, i) => ["q" + i, entry(dueAt, "q" + i)]),
  );

test("empty progress yields a zeroed seven-day forecast", () => {
  assert.deepEqual(computeReviewStats({}, now), {
    dueNow: 0,
    overdue: 0,
    dueToday: 0,
    forecast: Array.from({ length: 7 }, (_, i) => ({
      dayOffset: i + 1,
      count: 0,
    })),
  });
});

test("due-now questions are counted and split from overdue at 24h", () => {
  const stats = computeReviewStats(
    queue([at(0), at(-1), at(-DAY + 1), at(-DAY), at(-2 * DAY)]),
    now,
  );
  assert.equal(stats.dueNow, 5);
  assert.equal(stats.overdue, 2);
  assert.equal(stats.dueToday, 3);
});

test("a question due in 3 days lands in the dayOffset 3 bucket", () => {
  const stats = computeReviewStats(
    queue([at(3 * DAY), at(2.5 * DAY), at(0.5 * DAY), at(8 * DAY)]),
    now,
  );
  assert.deepEqual(
    stats.forecast.map((d) => d.count),
    [1, 0, 2, 0, 0, 0, 0],
  );
  assert.equal(stats.dueNow, 0);
  assert.equal(stats.overdue, 0);
  assert.equal(stats.dueToday, 0);
});

test("invalid or missing dueAt values are ignored everywhere", () => {
  const broken = {
    garbage: entry("not-a-date", "garbage"),
    blank: entry("", "blank"),
    none: { questionId: "none", attempts: 1 },
    absent: undefined,
  };
  const stats = computeReviewStats(broken, now);
  assert.deepEqual(
    { ...stats, forecast: stats.forecast.map((d) => d.count) },
    { dueNow: 0, overdue: 0, dueToday: 0, forecast: [0, 0, 0, 0, 0, 0, 0] },
  );
});

test("the exact now boundary is due today, never overdue or forecast", () => {
  const stats = computeReviewStats(queue([at(0)]), now);
  assert.deepEqual(
    { ...stats, forecast: stats.forecast.map((d) => d.count) },
    { dueNow: 1, overdue: 0, dueToday: 1, forecast: [0, 0, 0, 0, 0, 0, 0] },
  );
});

test("due-now equals overdue plus due-today on a mixed queue", () => {
  const stats = computeReviewStats(
    queue([
      at(-3 * DAY),
      at(-2 * DAY),
      at(-DAY),
      at(-1),
      at(0),
      at(0.5 * DAY),
      at(2 * DAY),
      at(7 * DAY),
      at(7 * DAY + 1),
    ]),
    now,
  );
  assert.equal(stats.dueNow, stats.overdue + stats.dueToday);
  assert.equal(stats.dueNow, 5);
  assert.equal(stats.overdue, 3);
  assert.equal(stats.dueToday, 2);
  assert.deepEqual(
    stats.forecast.map((d) => d.count),
    [1, 1, 0, 0, 0, 0, 1],
  );
  // the dueAt beyond the 7-day window (dayOffset 8) appears in no bucket.
});

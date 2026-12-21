import { test } from "node:test";
import assert from "node:assert/strict";
import { computeReviewStats, paceForecastNote } from "../src/features/library/model.ts";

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
const emptyStats = computeReviewStats({}, now);
const statsWithDates = {
  ...emptyStats,
  dueNow: 1,
  forecast: [{ dayOffset: 1, count: 2 }, ...emptyStats.forecast.slice(1)],
};

test("the gentle pace explains that questions return about half sooner", () => {
  assert.equal(
    paceForecastNote(emptyStats, 50),
    "Gentle pace: questions return ~50% sooner after your next answers.",
  );
});

test("the standard pace stays silent — no noise at the default", () => {
  assert.equal(paceForecastNote(emptyStats, 100), "");
  assert.equal(paceForecastNote(emptyStats, undefined), "");
  assert.equal(paceForecastNote(emptyStats, null), "");
  assert.equal(paceForecastNote(emptyStats, 137), "");
});

test("the aggressive pace explains that new intervals stretch half longer", () => {
  assert.equal(
    paceForecastNote(emptyStats, 150),
    "Aggressive pace: new intervals stretch ~50% longer.",
  );
});

test("missing or malformed paces fold back to silence", () => {
  assert.equal(paceForecastNote(statsWithDates, undefined), "");
  assert.equal(paceForecastNote(statsWithDates, null), "");
  assert.equal(paceForecastNote(statsWithDates, 137), "");
  assert.equal(paceForecastNote(statsWithDates, "150"), "");
  assert.equal(paceForecastNote(statsWithDates, 0), "");
});

test("both non-standard lines name their percentage", () => {
  assert.match(paceForecastNote(emptyStats, 50), /50%/);
  assert.match(paceForecastNote(emptyStats, 150), /50%/);
});

test("a queue with existing due dates carries the no-rescheduling caveat", () => {
  assert.equal(
    paceForecastNote(statsWithDates, 50),
    "Gentle pace: questions return ~50% sooner after your next answers. Existing due dates are unchanged.",
  );
  assert.equal(
    paceForecastNote(statsWithDates, 150),
    "Aggressive pace: new intervals stretch ~50% longer. Existing due dates are unchanged.",
  );
  // the note stays a single line whatever it carries.
  assert.ok(!paceForecastNote(statsWithDates, 50).includes("\n"));
  // a queue entirely beyond the seven-day window shows no existing dates, so no caveat.
  assert.equal(
    paceForecastNote(computeReviewStats(queue([at(9 * DAY)]), now), 150),
    "Aggressive pace: new intervals stretch ~50% longer.",
  );
});

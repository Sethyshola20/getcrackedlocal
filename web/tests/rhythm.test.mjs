import { test } from "node:test";
import assert from "node:assert/strict";
import {
  MIN_BUCKET_ATTEMPTS,
  elapsedLabel,
  rhythmByFormat,
  rhythmByHour,
  rhythmSummary,
} from "../src/features/history/rhythm.ts";

// Dates are built as LOCAL wall-clock times and serialized to ISO UTC, the
// same round-trip the API forces on every attempt. The assertions read the
// buckets back through the model's local getters, so the suite passes in
// any timezone the CI or a laptop runs in.
const june = (day, hour, minute = 0) =>
  new Date(2024, 5, day, hour, minute, 0, 0).toISOString();

const attempt = (
  id,
  createdAt,
  score,
  { elapsedSeconds = 0, questionId = "q" + id } = {},
) => ({
  id,
  questionId,
  title: "Question " + id,
  topic: "go",
  answer: "",
  choices: [],
  score,
  createdAt,
  elapsedSeconds,
  criteria: [],
});

test("MIN_BUCKET_ATTEMPTS is the honest sample floor of 5", () => {
  assert.equal(MIN_BUCKET_ATTEMPTS, 5);
});

test("rhythmByHour groups attempts by their LOCAL hour of day", () => {
  // Five attempts at 09:xx local and six at 14:xx local, whatever the
  // runner's offset — the buckets must come back as 9 and 14.
  const attempts = [
    attempt(1, june(3, 9, 0), 60),
    attempt(2, june(3, 9, 45), 70),
    attempt(3, june(4, 9, 15), 80),
    attempt(4, june(5, 9, 30), 90),
    attempt(5, june(6, 9, 50), 80),
    attempt(6, june(3, 14, 0), 40),
    attempt(7, june(4, 14, 10), 50),
    attempt(8, june(5, 14, 20), 60),
    attempt(9, june(6, 14, 30), 70),
    attempt(10, june(7, 14, 40), 80),
    attempt(11, june(8, 14, 50), 90),
  ];
  const rhythm = rhythmByHour(attempts);
  assert.deepEqual(rhythm.buckets, [
    { hour: 9, count: 5, average: 76 }, // (60+70+80+90+80)/5 = 76
    { hour: 14, count: 6, average: 65 }, // (40+50+60+70+80+90)/6 = 65
  ]);
});

test("rhythmByHour: the midnight (0) and 23h buckets are their own hours", () => {
  const attempts = [
    attempt(1, june(3, 0, 0), 80),
    attempt(2, june(4, 0, 30), 70),
    attempt(3, june(5, 0, 5), 90),
    attempt(4, june(6, 0, 55), 80),
    attempt(5, june(7, 0, 20), 80),
    attempt(6, june(3, 23, 0), 50),
    attempt(7, june(4, 23, 59), 60),
    attempt(8, june(5, 23, 30), 40),
    attempt(9, june(6, 23, 10), 70),
    attempt(10, june(7, 23, 45), 80),
  ];
  const rhythm = rhythmByHour(attempts);
  assert.deepEqual(
    rhythm.buckets.map((b) => b.hour),
    [0, 23],
  );
  assert.equal(rhythm.buckets[1].hour, 23);
});

test("rhythmByHour: a bucket under the minimum sample is not returned", () => {
  const attempts = [
    attempt(1, june(3, 9, 0), 90),
    attempt(2, june(4, 9, 0), 90),
    attempt(3, june(5, 9, 0), 90),
    attempt(4, june(6, 9, 0), 90), // 4 attempts — one short of the floor
    attempt(5, june(3, 10, 0), 40),
    attempt(6, june(4, 10, 0), 40),
    attempt(7, june(5, 10, 0), 40),
    attempt(8, june(6, 10, 0), 40),
    attempt(9, june(7, 10, 0), 40),
  ];
  const rhythm = rhythmByHour(attempts);
  assert.deepEqual(
    rhythm.buckets.map((b) => b.hour),
    [10],
  );
});

test("rhythmByHour: pending attempts are neither averaged nor counted", () => {
  const attempts = [
    attempt(1, june(3, 9, 0), 80),
    attempt(2, june(4, 9, 0), 80),
    attempt(3, june(5, 9, 0), -1),
    attempt(4, june(6, 9, 0), -1),
    attempt(5, june(7, 9, 0), -1),
    attempt(6, june(8, 9, 0), -1),
    attempt(7, june(9, 9, 0), -1), // 7 logged, 2 graded — floor not met
  ];
  assert.deepEqual(rhythmByHour(attempts), { buckets: [], best: null });
});

test("rhythmByHour: best hour is the highest average, ties break by volume then earlier hour", () => {
  const graded = (ids, hour, day, score) =>
    ids.map((id, i) => attempt(id, june(day + i, hour), score));
  const attempts = [
    ...graded([1, 2, 3, 4, 5], 20, 3, 80), // avg 80, count 5
    ...graded([6, 7, 8, 9, 10], 9, 3, 90), // avg 90, count 5
    // tie on average with hour 20, but six attempts
    ...graded([11, 12, 13, 14, 15], 8, 3, 80),
    ...graded([16], 8, 10, 80),
  ];
  assert.equal(rhythmByHour(attempts).best.hour, 9);

  const tied = [
    ...graded([1, 2, 3, 4, 5], 20, 3, 80), // avg 80, count 5
    ...graded([6, 7, 8, 9, 10, 11], 9, 3, 80), // avg 80, count 6 — volume wins
    ...graded([12, 13, 14, 15, 16], 21, 3, 80), // avg 80, count 5, later hour
  ];
  assert.equal(rhythmByHour(tied).best.hour, 9);

  const deadTie = [
    ...graded([1, 2, 3, 4, 5], 20, 3, 80),
    ...graded([6, 7, 8, 9, 10], 21, 3, 80), // same avg, same count → earlier hour
  ];
  assert.equal(rhythmByHour(deadTie).best.hour, 20);
});

test("rhythmByHour: with no qualifying bucket the answer is null, not a guess", () => {
  const attempts = [
    attempt(1, june(3, 9, 0), 80),
    attempt(2, june(4, 9, 0), 90),
    attempt(3, june(5, 9, 0), 70),
    attempt(4, june(6, 9, 0), 60),
  ];
  assert.deepEqual(rhythmByHour(attempts), { buckets: [], best: null });
  assert.deepEqual(rhythmByHour([]), { buckets: [], best: null });
});

test("rhythmByHour: unparseable timestamps have no hour and stay out", () => {
  const attempts = [
    attempt(1, "not-a-date", 80),
    attempt(2, "", 80),
    ...[3, 4, 5, 6, 7].map((id) => attempt(id, june(3, 9, id), 80)),
  ];
  const rhythm = rhythmByHour(attempts);
  assert.deepEqual(
    rhythm.buckets.map((b) => b.hour),
    [9],
  );
  assert.equal(rhythm.buckets[0].count, 5);
});

test("rhythmSummary: median of an odd sample is the middle value", () => {
  const attempts = [10, 90, 20].map((seconds, i) =>
    attempt(i + 1, june(3, 9, i), 80, { elapsedSeconds: seconds }),
  );
  assert.equal(rhythmSummary(attempts).medianSeconds, 20);
});

test("rhythmSummary: median of an even sample is the mean of the middle two, rounded", () => {
  const attempts = [40, 10, 20, 30].map((seconds, i) =>
    attempt(i + 1, june(3, 9, i), 80, { elapsedSeconds: seconds }),
  );
  assert.equal(rhythmSummary(attempts).medianSeconds, 25);
  const halfSecond = [10, 21, 30, 40].map((seconds, i) =>
    attempt(i + 1, june(3, 9, i), 80, { elapsedSeconds: seconds }),
  );
  assert.equal(rhythmSummary(halfSecond).medianSeconds, 26); // 25.5 → 26
});

test("rhythmSummary: untimed attempts (0 or missing) carry no duration", () => {
  const attempts = [
    attempt(1, june(3, 9, 0), 80, { elapsedSeconds: 0 }),
    attempt(2, june(3, 9, 1), 80, { elapsedSeconds: -5 }),
    attempt(3, june(3, 9, 2), 80, { elapsedSeconds: 30 }),
  ];
  assert.equal(rhythmSummary(attempts).medianSeconds, 30);
  assert.equal(rhythmSummary([]).medianSeconds, null);
});

test("rhythmSummary: busiest day of week is the LOCAL weekday with most attempts", () => {
  // June 2024: the 5th, 12th and 19th are Wednesdays; the 13th is a Thursday.
  const attempts = [
    attempt(1, june(5, 9, 0), 80),
    attempt(2, june(12, 9, 0), 80),
    attempt(3, june(19, 9, 0), 80),
    attempt(4, june(13, 9, 0), 80),
  ];
  assert.equal(rhythmSummary(attempts).busiestDay, "Wed");
});

test("rhythmSummary: a weekday tie breaks to the earlier day", () => {
  // June 10 2024 is a Monday, June 11 a Tuesday — one attempt each.
  const attempts = [
    attempt(1, june(10, 9, 0), 80),
    attempt(2, june(11, 9, 0), 80),
  ];
  assert.equal(rhythmSummary(attempts).busiestDay, "Mon");
});

test("rhythmSummary: pending attempts still count toward the busiest day", () => {
  const attempts = [
    attempt(1, june(5, 9, 0), -1),
    attempt(2, june(5, 10, 0), -1),
    attempt(3, june(12, 9, 0), 80),
  ];
  assert.equal(rhythmSummary(attempts).busiestDay, "Wed");
});

test("rhythmSummary: no usable timestamps means no busiest day", () => {
  const attempts = [attempt(1, "not-a-date", 80), attempt(2, "", 80)];
  assert.equal(rhythmSummary(attempts).busiestDay, null);
  assert.equal(rhythmSummary([]).busiestDay, null);
});

test("rhythmByFormat: averages and counts per format, most practiced first", () => {
  const formatById = { q1: "choice", q2: "code", q3: "choice" };
  const attempts = [
    attempt(1, june(3, 9, 0), 80, { questionId: "q1" }),
    attempt(2, june(4, 9, 0), 60, { questionId: "q1" }),
    attempt(3, june(5, 9, 0), 70, { questionId: "q1" }),
    attempt(4, june(6, 9, 0), 90, { questionId: "q1" }),
    attempt(5, june(7, 9, 0), 50, { questionId: "q1" }), // choice: 5, avg 70
    attempt(6, june(3, 9, 0), 80, { questionId: "q2" }),
    attempt(7, june(4, 9, 0), 80, { questionId: "q2" }),
    attempt(8, june(5, 9, 0), 80, { questionId: "q2" }),
    attempt(9, june(6, 9, 0), 80, { questionId: "q2" }),
    attempt(10, june(7, 9, 0), 80, { questionId: "q2" }),
    attempt(11, june(8, 9, 0), 80, { questionId: "q2" }), // code: 6, avg 80
    attempt(12, june(8, 9, 0), 99, { questionId: "q3" }),
  ];
  const rhythm = rhythmByFormat(attempts, formatById);
  assert.deepEqual(rhythm.buckets, [
    { format: "choice", count: 6, average: 75 }, // (80+60+70+90+50+99)/6 = 74.8 → 75
    { format: "code", count: 6, average: 80 },
  ]);
  // Highest average wins even though choice is just as practiced.
  assert.deepEqual(rhythm.best, { format: "code", count: 6, average: 80 });
});

test("rhythmByFormat: a format under the minimum sample is gated out", () => {
  const formatById = { q1: "choice", q2: "debug" };
  const attempts = [
    ...[1, 2, 3, 4].map((id) =>
      attempt(id, june(3, 9, id), 90, { questionId: "q2" }), // only 4 debug
    ),
    ...[5, 6, 7, 8, 9].map((id) =>
      attempt(id, june(3, 10, id), 50, { questionId: "q1" }),
    ),
  ];
  const rhythm = rhythmByFormat(attempts, formatById);
  assert.deepEqual(
    rhythm.buckets.map((b) => b.format),
    ["choice"],
  );
  assert.deepEqual(rhythm.best, { format: "choice", count: 5, average: 50 });
});

test("rhythmByFormat: attempts with an unknown question are tolerated, not guessed", () => {
  const formatById = { q2: "choice" };
  const attempts = [
    attempt(1, june(3, 9, 0), 95, { questionId: "q-gone" }), // not in the map
    ...[2, 3, 4, 5, 6].map((id) =>
      attempt(id, june(3, 9, id), 80, { questionId: "q2" }),
    ),
  ];
  const rhythm = rhythmByFormat(attempts, formatById);
  assert.deepEqual(rhythm.buckets, [
    { format: "choice", count: 5, average: 80 },
  ]);
  assert.deepEqual(rhythm.best, { format: "choice", count: 5, average: 80 });
});

test("rhythmByFormat: a format value outside the known set still aggregates", () => {
  const formatById = { q1: "crossword", q2: "choice" };
  const attempts = [
    ...[1, 2, 3, 4, 5].map((id) =>
      attempt(id, june(3, 9, id), 80, { questionId: "q1" }),
    ),
    ...[6, 7, 8, 9, 10].map((id) =>
      attempt(id, june(3, 10, id), 80, { questionId: "q2" }),
    ),
  ];
  const rhythm = rhythmByFormat(attempts, formatById);
  assert.deepEqual(
    rhythm.buckets.map((b) => b.format),
    ["choice", "crossword"],
  );
});

test("rhythmByFormat: pending attempts stay out of format averages and counts", () => {
  const formatById = { q1: "choice" };
  const attempts = [
    attempt(1, june(3, 9, 0), -1, { questionId: "q1" }),
    attempt(2, june(4, 9, 0), 80, { questionId: "q1" }),
  ];
  assert.deepEqual(rhythmByFormat(attempts, formatById), {
    buckets: [],
    best: null,
  });
});

test("rhythmByFormat: an empty format map leaves nothing to claim", () => {
  const attempts = [1, 2].map((id) => attempt(id, june(3, 9, id), 80));
  assert.deepEqual(rhythmByFormat(attempts, {}), { buckets: [], best: null });
});

test("elapsedLabel shapes durations the way the attempts list already does", () => {
  assert.equal(elapsedLabel(45), "45s");
  assert.equal(elapsedLabel(65), "1m 05s");
  assert.equal(elapsedLabel(3700), "1h 01m");
});

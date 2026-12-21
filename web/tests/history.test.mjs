import { test } from "node:test";
import assert from "node:assert/strict";
import {
  filterAttempts,
  groupAttemptsByDay,
  mergeAttemptPages,
  summarizeAttempts,
} from "../src/features/history/model.ts";

// Everything is built in LOCAL time so the day buckets hold no matter
// which timezone the suite runs in.
const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MO = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];
const pastDayLabel = (iso) => {
  const d = new Date(iso);
  return `${WD[d.getDay()]} ${d.getDate()} ${MO[d.getMonth()]}`;
};
const noon = new Date();
noon.setHours(12, 0, 0, 0);
const now = noon.getTime();
const at = (dayOffset, hours, minutes = 0) => {
  const d = new Date(now);
  d.setDate(d.getDate() + dayOffset);
  d.setHours(hours, minutes, 0, 0);
  return d.toISOString();
};
const attempt = (id, createdAt, topic, score, elapsedSeconds = 0) => ({
  id,
  questionId: "q" + id,
  title: "Question " + id,
  topic,
  answer: "",
  choices: [],
  score,
  createdAt,
  elapsedSeconds,
  criteria: [],
});

test("groupAttemptsByDay: empty input yields no groups", () => {
  assert.deepEqual(groupAttemptsByDay([], now), []);
});

test("attempts land in Today, Yesterday and dated past-day buckets", () => {
  const attempts = [
    attempt(1, at(0, 9, 45), "go", 80),
    attempt(2, at(-1, 20, 30), "rust", 55),
    attempt(3, at(-4, 11, 0), "os", 90),
  ];
  const groups = groupAttemptsByDay(attempts, now);
  assert.deepEqual(
    groups.map((g) => g.dayLabel),
    ["Today", "Yesterday", pastDayLabel(at(-4, 11, 0))],
  );
  assert.deepEqual(groups[0].attempts.map((a) => a.id), [1]);
  assert.deepEqual(groups[1].attempts.map((a) => a.id), [2]);
  assert.deepEqual(groups[2].attempts.map((a) => a.id), [3]);
});

test("groups are newest day first and attempts are newest first within a day", () => {
  const attempts = [
    attempt(1, at(-1, 8, 0), "go", 50), // oldest day, first in input
    attempt(2, at(0, 9, 0), "go", 60), // today, earlier
    attempt(3, at(-1, 19, 30), "rust", 70), // yesterday, later
    attempt(4, at(0, 21, 15), "os", 80), // today, later
  ];
  const groups = groupAttemptsByDay(attempts, now);
  assert.deepEqual(
    groups.map((g) => g.dayLabel),
    ["Today", "Yesterday"],
  );
  assert.deepEqual(
    groups.map((g) => g.attempts.map((a) => a.id)),
    [
      [4, 2],
      [3, 1],
    ],
  );
});

test("attempts with an unparseable createdAt are left out of every group", () => {
  const attempts = [
    attempt(1, at(0, 10, 0), "go", 60),
    attempt(2, "not-a-date", "os", 70),
    attempt(3, "", "rust", 65),
  ];
  const groups = groupAttemptsByDay(attempts, now);
  assert.equal(groups.length, 1);
  assert.deepEqual(groups[0].attempts.map((a) => a.id), [1]);
});

test("summarizeAttempts: empty input is all zeros", () => {
  assert.deepEqual(summarizeAttempts([]), {
    count: 0,
    average: 0,
    best: 0,
    topicsTouched: 0,
  });
});

test("summarizeAttempts rounds the average and counts distinct topics", () => {
  const attempts = [
    attempt(1, at(0, 10, 0), "go", 70),
    attempt(2, at(0, 11, 0), "go", 71),
    attempt(3, at(-1, 9, 0), "rust", 80),
  ];
  // (70 + 71 + 80) / 3 = 73.67 → 74
  assert.deepEqual(summarizeAttempts(attempts), {
    count: 3,
    average: 74,
    best: 80,
    topicsTouched: 2,
  });
});

test("summarizeAttempts: pending attempts stay out of average and best", () => {
  const attempts = [
    attempt(1, at(0, 10, 0), "rust", -1),
    attempt(2, at(0, 11, 0), "rust", -1),
  ];
  assert.deepEqual(summarizeAttempts(attempts), {
    count: 2,
    average: 0,
    best: 0,
    topicsTouched: 1,
  });
});

test("summarizeAttempts: averages graded attempts only when mixed with pending", () => {
  const attempts = [
    attempt(1, at(0, 10, 0), "go", 60),
    attempt(2, at(0, 11, 0), "go", -1),
    attempt(3, at(-1, 9, 0), "rust", 80),
  ];
  // (80 + 60) / 2 = 70 — the pending attempt is practice, not a score.
  assert.deepEqual(summarizeAttempts(attempts), {
    count: 3,
    average: 70,
    best: 80,
    topicsTouched: 2,
  });
});

test("filterAttempts by topic keeps only that topic, newest first", () => {
  const attempts = [
    attempt(1, at(0, 10, 0), "go", 70),
    attempt(2, at(0, 12, 0), "rust", 50),
    attempt(3, at(-1, 9, 0), "go", 90),
  ];
  const filtered = filterAttempts(attempts, { topic: "go" });
  assert.deepEqual(
    filtered.map((a) => a.id),
    [1, 3],
  );
});

test("score bands respect the 59/60 boundary exactly", () => {
  const attempts = [
    attempt(1, at(0, 10, 0), "go", 59),
    attempt(2, at(0, 11, 0), "go", 60),
    attempt(3, at(0, 12, 0), "rust", 95),
  ];
  assert.deepEqual(
    filterAttempts(attempts, { maxScore: 59 }).map((a) => a.id),
    [1],
  );
  assert.deepEqual(
    filterAttempts(attempts, { minScore: 60 }).map((a) => a.id),
    [3, 2],
  );
});

test("empty filters return every attempt newest first", () => {
  const attempts = [
    attempt(1, at(-1, 10, 0), "go", 40),
    attempt(2, at(0, 9, 0), "rust", 70),
    attempt(3, at(0, 18, 0), "os", 65),
  ];
  assert.deepEqual(filterAttempts(attempts, {}).map((a) => a.id), [3, 2, 1]);
});

test("topic and score band combine with AND", () => {
  const attempts = [
    attempt(1, at(0, 10, 0), "go", 70),
    attempt(2, at(0, 11, 0), "rust", 70),
    attempt(3, at(-1, 9, 0), "go", 40),
  ];
  const filtered = filterAttempts(attempts, { topic: "go", minScore: 60 });
  assert.deepEqual(
    filtered.map((a) => a.id),
    [1],
  );
});

test("mergeAttemptPages appends an older page after the loaded window", () => {
  const bootstrap = [attempt(50, at(0, 9, 0), "go", 70), attempt(49, at(-1, 9, 0), "rust", 60)];
  const olderPage = [attempt(48, at(-2, 9, 0), "os", 60), attempt(47, at(-3, 9, 0), "go", 80)];
  const merged = mergeAttemptPages(bootstrap, olderPage, new Set([50, 49]));
  assert.deepEqual(
    merged.map((a) => a.id),
    [50, 49, 48, 47],
  );
});

test("mergeAttemptPages drops rows the bootstrap window already covers", () => {
  // A refresh shifts the 50-attempt snapshot window over rows a previous
  // page had already appended; the overlap must not duplicate.
  const bootstrap = [attempt(55, at(0, 9, 0), "go", 70), attempt(54, at(-1, 9, 0), "rust", 60)];
  const olderPage = [attempt(54, at(-1, 9, 0), "rust", 60), attempt(53, at(-2, 9, 0), "os", 55)];
  const merged = mergeAttemptPages(bootstrap, olderPage, new Set([55, 54]));
  assert.deepEqual(
    merged.map((a) => a.id),
    [55, 54, 53],
  );
});

test("mergeAttemptPages keeps duplicates of one id from collapsing to one row", () => {
  const merged = mergeAttemptPages(
    [attempt(10, at(0, 9, 0), "go", 70)],
    [attempt(10, at(0, 9, 0), "go", 70), attempt(9, at(-1, 9, 0), "os", 50), attempt(10, at(0, 9, 0), "go", 70)],
    new Set([10]),
  );
  assert.deepEqual(
    merged.map((a) => a.id),
    [10, 9],
  );
});

test("mergeAttemptPages mutates neither input", () => {
  const bootstrap = [attempt(2, at(0, 9, 0), "go", 70)];
  const olderPage = [attempt(1, at(-1, 9, 0), "os", 60)];
  const seen = new Set([2]);
  mergeAttemptPages(bootstrap, olderPage, seen);
  assert.equal(bootstrap.length, 1);
  assert.equal(olderPage.length, 1);
  assert.deepEqual([...seen], [2]);
});

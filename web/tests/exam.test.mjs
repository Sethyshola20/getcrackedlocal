import { test } from "node:test";
import assert from "node:assert/strict";
import {
  APP_TITLE,
  EXAM_COUNTS,
  EXAM_MINUTES,
  MISTAKE_SCORE_LIMIT,
  examDeadline,
  examTitle,
  formatRemaining,
  isExpired,
  remainingSeconds,
} from "../src/features/sessions/model.ts";
import {
  clearExam,
  readExam,
  startExam,
  markExamExpired,
  readSession,
  startSession,
  EXAM_KEY,
} from "../src/features/sessions/storage.ts";

test("exam deadline math counts down in whole seconds and expires at the boundary", () => {
  const start = Date.parse("2026-11-08T12:00:00Z");
  const deadline = examDeadline(20, start);
  assert.equal(deadline, start + 20 * 60_000);
  assert.equal(remainingSeconds(deadline, start), 1200);
  assert.equal(remainingSeconds(deadline, start + 1), 1200);
  assert.equal(remainingSeconds(deadline, start + 1000), 1199);
  assert.equal(remainingSeconds(deadline, start + 1199500), 1);
  assert.equal(remainingSeconds(deadline, deadline), 0);
  assert.equal(remainingSeconds(deadline, deadline + 5000), 0);
  assert.equal(remainingSeconds(deadline, start - 1), 1201);
  assert.equal(isExpired(deadline, deadline - 1), false);
  assert.equal(isExpired(deadline, deadline), true);
  assert.equal(isExpired(deadline, deadline + 1), true);
});
test("formatRemaining renders zero-padded MM:SS and floors the clock", () => {
  assert.equal(formatRemaining(0), "00:00");
  assert.equal(formatRemaining(5), "00:05");
  assert.equal(formatRemaining(65), "01:05");
  assert.equal(formatRemaining(600), "10:00");
  assert.equal(formatRemaining(3599), "59:59");
  assert.equal(formatRemaining(3600), "60:00");
  assert.equal(formatRemaining(12.9), "00:12");
  assert.equal(formatRemaining(-3), "00:00");
});
test("the countdown titles the tab while the clock runs and the app title is stable", () => {
  assert.equal(examTitle(1199), "⏱ 19:59 — Understack");
  assert.equal(examTitle(0), "⏱ 00:00 — Understack");
  assert.equal(APP_TITLE, "Understack — Build deeper understanding.");
  assert.deepEqual(EXAM_COUNTS, [5, 10, 20]);
  assert.deepEqual(EXAM_MINUTES, [10, 20, 40]);
  assert.equal(MISTAKE_SCORE_LIMIT, 60);
});
test("exam state lives beside the session and fails closed on bad data", (t) => {
  const values = new Map();
  const port = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  };
  const prior = globalThis.window;
  globalThis.window = { sessionStorage: port, localStorage: port };
  t.after(() => {
    if (prior === undefined) delete globalThis.window;
    else globalThis.window = prior;
  });
  assert.equal(readExam(), null);
  const deadline = Date.parse("2026-11-08T12:20:00Z");
  assert.equal(startExam(deadline, 20, 10), true);
  assert.deepEqual(readExam(), {
    deadline,
    limitMinutes: 20,
    total: 10,
    expired: false,
  });
  values.set(EXAM_KEY, "broken");
  assert.equal(readExam(), null);
  values.set(EXAM_KEY, '{"deadline":"soon"}');
  assert.equal(readExam(), null);
  values.set(EXAM_KEY, '{"deadline":1e999}');
  assert.equal(readExam(), null);
  values.set(EXAM_KEY, JSON.stringify({ deadline }));
  assert.deepEqual(readExam(), {
    deadline,
    limitMinutes: 0,
    total: 0,
    expired: false,
  });
  assert.equal(markExamExpired(), true);
  assert.deepEqual(readExam(), {
    deadline,
    limitMinutes: 0,
    total: 0,
    expired: true,
  });
  assert.equal(markExamExpired(), false);
  startExam(deadline, 20, 10);
  startSession(["borrow"]);
  assert.equal(readExam(), null);
  assert.deepEqual(readSession(), { ids: ["borrow"], results: {} });
  assert.equal(clearExam(), true);
});

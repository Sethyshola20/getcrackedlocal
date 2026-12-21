import { test } from "node:test";
import assert from "node:assert/strict";
import { feedbackAnnouncement } from "../src/features/practice/model.ts";
import { tabCycleTarget } from "../src/shared/ui/focusTrap.ts";

test("live region stays silent while the answer editor is open", () => {
  assert.equal(feedbackAnnouncement(null, false), "");
});

test("auto-graded feedback announces the score", () => {
  assert.equal(
    feedbackAnnouncement({ score: 80, autoGraded: true }, true),
    "Graded. Score 80.",
  );
});

test("self-assessment announces readiness, then the saved score", () => {
  const feedback = { score: 60, autoGraded: false };
  assert.equal(feedbackAnnouncement(feedback, false), "Self-assessment ready.");
  assert.equal(
    feedbackAnnouncement(feedback, true),
    "Self-assessment saved. Score 60.",
  );
});

test("tab cycles from the last focusable back to the first", () => {
  const a = { id: "first" };
  const b = { id: "middle" };
  const c = { id: "last" };
  assert.deepEqual(tabCycleTarget([a, b, c], c, false), {
    target: a,
    preventDefault: true,
  });
});

test("shift-tab cycles from the first focusable back to the last", () => {
  const a = { id: "first" };
  const b = { id: "middle" };
  const c = { id: "last" };
  assert.deepEqual(tabCycleTarget([a, b, c], a, true), {
    target: c,
    preventDefault: true,
  });
});

test("tab inside the dialog body keeps the browser default", () => {
  const a = { id: "first" };
  const b = { id: "last" };
  assert.deepEqual(tabCycleTarget([a, b], a, false), {
    target: null,
    preventDefault: false,
  });
  assert.deepEqual(tabCycleTarget([a, b], b, true), {
    target: null,
    preventDefault: false,
  });
  assert.deepEqual(tabCycleTarget([], null, false), {
    target: null,
    preventDefault: false,
  });
});

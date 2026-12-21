import { test } from "node:test";
import assert from "node:assert/strict";
import {
  isTypingContext,
  resolveShortcut,
} from "../src/features/practice/keyboard.ts";
import { queueNext, queuePrev } from "../src/features/practice/model.ts";

test("typing contexts cover form fields and editors, not the page", () => {
  assert.equal(isTypingContext({ tagName: "INPUT" }), true);
  assert.equal(isTypingContext({ tagName: "TEXTAREA" }), true);
  assert.equal(isTypingContext({ tagName: "SELECT" }), true);
  assert.equal(
    isTypingContext({ tagName: "DIV", isContentEditable: true }),
    true,
  );
  assert.equal(isTypingContext({ tagName: "DIV" }), false);
  assert.equal(isTypingContext({ tagName: "BODY" }), false);
  assert.equal(isTypingContext(null), false);
});

test("digits 1-9 map to option indexes 0-8 and 0 is ignored", () => {
  for (let digit = 1; digit <= 9; digit++) {
    assert.deepEqual(resolveShortcut(String(digit), false, false, false), {
      type: "option",
      index: digit - 1,
    });
  }
  assert.deepEqual(resolveShortcut("0", false, false, false), { type: "none" });
});

test("enter submits, j/n go next, k/p go previous", () => {
  assert.deepEqual(resolveShortcut("Enter", false, false, false), {
    type: "submit",
  });
  assert.deepEqual(resolveShortcut("j", false, false, false), { type: "next" });
  assert.deepEqual(resolveShortcut("n", false, false, false), { type: "next" });
  assert.deepEqual(resolveShortcut("k", false, false, false), { type: "prev" });
  assert.deepEqual(resolveShortcut("p", false, false, false), { type: "prev" });
});

test("modifiers and unknown keys resolve to none", () => {
  assert.deepEqual(resolveShortcut("k", true, false, false), { type: "none" });
  assert.deepEqual(resolveShortcut("j", false, true, false), { type: "none" });
  assert.deepEqual(resolveShortcut("1", false, false, true), { type: "none" });
  assert.deepEqual(resolveShortcut("Enter", true, false, false), {
    type: "none",
  });
  assert.deepEqual(resolveShortcut("x", false, false, false), { type: "none" });
  assert.deepEqual(resolveShortcut("Escape", false, false, false), {
    type: "none",
  });
});

test("queueNext walks a queue and returns null past the last question", () => {
  const ids = ["q1", "q2", "q3"];
  assert.equal(queueNext(ids, "q1"), "q2");
  assert.equal(queueNext(ids, "q2"), "q3");
  assert.equal(queueNext(ids, "q3"), null); // last question: session complete
});

test("queuePrev walks a queue backward and returns null before the first", () => {
  const ids = ["q1", "q2", "q3"];
  assert.equal(queuePrev(ids, "q3"), "q2");
  assert.equal(queuePrev(ids, "q2"), "q1");
  assert.equal(queuePrev(ids, "q1"), null); // first question: stays put
});

test("a single-question queue has neither a next nor a previous", () => {
  assert.equal(queueNext(["only"], "only"), null);
  assert.equal(queuePrev(["only"], "only"), null);
});

test("an id missing from the queue falls back to the first question", () => {
  const ids = ["q1", "q2", "q3"];
  assert.equal(queueNext(ids, "unknown"), "q1");
  assert.equal(queuePrev(ids, "unknown"), "q1");
});

test("an empty queue yields null in both directions", () => {
  assert.equal(queueNext([], "q1"), null);
  assert.equal(queuePrev([], "q1"), null);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  REVIEW_PACE_OPTIONS,
  resolveReviewPace,
} from "../src/features/settings/pace.ts";

test("the three named paces are the only options offered", () => {
  assert.deepEqual(
    REVIEW_PACE_OPTIONS.map((option) => option.value),
    [50, 100, 150],
  );
  assert.deepEqual(
    REVIEW_PACE_OPTIONS.map((option) => option.label),
    ["Gentle", "Standard", "Aggressive"],
  );
});

test("allowed paces pass through unchanged", () => {
  assert.equal(resolveReviewPace(50), 50);
  assert.equal(resolveReviewPace(100), 100);
  assert.equal(resolveReviewPace(150), 150);
});

test("an unknown or malformed pace falls back to the standard pace", () => {
  assert.equal(resolveReviewPace(137), 100);
  assert.equal(resolveReviewPace(0), 100);
  assert.equal(resolveReviewPace("150"), 100);
  assert.equal(resolveReviewPace({ value: 150 }), 100);
});

test("missing values fall back to the standard pace", () => {
  assert.equal(resolveReviewPace(null), 100);
  assert.equal(resolveReviewPace(undefined), 100);
});

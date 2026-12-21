import { test } from "node:test";
import assert from "node:assert/strict";
import { summarizeRestore } from "../src/features/settings/restore.ts";

// A test-local base receipt; RestoreCounts lives in the TypeScript module.
function counts(overrides = {}) {
  return {
    attempts: 0,
    progressInserted: 0,
    progressMerged: 0,
    notes: 0,
    lessonProgress: 0,
    skippedAttempts: 0,
    skippedUnknown: 0,
    ...overrides,
  };
}

test("the receipt names only what actually changed", () => {
  assert.equal(
    summarizeRestore(
      counts({
        attempts: 12,
        notes: 1,
        progressInserted: 3,
      }),
    ),
    "Restored 12 answers, progress for 3 new questions, 1 note.",
  );
});

test("merged progress reads as kept, not re-added", () => {
  assert.equal(
    summarizeRestore(counts({ progressMerged: 2 })),
    "Restored progress kept for 2 questions.",
  );
});

test("skipped entries are reported once with their reason", () => {
  assert.equal(
    summarizeRestore(counts({ attempts: 1, skippedAttempts: 4, skippedUnknown: 1 })),
    "Restored 1 answer. Skipped 5 items (already present, unknown, or invalid).",
  );
});

test("a fully duplicated import says so instead of claiming a restore", () => {
  assert.equal(
    summarizeRestore(counts({ skippedAttempts: 7 })),
    "Nothing new to restore; skipped 7 items.",
  );
  assert.equal(summarizeRestore(counts()), "Nothing new to restore.");
});

test("singular counts stay singular", () => {
  assert.equal(
    summarizeRestore(counts({ lessonProgress: 1, notes: 1 })),
    "Restored 1 note, 1 lesson.",
  );
});

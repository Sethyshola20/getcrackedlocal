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
    skippedDuplicates: 0,
    skippedInvalid: 0,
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

test("each skip reason is named with its own count", () => {
  assert.equal(
    summarizeRestore(
      counts({
        attempts: 1,
        skippedDuplicates: 3,
        skippedInvalid: 1,
        skippedUnknown: 2,
      }),
    ),
    "Restored 1 answer. 3 duplicates already present, 1 entry dropped as unreadable, 2 entries unknown to the catalog.",
  );
});

test("duplicates read as already present, not dropped", () => {
  assert.equal(
    summarizeRestore(counts({ attempts: 2, skippedDuplicates: 4 })),
    "Restored 2 answers. 4 duplicates already present.",
  );
  assert.equal(
    summarizeRestore(counts({ attempts: 1, skippedDuplicates: 1 })),
    "Restored 1 answer. 1 duplicate already present.",
  );
});

test("invalid entries read as dropped as unreadable", () => {
  assert.equal(
    summarizeRestore(counts({ notes: 1, skippedInvalid: 2 })),
    "Restored 1 note. 2 entries dropped as unreadable.",
  );
});

test("a fully duplicated import says so instead of claiming a restore", () => {
  assert.equal(
    summarizeRestore(counts({ skippedDuplicates: 7 })),
    "Nothing new to restore; 7 duplicates already present.",
  );
  assert.equal(
    summarizeRestore(counts({ skippedInvalid: 2 })),
    "Nothing new to restore; 2 entries dropped as unreadable.",
  );
  assert.equal(summarizeRestore(counts()), "Nothing new to restore.");
});

test("singular counts stay singular", () => {
  assert.equal(
    summarizeRestore(counts({ lessonProgress: 1, notes: 1 })),
    "Restored 1 note, 1 lesson.",
  );
});

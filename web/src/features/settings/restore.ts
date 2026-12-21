// Import response counting types and the toast summarizer for restoring an
// exported file. The server reports one number per merge rule; this module
// turns that receipt into one honest line for the interface.

export type RestoreCounts = {
  attempts: number;
  progressInserted: number;
  progressMerged: number;
  notes: number;
  lessonProgress: number;
  skippedAttempts: number;
  skippedUnknown: number;
};

function count(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

// summarizeRestore renders the import receipt as a single toast line. It
// names only what actually changed and, when nothing did, says so instead of
// implying a restore happened.
export function summarizeRestore(counts: RestoreCounts): string {
  const parts: string[] = [];
  if (counts.attempts > 0) parts.push(count(counts.attempts, "answer"));
  if (counts.progressInserted > 0)
    parts.push(`progress for ${count(counts.progressInserted, "new question")}`);
  if (counts.progressMerged > 0)
    parts.push(`progress kept for ${count(counts.progressMerged, "question")}`);
  if (counts.notes > 0) parts.push(count(counts.notes, "note"));
  if (counts.lessonProgress > 0) parts.push(count(counts.lessonProgress, "lesson"));
  if (parts.length === 0) {
    const skipped = counts.skippedAttempts + counts.skippedUnknown;
    return skipped > 0
      ? `Nothing new to restore; skipped ${count(skipped, "item")}.`
      : "Nothing new to restore.";
  }
  const summary = `Restored ${parts.join(", ")}.`;
  const skipped = counts.skippedAttempts + counts.skippedUnknown;
  // "Skipped" covers duplicates, unknown ids, and rows dropped for a missing
  // timestamp — the line must not imply the data was kept.
  return skipped > 0
    ? `${summary} Skipped ${count(skipped, "item")} (already present, unknown, or invalid).`
    : summary;
}

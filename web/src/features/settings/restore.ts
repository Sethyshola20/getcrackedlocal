// Import response counting types and the toast summarizer for restoring an
// exported file. The server reports one number per merge rule; this module
// turns that receipt into one honest line for the interface.

export type RestoreCounts = {
  attempts: number;
  progressInserted: number;
  progressMerged: number;
  notes: number;
  lessonProgress: number;
  // skippedAttempts is the server's backwards-compatible aggregate
  // (skippedDuplicates + skippedInvalid); the two fields below carry the
  // actual reason, so the summary never has to guess from the total.
  skippedAttempts: number;
  skippedDuplicates: number;
  skippedInvalid: number;
  skippedUnknown: number;
};

function count(n: number, word: string, plural: string = `${word}s`): string {
  return `${n} ${n === 1 ? word : plural}`;
}

// skippedClauses names every skipped group separately, each with its own
// count and reason: duplicates were not lost (the row is already present),
// invalid rows were dropped because they cannot be restored as-is, unknown
// ids point outside the catalog. The clause list is empty when nothing was
// skipped.
function skippedClauses(counts: RestoreCounts): string[] {
  const clauses: string[] = [];
  if (counts.skippedDuplicates > 0)
    clauses.push(`${count(counts.skippedDuplicates, "duplicate")} already present`);
  if (counts.skippedInvalid > 0)
    clauses.push(`${count(counts.skippedInvalid, "entry", "entries")} dropped as unreadable`);
  if (counts.skippedUnknown > 0)
    clauses.push(`${count(counts.skippedUnknown, "entry", "entries")} unknown to the catalog`);
  return clauses;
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
  const clauses = skippedClauses(counts);
  if (parts.length === 0) {
    return clauses.length > 0
      ? `Nothing new to restore; ${clauses.join(", ")}.`
      : "Nothing new to restore.";
  }
  const summary = `Restored ${parts.join(", ")}.`;
  // Each skip reason is spelled out so the line never implies the data was
  // kept when it was dropped, or lost when it was already present.
  return clauses.length > 0 ? `${summary} ${clauses.join(", ")}.` : summary;
}

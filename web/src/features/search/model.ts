import type { Note } from "../../entities/learning/model";
import type { Question } from "../../entities/curriculum/model";

// A note hit in search: the question that owns the note plus a readable
// excerpt of the note body. The modal resolves the question title itself.
export type NoteMatch = {
  questionId: string;
  snippet: string;
};

export type SearchResults = {
  questions: Question[];
  notes: NoteMatch[];
};

// Notes are supporting material for the questions they annotate, so search
// shows at most this many note rows, always after the question rows.
export const MAX_NOTE_RESULTS = 5;

// Snippet windowing: notes can be long, so a hit is shown inside a window of
// at most SNIPPET_WIDTH characters, centered on the START of the first match
// (SNIPPET_CONTEXT characters before it, the remainder after). A match longer
// than the window stretches it so the full match stays visible; bodies
// shorter than the window are shown whole. Ellipses mark clipped ends.
const SNIPPET_WIDTH = 120;
const SNIPPET_CONTEXT = 60;

// Case-insensitive substring match over note bodies, one entry per note that
// contains the query. Ranking is delegated to the caller: mergeResults keeps
// notes after the (already ranked) question results, capped at
// MAX_NOTE_RESULTS. Notes whose questionId is absent from the catalog are
// returned here untouched — the caller resolves titles and skips unknown ids
// silently. A whitespace-only query matches nothing: the notes section only
// exists to answer a typed query, never as a browse list.
export function filterNotes(
  notes: Record<string, Note>,
  query: string,
): { questionId: string; snippet: string }[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];
  const matches: { questionId: string; snippet: string }[] = [];
  for (const [questionId, note] of Object.entries(notes)) {
    const body = note?.body ?? "";
    // The match index comes from the lowercased body but slices the
    // original; exotic input whose lowercase changes length (e.g. U+0130)
    // may drift the window — acceptable for the ASCII-dominant catalog.
    const at = body.toLowerCase().indexOf(needle);
    if (at < 0) continue;
    matches.push({
      questionId,
      snippet: noteSnippet(body, at, needle.length),
    });
  }
  return matches;
}

function noteSnippet(
  body: string,
  matchStart: number,
  matchLength: number,
): string {
  if (body.length <= SNIPPET_WIDTH) return body;
  const start = Math.max(0, matchStart - SNIPPET_CONTEXT);
  const end = Math.min(
    body.length,
    Math.max(start + SNIPPET_WIDTH, matchStart + matchLength),
  );
  return (
    (start > 0 ? "…" : "") +
    body.slice(start, end) +
    (end < body.length ? "…" : "")
  );
}

// Combines the two result tiers for display: questions first (already
// matched, ranked and sliced by SearchModal's inline filter, which stays
// byte-identical), notes after, capped at MAX_NOTE_RESULTS. The questions
// array is passed through unchanged — notes never displace questions.
export function mergeResults(
  questions: Question[],
  notes: NoteMatch[],
): SearchResults {
  return { questions, notes: notes.slice(0, MAX_NOTE_RESULTS) };
}

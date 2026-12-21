import type { Note } from "../../entities/learning/model";
import type {
  Course,
  Lesson,
  Question,
} from "../../entities/curriculum/model";

// A note hit in search: the question that owns the note plus a readable
// excerpt of the note body. The modal resolves the question title itself.
export type NoteMatch = {
  questionId: string;
  snippet: string;
};

// A lesson hit in search: where the lesson lives (courseId + lessonId build
// the /courses/<courseId>?lesson=<lessonId> deep link), its title, the module
// it sits in, and a readable excerpt from whichever field matched.
export type LessonMatch = {
  courseId: string;
  lessonId: string;
  title: string;
  module: string;
  snippet: string;
};

export type SearchResults = {
  questions: Question[];
  lessons: LessonMatch[];
  notes: NoteMatch[];
};

// Notes are supporting material for the questions they annotate, so search
// shows at most this many note rows, always after the question rows.
export const MAX_NOTE_RESULTS = 5;

// Lessons are the reading layer of the catalog (where a concept is taught),
// questions the practice layer (where it is drilled) and notes the personal
// layer. Lessons render between the question rows and the notes group, capped
// at three so the practice tier stays in front of the reading tier.
export const MAX_LESSON_RESULTS = 3;

// Snippet windowing: note bodies and lesson bodies can be long, so a hit is
// shown inside a window of at most SNIPPET_WIDTH characters, centered on the
// START of the first match (SNIPPET_CONTEXT characters before it, the
// remainder after). A match longer than the window stretches it so the full
// match stays visible; sources shorter than the window are shown whole.
// Ellipses mark clipped ends. Both tiers share this windowing verbatim —
// there is no divergence.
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
      snippet: windowSnippet(body, at, needle.length),
    });
  }
  return matches;
}

// Case-insensitive substring search over course lessons: a lesson matches when
// the query appears in its TITLE, SUMMARY, or BODY. Results follow catalog
// order (courses, then their lessons); the first field that matches, in
// title > summary > body priority, donates the snippet — a title hit is the
// strongest signal and reads best, a body hit is the fallback that still
// answers "which lesson explains this?". Capped at MAX_LESSON_RESULTS.
// A whitespace-only query matches nothing, like filterNotes: the lessons group
// answers a typed query, never a browse list. Null/undefined course and lesson
// fields are tolerated — a lesson without a body matches on title/summary
// only, and missing ids or module titles degrade to "" without throwing.
export function searchLessons(
  courses: Course[],
  query: string,
): LessonMatch[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];
  const matches: LessonMatch[] = [];
  for (const course of courses ?? []) {
    if (!course) continue;
    for (const lesson of course.lessons ?? []) {
      const match = lessonMatch(course, lesson, needle);
      if (match) {
        matches.push(match);
        if (matches.length >= MAX_LESSON_RESULTS) return matches;
      }
    }
  }
  return matches;
}

// Title and summary only: the bootstrap deliberately omits lesson bodies
// (courseView(course, false) — docs/architecture.md "Course summaries omit
// reading bodies from bootstrap"), so a body field here would be dead code
// that only hand-fed fixtures could ever exercise.
const LESSON_FIELDS = ["title", "summary"] as const;

function lessonMatch(
  course: Course,
  lesson: Lesson | null | undefined,
  needle: string,
): LessonMatch | null {
  if (!lesson) return null;
  // Same lowercase-index/slice-the-original trick as filterNotes: exotic
  // input whose lowercase changes length may drift the window — acceptable
  // for the ASCII-dominant catalog.
  let source = "";
  let at = -1;
  for (const field of LESSON_FIELDS) {
    const text = lesson[field] ?? "";
    at = text.toLowerCase().indexOf(needle);
    if (at >= 0) {
      source = text;
      break;
    }
  }
  if (at < 0) return null;
  return {
    courseId: course.id ?? "",
    lessonId: lesson.id ?? "",
    title: lesson.title ?? "",
    // Modules carry id/title/description/level; the title is the display name.
    module: course.modules?.find((m) => m && m.id === lesson.moduleId)?.title ?? "",
    snippet: windowSnippet(source, at, needle.length),
  };
}

// Window a hit into a readable excerpt. Shared by the notes and lessons
// tiers; see the SNIPPET_WIDTH/SNIPPET_CONTEXT contract above.
function windowSnippet(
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

// Combines the result tiers for display. The order is a product decision,
// stated here so the modal cannot drift from it:
//   1. QUESTIONS first — the practice layer and the modal's original purpose;
//   2. LESSONS between questions and notes — the reading layer: a hit means
//      "a lesson teaches this", which the learner reads before drilling;
//   3. NOTES last — the personal layer, annotations on questions.
// The questions array is passed through unchanged — no tier displaces another.
// Notes are capped at MAX_NOTE_RESULTS, lessons at MAX_LESSON_RESULTS
// (searchLessons already caps; the slice here keeps the invariant local to
// the merge, the same belt-and-braces as the notes cap).
export function mergeResults(
  questions: Question[],
  notes: NoteMatch[],
  lessons: LessonMatch[] = [],
): SearchResults {
  return {
    questions,
    lessons: lessons.slice(0, MAX_LESSON_RESULTS),
    notes: notes.slice(0, MAX_NOTE_RESULTS),
  };
}

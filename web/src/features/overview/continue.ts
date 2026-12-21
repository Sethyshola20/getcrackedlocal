import type { Question } from "../../entities/curriculum/model";
import type { Attempt } from "../../entities/learning/model";

export type ContinueTarget = {
  questionId: string;
  title: string;
  topic: string;
  minutes: number;
  href: string;
};

// ORDER CONTRACT: `attempts` is the bootstrap window, most-recent-first
// (web/src/features/workspace/model.ts:19-22 — the server's window with
// `attemptsHasMore` declared separately; the id↔recency invariant is
// restored by the chronological re-insert in internal/learning/application/
// import.go, pinned by TestImportRestoresAttemptsInChronologicalOrder).
// Older attempts may be truncated from the window, never newer ones, so
// attempts[0] is the true most recent attempt whether or not
// attemptsHasMore is set. This function never re-orders and never looks
// past index 0. The session queue is read at render time; the overview
// remounts on return, so the queue is fresh at that moment.
//
// SESSION CONTRACT: an Attempt carries no session flag, so "the last
// attempt was made inside a session" is not derivable from the bootstrap.
// The honest proxy is the live session queue: when tabStorage holds an
// active session (features/sessions/storage.ts readSession) that still
// contains this question, the link resumes it with the existing
// ?session=1 convention (LevelPlacement.tsx:36, SessionModal.tsx:63,
// useQuestionWorkspace.ts:173). Any other case links plain — a bare
// ?session=1 against a queue that no longer holds the question would
// make the next-question flow toast "Session complete" on the question
// page (useQuestionWorkspace.ts:175-179).
//
// HONESTY: no attempts -> null (the onboarding checklist owns first
// steps). Question deleted from the bank -> null: the bar must never be
// a dead link. Title, topic and the "min" estimate always come from the
// live bank question, never the attempt's snapshot (an edit to the bank
// would otherwise keep showing stale copy).
export function continueSuggestion(
  attempts: Attempt[],
  questions: Question[],
  sessionQueue: string[],
): ContinueTarget | null {
  const attempt = attempts[0];
  if (!attempt) return null;
  const question = questions.find((q) => q.id === attempt.questionId);
  if (!question) return null;
  const href = sessionQueue.includes(question.id)
    ? `/questions/${question.id}?session=1`
    : `/questions/${question.id}`;
  return {
    questionId: question.id,
    title: question.title,
    topic: question.topic,
    minutes: question.minutes,
    href,
  };
}

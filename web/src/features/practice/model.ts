import type { Feedback } from "../../entities/learning/model";

export function reflectionScore(criteria: boolean[]): number {
  return criteria.length
    ? Math.round((criteria.filter(Boolean).length / criteria.length) * 100)
    : 0;
}

// Screen-reader text for the feedback live region (QuestionPage): the panel
// appears after submit and the score only updates after a self-assessment,
// so the same state machine that renders the heading names the announcement.
// Empty string while there is nothing to announce.
export function feedbackAnnouncement(
  feedback: Pick<Feedback, "score" | "autoGraded"> | null,
  assessed: boolean,
): string {
  if (!feedback) return "";
  if (feedback.autoGraded) return `Graded. Score ${feedback.score}.`;
  return assessed
    ? `Self-assessment saved. Score ${feedback.score}.`
    : "Self-assessment ready.";
}

// One definition of what choosing an option means, shared by the option
// labels (click/keyboard) so shortcuts and clicks cannot drift apart.
export function applyChoiceSelection(
  choices: number[],
  index: number,
  multiSelect: boolean,
): number[] {
  if (!multiSelect) return [index];
  return choices.includes(index)
    ? choices.filter((c) => c !== index)
    : [...choices, index];
}

// Pure queue navigation shared by the workspace's next()/prev() so forward
// and backward movement resolve the same list the same way. An id missing
// from the queue counts as "before it all" and yields the first question;
// the ends (past the last, before the first) yield null.
export function queueNext(ids: string[], current: string): string | null {
  const index = ids.indexOf(current);
  if (index === -1) return ids[0] ?? null;
  return index + 1 < ids.length ? ids[index + 1] : null;
}

export function queuePrev(ids: string[], current: string): string | null {
  const index = ids.indexOf(current);
  if (index === -1) return ids[0] ?? null;
  return index > 0 ? ids[index - 1] : null;
}

import type { Question } from "../../entities/curriculum/model";
import type { Progress } from "../../entities/learning/model";
export type SessionFilters = {
  topic: string;
  difficulty: string;
  source: string;
};
export const EXAM_COUNTS = [5, 10, 20];
export const EXAM_MINUTES = [10, 20, 40];
export const MISTAKE_SCORE_LIMIT = 60;
export const APP_TITLE = "Understack — Build deeper understanding.";
export function eligibleQuestions(
  questions: Question[],
  progress: Record<string, Progress>,
  filters: SessionFilters,
  now: number,
) {
  return questions.filter((q) => {
    const p = progress[q.id];
    return (
      (!filters.topic || q.topic === filters.topic) &&
      (!filters.difficulty || q.difficulty === filters.difficulty) &&
      (filters.source !== "due" ||
        (!!p?.dueAt && Date.parse(p.dueAt) <= now)) &&
      (filters.source !== "new" || !p?.attempts) &&
      (filters.source !== "saved" || p?.bookmarked) &&
      (filters.source !== "mistakes" ||
        (!!p?.attempts && p.bestScore < MISTAKE_SCORE_LIMIT))
    );
  });
}
export function examDeadline(minutes: number, now: number): number {
  return now + minutes * 60_000;
}
export function remainingSeconds(deadline: number, now: number): number {
  return Math.max(0, Math.ceil((deadline - now) / 1000));
}
export function formatRemaining(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const minutes = Math.floor(safe / 60);
  const rest = safe % 60;
  return (
    String(minutes).padStart(2, "0") + ":" + String(rest).padStart(2, "0")
  );
}
export function isExpired(deadline: number, now: number): boolean {
  return now >= deadline;
}
export function examTitle(remaining: number): string {
  return `⏱ ${formatRemaining(remaining)} — Understack`;
}
export function chooseSession(
  questions: Question[],
  count: number,
  random: () => number = Math.random,
): string[] {
  const shuffled = [...questions];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  return shuffled.slice(0, Math.max(0, count)).map((q) => q.id);
}
export function summarizeSession(
  ids: string[],
  results: Record<string, number>,
  catalog: Question[],
) {
  const questions = ids
    .map((id) => catalog.find((q) => q.id === id))
    .filter((q): q is Question => !!q);
  const scores = questions
    .filter((q) => Number.isFinite(results[q.id]))
    .map((q) => results[q.id]);
  const average = scores.length
    ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length)
    : 0;
  return { questions, scores, average };
}

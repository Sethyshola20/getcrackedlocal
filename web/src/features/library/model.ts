import type { Question, Topic } from "../../entities/curriculum/model";
import { MASTERY_SCORE, type Progress } from "../../entities/learning/model.ts";
export type QuestionFilters = {
  topic?: string;
  difficulty?: string;
  format?: string;
  search?: string;
  status?: string;
  mode?: "saved" | "review";
};
export type ReviewForecastDay = {
  dayOffset: number;
  count: number;
};
export type ReviewStats = {
  dueNow: number;
  overdue: number;
  dueToday: number;
  forecast: ReviewForecastDay[];
};
const DAY_MS = 24 * 60 * 60 * 1000;

export function computeReviewStats(
  progress: Record<string, Progress>,
  now: number,
): ReviewStats {
  const forecast: ReviewForecastDay[] = Array.from({ length: 7 }, (_, i) => ({
    dayOffset: i + 1,
    count: 0,
  }));
  let dueNow = 0;
  let overdue = 0;
  for (const id of Object.keys(progress)) {
    const p = progress[id];
    const dueAt = Date.parse(p?.dueAt ?? "");
    if (!Number.isFinite(dueAt)) continue;
    if (dueAt <= now) {
      dueNow += 1;
      if (dueAt <= now - DAY_MS) overdue += 1;
      continue;
    }
    const dayOffset = Math.ceil((dueAt - now) / DAY_MS);
    if (dayOffset <= 7) forecast[dayOffset - 1].count += 1;
  }
  return { dueNow, overdue, dueToday: dueNow - overdue, forecast };
}

export function selectQuestions(
  questions: Question[],
  topics: Topic[],
  progress: Record<string, Progress>,
  filters: QuestionFilters,
  now: number,
): Question[] {
  const names = new Map(topics.map((t) => [t.id, t.name]));
  const search = (filters.search || "").toLowerCase();
  return questions.filter((q) => {
    const p = progress[q.id];
    if (
      (filters.topic && q.topic !== filters.topic) ||
      (filters.difficulty && q.difficulty !== filters.difficulty) ||
      (filters.format && q.format !== filters.format)
    )
      return false;
    if (
      search &&
      !`${q.title} ${q.tags.join(" ")} ${names.get(q.topic) || ""}`
        .toLowerCase()
        .includes(search)
    )
      return false;
    if (filters.mode === "saved" && !p?.bookmarked) return false;
    if (
      filters.mode === "review" &&
      (!p?.dueAt ||
        Date.parse(p.dueAt) > now ||
        !Number.isFinite(Date.parse(p.dueAt)))
    )
      return false;
    if (filters.status === "new" && p?.attempts) return false;
    if (filters.status === "practiced" && !p?.attempts) return false;
    return filters.status !== "mastered" || (p?.bestScore || 0) >= MASTERY_SCORE;
  });
}

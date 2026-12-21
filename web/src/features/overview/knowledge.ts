import type { Question, Topic } from "../../entities/curriculum/model";
import { MASTERY_SCORE, type Progress } from "../../entities/learning/model.ts";

export type TopicMastery = {
  id: string;
  name: string;
  color: string;
  total: number;
  attempted: number;
  mastered: number;
  masteryPct: number;
  weakest: string | null;
};

// Per-topic snapshot for the knowledge map. One entry per topic, in the
// given topic order. A question counts as attempted exactly like the
// library "practiced" filter does (progress entry with at least one
// attempt, web/src/features/library/model.ts:80-81).
export function topicMastery(
  questions: Question[],
  progress: Record<string, Progress>,
  topics: Topic[],
): TopicMastery[] {
  return topics.map((topic) => {
    const qs = questions.filter((q) => q.topic === topic.id);
    const tried = qs.filter((q) => (progress[q.id]?.attempts || 0) > 0);
    const mastered = qs.filter(
      (q) => (progress[q.id]?.bestScore || 0) >= MASTERY_SCORE,
    ).length;
    let weakest: string | null = null;
    let lowest = Infinity;
    for (const q of tried) {
      const last = progress[q.id]?.lastScore;
      if (typeof last === "number" && last < lowest) {
        lowest = last;
        weakest = q.id;
      }
    }
    return {
      id: topic.id,
      name: topic.name,
      color: topic.color,
      total: qs.length,
      attempted: tried.length,
      mastered,
      masteryPct: qs.length
        ? Math.round((mastered / qs.length) * 100)
        : 0,
      weakest,
    };
  });
}

export type FocusSuggestion = {
  id: string;
  name: string;
  masteryPct: number;
  reason: string;
};

// The single topic to study next: lowest mastery first, then the widest
// topic, then the original topic order as the deterministic tie-break.
export function focusSuggestion(
  topicStats: TopicMastery[],
): FocusSuggestion | null {
  if (topicStats.length === 0) return null;
  const ranked = topicStats
    .map((stat, order) => ({ stat, order }))
    .sort(
      (a, b) =>
        a.stat.masteryPct - b.stat.masteryPct ||
        b.stat.total - a.stat.total ||
        a.order - b.order,
    )[0].stat;
  const reason =
    ranked.attempted === 0
      ? `not started yet, ${ranked.total} question${
          ranked.total === 1 ? "" : "s"
        } waiting`
      : `${ranked.mastered} of ${ranked.total} mastered so far`;
  return {
    id: ranked.id,
    name: ranked.name,
    masteryPct: ranked.masteryPct,
    reason,
  };
}

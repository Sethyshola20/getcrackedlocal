import type { Question } from "../../entities/curriculum/model";
import { levels } from "../../entities/curriculum/labels.ts";
import { MASTERY_SCORE, type Progress } from "../../entities/learning/model.ts";

export type LevelEvidence = {
  level: string;
  attempted: number;
  passed: number;
};

export type LevelRecommendation = {
  level: string;
  rationale: string;
  evidence: LevelEvidence[];
};

// Per-difficulty snapshot behind the library's "find your level" strip.
// One entry per difficulty present in the catalog, ordered by the
// catalog's canonical level order (web/src/entities/curriculum/labels.ts);
// a difficulty outside that order would be kept last, in first-seen
// order, so nothing is silently dropped. Counts follow the existing
// conventions exactly: attempted like the library "practiced" filter and
// the knowledge map (progress row with at least one attempt,
// web/src/features/library/model.ts:103), passed under the shared
// MASTERY_SCORE rule. Passed only counts attempted questions, so
// evidence never claims more passes than attempts.
export function recommendLevel(
  questions: Question[],
  progress: Record<string, Progress>,
): LevelRecommendation | null {
  const order = new Map(levels.map((level, index) => [level, index]));
  const counts = new Map<string, { attempted: number; passed: number }>();
  for (const q of questions) {
    const count = counts.get(q.difficulty) ?? { attempted: 0, passed: 0 };
    const p = progress[q.id];
    if ((p?.attempts || 0) > 0) {
      count.attempted += 1;
      if ((p?.bestScore || 0) >= MASTERY_SCORE) count.passed += 1;
    }
    counts.set(q.difficulty, count);
  }
  const evidence: LevelEvidence[] = [...counts.entries()]
    .map(([level, count]) => ({ level, ...count }))
    .sort(
      (a, b) =>
        (order.get(a.level) ?? levels.length) -
        (order.get(b.level) ?? levels.length),
    );
  // No attempts anywhere (and no questions at all) — nothing to
  // recommend from.
  if (evidence.every((e) => e.attempted === 0)) return null;
  // Walk from the lowest difficulty: the first level that is not fully
  // cleared (every attempted question passed) is the edge. The level
  // below it is, by construction of the walk, fully cleared or absent
  // from the catalog.
  for (let i = 0; i < evidence.length; i++) {
    const e = evidence[i];
    if (e.attempted > 0 && e.passed === e.attempted) continue;
    const below = evidence[i - 1];
    const rationale =
      e.attempted === 0
        ? below
          ? `You cleared all ${below.passed} ${below.level} questions — ${e.level} is next.`
          : `You haven't attempted any ${e.level} questions yet — start there.`
        : `You passed ${e.passed} of ${e.attempted} ${e.level} questions — ${e.level} is your edge.`;
    return { level: e.level, rationale, evidence };
  }
  // Every level fully cleared: point at the highest one and say exactly
  // that — do not pretend there is more content.
  return {
    level: evidence[evidence.length - 1].level,
    rationale: "All levels cleared.",
    evidence,
  };
}

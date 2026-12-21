import type { Question, Topic } from "../../entities/curriculum/model";
import { levels } from "../../entities/curriculum/labels.ts";
import { MASTERY_SCORE, type Progress } from "../../entities/learning/model.ts";

// ---------------------------------------------------------------------------
// Mastery milestones, derived honestly from the current state.
//
// The platform already counts "Questions mastered" (a best score of at least
// MASTERY_SCORE, one definition shared by the library filter, the progress
// page and the knowledge map). Nothing ever MARKS the event: a learner who
// clears a whole topic or crosses a round number sees the counter move and
// nothing else. This module decides whether the current state carries a
// milestone worth surfacing, and which one — the strongest claim wins.
//
// The signature is the brief's (questions, progress, stats) plus `topics`:
// a topic-cleared milestone must NAME the topic and count the topics still
// uncleared, and neither lives in questions, progress or stats.
// ---------------------------------------------------------------------------

// The ladder of mastered-question counts worth marking, ascending.
export const MASTERED_RUNGS = [1, 10, 25, 50, 100, 180, 360];

export type TopicClearedMilestone = {
  kind: "topic-cleared";
  topicId: string;
  topicName: string;
  // How many topics with actual questions are not fully cleared yet.
  topicsUncleared: number;
  sentence: string;
};

export type CountRungMilestone = {
  kind: "count-rung";
  rung: number;
  sentence: string;
};

export type Milestone = TopicClearedMilestone | CountRungMilestone;

// FRESHNESS RULE (a design decision, stated): the model sees only the
// current state — nothing anywhere records WHEN a rung was crossed, so
// "you just reached 10" cannot be verified against history. Surfacing a
// rung forever would be memory theater; never surfacing one would hide
// real progress. The compromise: a rung is surfaced only while it is
// FRESH, defined as the learner having traveled less than 20% of the gap
// toward the NEXT rung. 12 mastered surfaces the 10-rung (2 of the 15-gap
// traveled); 21 does not (11 traveled — 25 is too close to celebrate a
// smaller number). Equivalently: the next rung is more than 80% of the
// gap away. Reaching exactly the 20% mark goes stale. The ladder's top
// rung has no next rung, so the rule cannot dim it — it stays surfacable
// for good, which is the honest reading of "you are at the end of the
// ladder". Topic-cleared milestones get no freshness rule at all: a
// passing bestScore is never timestamped, so "when was this topic
// cleared" is unknowable — no invented dates, so the claim simply stays
// up until the data changes.
function freshRung(mastered: number): number | null {
  for (let i = MASTERED_RUNGS.length - 1; i >= 0; i--) {
    const rung = MASTERED_RUNGS[i];
    if (mastered < rung) continue;
    const next = MASTERED_RUNGS[i + 1];
    if (next === undefined) return rung; // top of the ladder
    if (mastered - rung < (next - rung) * 0.2) return rung;
    // This rung is stale, and every rung below it is staler (the learner
    // is even further past them), so the walk can stop here.
    return null;
  }
  return null;
}

// Shared cleared semantics, counted exactly like the rest of the app:
// attempted = a progress row with at least one attempt (the library
// "practiced" filter and the knowledge map); passed = attempted AND
// bestScore >= MASTERY_SCORE (the placement evidence rule, so passed can
// never exceed attempted). A set of questions is cleared when there is at
// least one question and every one of them is both attempted and passed.
export function isCleared(
  questions: Question[],
  progress: Record<string, Progress>,
): boolean {
  return (
    questions.length > 0 &&
    questions.every(
      (q) =>
        (progress[q.id]?.attempts || 0) > 0 &&
        (progress[q.id]?.bestScore || 0) >= MASTERY_SCORE,
    )
  );
}

// The current milestone worth surfacing, or null — an account with nothing
// to say gets silence, not a confetti stand-in. Order of significance:
// 1. topic-cleared (the strongest claim the data supports),
// 2. the freshest count rung.
export function milestonesFromProgress(
  questions: Question[],
  progress: Record<string, Progress>,
  topics: Topic[],
  stats: { mastered: number },
): Milestone | null {
  // --- 1. Topic cleared -------------------------------------------------
  // A topic is cleared when EVERY question in it was attempted and passed.
  // Several cleared topics: surface the first in canonical topic order —
  // deterministic, same tie-break convention as focusSuggestion.
  const clearedIds = new Set<string>();
  for (const topic of topics) {
    if (
      isCleared(
        questions.filter((q) => q.topic === topic.id),
        progress,
      )
    ) {
      clearedIds.add(topic.id);
    }
  }
  const firstCleared = topics.find((t) => clearedIds.has(t.id));
  if (firstCleared) {
    // Topics still uncleared: only topics that actually contain questions
    // count — an empty topic is not a claim anyone can work on.
    const topicsUncleared = topics.filter(
      (t) =>
        !clearedIds.has(t.id) && questions.some((q) => q.topic === t.id),
    ).length;
    return {
      kind: "topic-cleared",
      topicId: firstCleared.id,
      topicName: firstCleared.name,
      topicsUncleared,
      sentence:
        topicsUncleared === 0
          ? `${firstCleared.name} fully mastered — the whole map is.`
          : `${firstCleared.name} fully mastered — ${topicsUncleared} topic${
              topicsUncleared === 1 ? "" : "s"
            } still uncleared.`,
    };
  }

  // --- 2. Count rung -----------------------------------------------------
  // The count comes from the platform's own stats — the same number the
  // "Questions mastered" stat displays — not a client-side recount. A
  // milestone sentence must never contradict the number above it.
  const rung = freshRung(stats.mastered);
  if (rung === null) return null;
  return {
    kind: "count-rung",
    rung,
    sentence:
      rung === 1 ? "First one mastered." : `Past the ${rung} mark.`,
  };
}

// ---------------------------------------------------------------------------
// Knowledge-map chips: per topic, the difficulty levels that are fully
// cleared, in the catalog's canonical level order (the same `levels` list
// placement.ts orders its evidence by).
// ---------------------------------------------------------------------------

export type ClearedLevelChip = {
  level: string;
  label: string; // "L2 cleared"
};

// One chip list per topic, aligned with the topics array (the same
// alignment contract as topicMastery, which the map renders from). A level
// earns its chip when EVERY question of that level+topic cell has been
// attempted and passed. That is deliberately stricter than placement's
// walk, which calls a level cleared while tolerating unattempted
// questions (it looks for your next edge; a chip is a claim about a whole
// cell). Only canonical levels get chips — an off-catalog difficulty has
// no L-number to show, and inventing "L0" would be a lie, so it is simply
// not chipped (the % label still renders).
export function clearedLevels(
  questions: Question[],
  progress: Record<string, Progress>,
  topics: Topic[],
): ClearedLevelChip[][] {
  return topics.map((topic) => {
    const qs = questions.filter((q) => q.topic === topic.id);
    const chips: ClearedLevelChip[] = [];
    for (const level of levels) {
      const atLevel = qs.filter((q) => q.difficulty === level);
      if (isCleared(atLevel, progress)) {
        chips.push({
          level,
          label: `L${levels.indexOf(level) + 1} cleared`,
        });
      }
    }
    return chips;
  });
}

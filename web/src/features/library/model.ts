import type { Question, Topic } from "../../entities/curriculum/model";
import { MASTERY_SCORE, type Progress } from "../../entities/learning/model.ts";
import { resolveReviewPace } from "../settings/pace.ts";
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

/**
 * One honest line about what the review pace does to FUTURE scheduling: the
 * pace scales only the intervals recorded from the next answers, it never
 * reschedules the dueAt rows already persisted, so the note says so whenever
 * the queue shown here carries existing due dates. Empty at the standard pace
 * (and for a missing or invalid pace, via the shared resolver) — no noise at
 * the default. The typed input is `unknown` because the note must stay silent
 * on exactly the malformed values the resolver folds back to standard.
 */
export function paceForecastNote(stats: ReviewStats, pace: unknown): string {
  const resolved = resolveReviewPace(pace);
  if (resolved === 100) return "";
  const base =
    resolved === 50
      ? "Gentle pace: questions return ~50% sooner after your next answers."
      : "Aggressive pace: new intervals stretch ~50% longer.";
  const existing =
    stats.dueNow + stats.forecast.reduce((total, day) => total + day.count, 0);
  return existing ? `${base} Existing due dates are unchanged.` : base;
}

export function selectQuestions(
  questions: Question[],
  topics: Topic[],
  progress: Record<string, Progress>,
  filters: QuestionFilters,
  now: number,
  notes?: Record<string, { body: string }>,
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
      !(
        `${q.title} ${q.tags.join(" ")} ${names.get(q.topic) || ""}`
          .toLowerCase()
          .includes(search) ||
        (notes?.[q.id]?.body ?? "").toLowerCase().includes(search)
      )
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

/**
 * Excerpts behind the "matched via your note" chip: maps questionId → a
 * windowed excerpt of the note body, but ONLY for questions whose note
 * matched the search while their title/tags/topic name did not. A title hit
 * needs no excerpt — the row already shows why it surfaced. With no notes or
 * an empty search the map is empty and nothing renders.
 */
export function noteOnlyExcerpts(
  questions: Question[],
  topics: Topic[],
  search: string,
  notes: Record<string, { body: string }> | undefined,
): Record<string, string> {
  const needle = (search || "").toLowerCase();
  if (!needle || !notes) return {};
  const names = new Map(topics.map((t) => [t.id, t.name]));
  const excerpts: Record<string, string> = {};
  for (const q of questions) {
    if (
      `${q.title} ${q.tags.join(" ")} ${names.get(q.topic) || ""}`
        .toLowerCase()
        .includes(needle)
    )
      continue;
    const body = notes[q.id]?.body ?? "";
    // Lowercase for the match index, slice the original — same known drift
    // for input whose lowercase changes length as the search modal's snippet.
    const at = body.toLowerCase().indexOf(needle);
    if (at < 0) continue;
    excerpts[q.id] = noteExcerpt(body, at, needle.length);
  }
  return excerpts;
}

// Windowing mirrors the search modal's snippet math on purpose, NARROWER by
// design: rows are denser here than modal rows, so ~100 characters centered
// on the START of the first match (a match longer than the window kept
// whole, ellipses marking clipped ends). search/model.ts uses 120/60 — the
// same note shows a slightly different excerpt in the modal vs this row.
// search/model.ts sits outside this feature's edit surface, so the twelve
// lines of pure string math are mirrored here rather than imported across
// features.
const NOTE_EXCERPT_WIDTH = 100;
const NOTE_EXCERPT_CONTEXT = 50;

function noteExcerpt(
  body: string,
  matchStart: number,
  matchLength: number,
): string {
  if (body.length <= NOTE_EXCERPT_WIDTH) return body;
  const start = Math.max(0, matchStart - NOTE_EXCERPT_CONTEXT);
  const end = Math.min(
    body.length,
    Math.max(start + NOTE_EXCERPT_WIDTH, matchStart + matchLength),
  );
  return (
    (start > 0 ? "…" : "") +
    body.slice(start, end) +
    (end < body.length ? "…" : "")
  );
}

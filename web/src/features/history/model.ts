import type { Attempt } from "../../entities/learning/model";

export type AttemptFilters = {
  topic?: string;
  minScore?: number;
  maxScore?: number;
};

export type AttemptDay = {
  dayLabel: string;
  attempts: Attempt[];
};

export type AttemptSummary = {
  count: number;
  average: number;
  best: number;
  topicsTouched: number;
};

const DAY_MS = 24 * 60 * 60 * 1000;
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

const startOfLocalDay = (ms: number) => {
  const date = new Date(ms);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
};

const labelForDay = (day: number) => {
  const date = new Date(day);
  return `${WEEKDAYS[date.getDay()]} ${date.getDate()} ${MONTHS[date.getMonth()]}`;
};

/** Groups attempts into calendar days (local time), newest day first and
 * newest attempt first within a day. Attempts with an unparseable
 * createdAt are left out — there is no honest day to place them in. */
export function groupAttemptsByDay(
  attempts: Attempt[],
  now: number = Date.now(),
): AttemptDay[] {
  const today = startOfLocalDay(now);
  const buckets = new Map<number, { time: number; attempt: Attempt }[]>();
  for (const attempt of attempts) {
    const time = Date.parse(attempt.createdAt);
    if (!Number.isFinite(time)) continue;
    const day = startOfLocalDay(time);
    const bucket = buckets.get(day);
    if (bucket) bucket.push({ time, attempt });
    else buckets.set(day, [{ time, attempt }]);
  }
  return [...buckets.keys()]
    .sort((a, b) => b - a)
    .map((day) => {
      const attemptsOf = buckets.get(day)!;
      attemptsOf.sort((a, b) => b.time - a.time);
      return {
        dayLabel:
          day === today
            ? "Today"
            : day === startOfLocalDay(now - DAY_MS)
              ? "Yesterday"
              : labelForDay(day),
        attempts: attemptsOf.map((entry) => entry.attempt),
      };
    });
}

export function summarizeAttempts(attempts: Attempt[]): AttemptSummary {
  let total = 0;
  let best = 0;
  let graded = 0;
  const topics = new Set<string>();
  for (const attempt of attempts) {
    // Pending attempts carry the domain's Pending sentinel (-1) until the
    // learner self-assesses; they are practice, not scores, so they stay
    // out of the average and the best.
    if (attempt.score < 0) {
      topics.add(attempt.topic);
      continue;
    }
    total += attempt.score;
    if (attempt.score > best) best = attempt.score;
    graded++;
    topics.add(attempt.topic);
  }
  return {
    count: attempts.length,
    average: graded ? Math.round(total / graded) : 0,
    best,
    topicsTouched: topics.size,
  };
}

export function filterAttempts(
  attempts: Attempt[],
  filters: AttemptFilters,
): Attempt[] {
  const matches = attempts.filter((attempt) => {
    if (filters.topic && attempt.topic !== filters.topic) return false;
    // Pending attempts (-1, awaiting self-assessment) are neither passed nor
    // struggled: they only surface under "All scores".
    if (attempt.score < 0 && (filters.minScore !== undefined || filters.maxScore !== undefined))
      return false;
    if (filters.minScore !== undefined && attempt.score < filters.minScore)
      return false;
    if (filters.maxScore !== undefined && attempt.score > filters.maxScore)
      return false;
    return true;
  });
  return matches
    .map((attempt) => ({
      time: Date.parse(attempt.createdAt),
      attempt,
    }))
    .sort((a, b) => {
      // Unparseable dates sort last instead of poisoning the comparison.
      const ta = Number.isFinite(a.time) ? a.time : -Infinity;
      const tb = Number.isFinite(b.time) ? b.time : -Infinity;
      return tb - ta;
    })
    .map((entry) => entry.attempt);
}

/** Appends a fetched history page to the attempts already on screen,
 * dropping rows whose id is already in seenIds. A retried load, a double
 * click, or a page that overlaps a refreshed bootstrap window therefore
 * cannot duplicate or reorder a row: existing rows keep their order and
 * new rows are appended at the end (the API pages newest-first). Neither
 * input is mutated, so the shared workspace snapshot stays pristine. */
export function mergeAttemptPages(
  existing: Attempt[],
  incoming: Attempt[],
  seenIds: Set<number>,
): Attempt[] {
  const merged = [...existing];
  const seen = new Set(seenIds);
  for (const attempt of incoming) {
    if (seen.has(attempt.id)) continue;
    seen.add(attempt.id);
    merged.push(attempt);
  }
  return merged;
}

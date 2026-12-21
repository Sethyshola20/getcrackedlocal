import type { Attempt } from "../../entities/learning/model";

// Timezone handling: attempts carry createdAt as an ISO UTC timestamp, but
// the learner's rhythm is local — "I focus at 6am" means 6am where they are.
// Every bucket therefore converts through Date and reads the LOCAL getters
// (getHours / getDay). An attempt whose timestamp cannot be parsed has no
// honest hour or weekday and stays out of every bucket.
//
// Pending attempts (the domain's sentinel score of -1, awaiting
// self-assessment) are real practice but not scores, so — like
// summarizeAttempts — they are kept out of every average and out of the
// sample counts the minimum-sample gate measures. They still count toward
// the busiest weekday, which is about when practice happened, not how it
// was graded.

/** Smallest sample a bucket needs before the card may say anything about
 * it. Below this the honest answer is "not enough data", never a number. */
export const MIN_BUCKET_ATTEMPTS = 5;

export type HourBucket = {
  /** Local hour of day, 0–23. The bucket covers [hour, hour + 1). */
  hour: number;
  count: number;
  average: number;
};

export type RhythmByHour = {
  /** Only buckets meeting MIN_BUCKET_ATTEMPTS, ascending by hour. */
  buckets: HourBucket[];
  /** Highest average; ties break by volume, then earlier hour. Null when
   * no bucket qualifies — thin data never becomes a claim. */
  best: HourBucket | null;
};

export type FormatBucket = {
  format: string;
  count: number;
  average: number;
};

export type RhythmByFormat = {
  /** Only buckets meeting MIN_BUCKET_ATTEMPTS, most practiced first. */
  buckets: FormatBucket[];
  /** Highest average; ties break by volume, then format name. */
  best: FormatBucket | null;
};

export type RhythmSummary = {
  /** Median elapsedSeconds across attempts with a measured duration
   * (elapsedSeconds > 0) — robust against one marathon answer skewing the
   * picture the way a mean would not. Null when nothing was timed. */
  medianSeconds: number | null;
  /** Local weekday ("Sun"…"Sat") with the most attempts. Ties break by the
   * earlier weekday. Null when no attempt has a usable timestamp. */
  busiestDay: string | null;
};

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** Rounds a bucket's total to the same integer scale the summary band uses. */
const averageScore = (total: number, count: number) =>
  Math.round(total / count);

type Accumulator = { count: number; total: number };

const pickBest = <T extends { count: number; average: number }>(
  buckets: T[],
  nameOf: (bucket: T) => string,
): T | null =>
  buckets.length
    ? [...buckets].sort(
        (a, b) =>
          b.average - a.average ||
          b.count - a.count ||
          nameOf(a).localeCompare(nameOf(b)),
      )[0]
    : null;

/** Groups graded attempts by LOCAL hour of day. A bucket is only returned
 * once it holds MIN_BUCKET_ATTEMPTS graded attempts — until then the hour
 * is claimed by chance, not rhythm. */
export function rhythmByHour(attempts: Attempt[]): RhythmByHour {
  const buckets = new Map<number, Accumulator>();
  for (const attempt of attempts) {
    if (attempt.score < 0) continue;
    const time = Date.parse(attempt.createdAt);
    if (!Number.isFinite(time)) continue;
    const hour = new Date(time).getHours();
    const bucket = buckets.get(hour);
    if (bucket) {
      bucket.count++;
      bucket.total += attempt.score;
    } else buckets.set(hour, { count: 1, total: attempt.score });
  }
  const qualifying = [...buckets.entries()]
    .map(([hour, { count, total }]) => ({
      hour,
      count,
      average: averageScore(total, count),
    }))
    .filter((bucket) => bucket.count >= MIN_BUCKET_ATTEMPTS)
    .sort((a, b) => a.hour - b.hour);
  return {
    buckets: qualifying,
    best: pickBest(qualifying, (bucket) => String(bucket.hour)),
  };
}

/** Groups graded attempts by question format via the questionId → format
 * map the page builds from its workspace questions. Attempts whose question
 * is missing from the map (or whose format value is empty) are tolerated —
 * skipped, never guessed into a format they may not belong to. A format
 * value outside the known set still aggregates under its own name. */
export function rhythmByFormat(
  attempts: Attempt[],
  questionFormatById: Record<string, string>,
): RhythmByFormat {
  const buckets = new Map<string, Accumulator>();
  for (const attempt of attempts) {
    if (attempt.score < 0) continue;
    const format = questionFormatById[attempt.questionId];
    if (!format) continue;
    const bucket = buckets.get(format);
    if (bucket) {
      bucket.count++;
      bucket.total += attempt.score;
    } else buckets.set(format, { count: 1, total: attempt.score });
  }
  const qualifying = [...buckets.entries()]
    .map(([format, { count, total }]) => ({
      format,
      count,
      average: averageScore(total, count),
    }))
    .filter((bucket) => bucket.count >= MIN_BUCKET_ATTEMPTS)
    .sort((a, b) => b.count - a.count || a.format.localeCompare(b.format));
  return {
    buckets: qualifying,
    best: pickBest(qualifying, (bucket) => bucket.format),
  };
}

export function rhythmSummary(attempts: Attempt[]): RhythmSummary {
  const durations = attempts
    .filter((attempt) => attempt.elapsedSeconds > 0)
    .map((attempt) => attempt.elapsedSeconds)
    .sort((a, b) => a - b);
  // Odd count: the middle value. Even count: the mean of the two middle
  // values, rounded to the second the card can honestly display.
  const medianSeconds = durations.length
    ? durations.length % 2
      ? durations[(durations.length - 1) / 2]
      : Math.round(
          (durations[durations.length / 2 - 1] +
            durations[durations.length / 2]) /
            2,
        )
    : null;

  const days = new Map<number, number>();
  for (const attempt of attempts) {
    const time = Date.parse(attempt.createdAt);
    if (!Number.isFinite(time)) continue;
    const day = new Date(time).getDay();
    days.set(day, (days.get(day) ?? 0) + 1);
  }
  const busiestDay = days.size
    ? WEEKDAYS[
        [...days.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0]
      ]
    : null;

  return { medianSeconds, busiestDay };
}

/** Formats a duration for display, e.g. 65 → "1m 05s", 3700 → "1h 01m".
 * Lives here because both the attempts list and the rhythm card show the
 * same numbers in the same shape. */
export const elapsedLabel = (seconds: number) => {
  const minutes = Math.floor(seconds / 60);
  if (minutes >= 60) {
    const hours = Math.floor(minutes / 60);
    return `${hours}h ${String(minutes % 60).padStart(2, "0")}m`;
  }
  return minutes
    ? `${minutes}m ${String(seconds % 60).padStart(2, "0")}s`
    : `${seconds}s`;
};

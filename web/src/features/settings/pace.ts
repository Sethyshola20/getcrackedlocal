export type ReviewPace = 50 | 100 | 150;

export const REVIEW_PACE_OPTIONS = [
  { value: 50, label: "Gentle" },
  { value: 100, label: "Standard" },
  { value: 150, label: "Aggressive" },
] as const satisfies readonly { value: ReviewPace; label: string }[];

/** Pure pace resolution: an exact allowed percent wins, anything else is the standard pace. */
export function resolveReviewPace(value: unknown): ReviewPace {
  return value === 50 || value === 100 || value === 150 ? value : 100;
}

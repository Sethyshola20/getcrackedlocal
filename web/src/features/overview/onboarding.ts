// The "getting started" checklist for the overview page: four steps that
// walk a new learner from first answer to a two-day habit. Pure data,
// like knowledge.ts — every step derives from real workspace state,
// never from a fake countdown or a hard-coded onboarding flag.

export type OnboardingStepId = "answer" | "note" | "review" | "streak";

export type OnboardingStep = {
  id: OnboardingStepId;
  label: string;
  done: boolean;
  hint: string;
};

// The slice of the bootstrap snapshot (web/src/features/workspace/model.ts)
// the checklist reads: the attempt counters and streak from stats
// (model.ts:26-27) and the saved-notes map (model.ts:18).
export type OnboardingData = {
  stats: { attempts: number; streak: number };
  notes: Record<string, unknown>;
};

export function onboardingSteps(data: OnboardingData): OnboardingStep[] {
  const { stats, notes } = data;
  return [
    {
      id: "answer",
      label: "Answer your first question",
      // A first answer is any recorded attempt (model.ts:26).
      done: stats.attempts >= 1,
      hint: "Pick any question and think it through — every attempt counts.",
    },
    {
      id: "note",
      label: "Leave yourself a private note",
      // Notes live in the bootstrap map, keyed by question id (model.ts:18).
      done: Object.keys(notes).length > 0,
      hint: "Open a question and write something only future you will read.",
    },
    {
      id: "review",
      // The snapshot cannot prove a review session was started, so the
      // label only promises what attempts can prove: coming back a second
      // time (model.ts:26).
      label: "Answer two questions",
      done: stats.attempts >= 2,
      hint: "Your second answer opens up reviews and streaks.",
    },
    {
      id: "streak",
      label: "Practice two days in a row",
      // The streak counter already encodes consecutive-day practice (model.ts:27).
      done: stats.streak >= 2,
      hint: "Come back tomorrow — a second day turns practice into a habit.",
    },
  ];
}

// The checklist renders only while at least one step is still open;
// once every step is done the page returns to its normal state.
export function allOnboardingDone(steps: OnboardingStep[]): boolean {
  return steps.every((step) => step.done);
}

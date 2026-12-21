import { Check, Circle } from "lucide-react";
import { Link } from "react-router-dom";
import { useOverlays } from "../../shared/state/OverlayProvider";
import { SectionHeading } from "../../shared/ui/SectionHeading";
import { useWorkspace } from "../workspace/WorkspaceProvider";
import { allOnboardingDone, onboardingSteps } from "./onboarding";

// Small inline action affordance, quieter than the shared .button (which
// is a full 38px hero action). Same token palette, scaled to the row.
const chipStyle = {
  fontSize: 10,
  fontWeight: 500,
  padding: "5px 11px",
  borderRadius: 5,
  border: "1px solid var(--border-strong)",
  background: "var(--hover)",
  color: "var(--text-2)",
  whiteSpace: "nowrap",
  textDecoration: "none",
  cursor: "pointer",
} as const;

// Where each step sends the learner. A review session IS practice
// (session("due")), so review and the plain sessions only differ in topic.
function StepAction({
  step,
  session,
}: {
  step: { id: string };
  session: (topic?: string) => void;
}) {
  switch (step.id) {
    case "answer":
      return (
        <button style={chipStyle} onClick={() => session()}>
          Practice now
        </button>
      );
    case "note":
      // The note panel lives on the question page, so the library is the door.
      return (
        <Link style={chipStyle} to="/questions">
          Open a question
        </Link>
      );
    case "review":
      return (
        <button style={chipStyle} onClick={() => session("due")}>
          Review due
        </button>
      );
    case "streak":
      return (
        <button style={chipStyle} onClick={() => session()}>
          Practice again
        </button>
      );
  }
}

export function OnboardingCard() {
  const { data } = useWorkspace();
  const { session } = useOverlays();
  // Guests see nothing — the page's existing signed-out handling stays.
  if (!data.user) return null;
  const steps = onboardingSteps(data);
  // All done -> the page returns to its normal state, no empty card.
  if (allOnboardingDone(steps)) return null;
  const doneCount = steps.filter((step) => step.done).length;
  return (
    <section role="group" aria-label="Getting started" style={{ marginTop: 30 }}>
      <SectionHeading
        title="Getting started"
        description="Four small moves that make the workspace yours."
        action={
          <span
            style={{
              fontSize: 10,
              fontFamily: "var(--mono)",
              color: "var(--muted)",
            }}
          >
            {doneCount} of {steps.length} done
          </span>
        }
      />
      <div
        style={{
          background: "var(--panel)",
          border: "1px solid var(--border)",
          borderRadius: 7,
          padding: "2px 16px",
        }}
      >
        {steps.map((step, index) => (
          <div
            key={step.id}
            style={{
              display: "flex",
              alignItems: "center",
              gap: 12,
              padding: "11px 0",
              borderTop: index === 0 ? undefined : "1px solid var(--border)",
            }}
          >
            {step.done ? (
              <Check
                size={14}
                aria-hidden="true"
                style={{ color: "var(--success)", flexShrink: 0 }}
              />
            ) : (
              <Circle
                size={14}
                aria-hidden="true"
                style={{ color: "var(--muted)", flexShrink: 0 }}
              />
            )}
            <div style={{ flex: 1, minWidth: 0 }}>
              <div
                style={{
                  fontSize: 12,
                  fontWeight: step.done ? 400 : 450,
                  color: step.done ? "var(--muted)" : "var(--text)",
                }}
              >
                {step.label}
              </div>
              {!step.done && (
                <div
                  style={{
                    fontSize: 10,
                    lineHeight: 1.5,
                    marginTop: 3,
                    color: "var(--muted)",
                  }}
                >
                  {step.hint}
                </div>
              )}
            </div>
            {!step.done && <StepAction step={step} session={session} />}
          </div>
        ))}
      </div>
    </section>
  );
}

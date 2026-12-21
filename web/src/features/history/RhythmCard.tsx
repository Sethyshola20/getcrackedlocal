import { Clock, Shapes, Timer } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { CSSProperties } from "react";
import type { Attempt } from "../../entities/learning/model";
import { formats } from "../../entities/curriculum/labels";
import {
  elapsedLabel,
  rhythmByFormat,
  rhythmByHour,
  rhythmSummary,
} from "./rhythm";

// The card speaks only when the data can back it up: each insight is added
// only if its model returned a claim, and the whole card stays out of the
// page when none did. No data → no card, never an empty promise.
type Insight = {
  label: string;
  icon: LucideIcon;
  value: string;
  sub: string;
};

/** [hour, hour + 1) window in 24h notation; 24:00 is the end of the day,
 * so the 23:00 bucket reads "23:00–24:00" rather than wrapping to 00:00. */
const hourWindow = (hour: number) =>
  `${String(hour).padStart(2, "0")}:00–${String(hour + 1).padStart(2, "0")}:00`;

const insightCount = (count: number) =>
  `${count} attempt${count === 1 ? "" : "s"}`;

const cardStyle: CSSProperties = {
  background: "var(--panel)",
  border: "1px solid var(--border)",
  borderRadius: 12,
  overflow: "hidden",
  marginBottom: 12,
};

const cardHeaderStyle: CSSProperties = {
  display: "flex",
  justifyContent: "space-between",
  alignItems: "center",
  gap: 12,
  padding: "9px 14px",
  background: "var(--panel2)",
  borderBottom: "1px solid var(--border)",
};

const cardTitleStyle: CSSProperties = {
  margin: 0,
  fontSize: 11,
  fontWeight: 600,
  letterSpacing: "0.08em",
  textTransform: "uppercase",
  color: "var(--muted)",
};

const cardNoteStyle: CSSProperties = {
  color: "var(--muted)",
  fontSize: 11,
  letterSpacing: "0.08em",
  textTransform: "uppercase",
};

const cellStyle: CSSProperties = {
  flex: "1 1 200px",
  minWidth: 0,
  padding: "13px 16px 15px",
};

const cellLabelStyle: CSSProperties = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: 8,
  fontSize: 9,
  letterSpacing: "0.08em",
  textTransform: "uppercase",
  color: "var(--text-3)",
};

const cellValueStyle: CSSProperties = {
  marginTop: 8,
  fontSize: 19,
  fontWeight: 500,
  letterSpacing: "-0.4px",
  color: "var(--text)",
  fontVariantNumeric: "tabular-nums",
};

const cellSubStyle: CSSProperties = {
  marginTop: 5,
  fontSize: 11,
  color: "var(--muted)",
};

export function RhythmCard({
  attempts,
  questionFormatById,
}: {
  attempts: Attempt[];
  questionFormatById: Record<string, string>;
}) {
  const hour = rhythmByHour(attempts).best;
  const format = rhythmByFormat(attempts, questionFormatById).best;
  const summary = rhythmSummary(attempts);

  const insights: Insight[] = [];
  if (hour)
    insights.push({
      label: "Most insightful hour",
      icon: Clock,
      value: hourWindow(hour.hour),
      sub: `${insightCount(hour.count)} · ${hour.average}% average score`,
    });
  if (format)
    insights.push({
      label: "Strongest format",
      icon: Shapes,
      // Unknown-to-the-labels format values fall back to their raw name
      // instead of vanishing from a card that just claimed them.
      value: formats[format.format] ?? format.format,
      sub: `${insightCount(format.count)} · ${format.average}% average score`,
    });
  if (summary.medianSeconds !== null)
    insights.push({
      label: "Average time to answer",
      icon: Timer,
      value: elapsedLabel(summary.medianSeconds),
      sub: `Median across ${insightCount(
        attempts.filter((a) => a.elapsedSeconds > 0).length,
      )}`,
    });

  if (!insights.length) return null;

  return (
    <section aria-labelledby="practice-rhythm-heading" style={cardStyle}>
      <header style={cardHeaderStyle}>
        <h2 id="practice-rhythm-heading" style={cardTitleStyle}>
          Your practice rhythm
        </h2>
        <span style={cardNoteStyle}>in your local time</span>
      </header>
      <div style={{ display: "flex", flexWrap: "wrap" }}>
        {insights.map(({ label, icon: Icon, value, sub }) => (
          <div key={label} style={cellStyle}>
            <div style={cellLabelStyle}>
              <span>{label}</span>
              <Icon size={13} strokeWidth={1.5} color="var(--dim)" />
            </div>
            <div style={cellValueStyle}>{value}</div>
            <div style={cellSubStyle}>{sub}</div>
          </div>
        ))}
      </div>
    </section>
  );
}

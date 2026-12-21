import { REVIEW_PACE_OPTIONS, resolveReviewPace } from "../../settings/pace.ts";
import { paceForecastNote, type ReviewStats } from "../model.ts";

const BAR_AREA = 42;
const dayLabel = (dayOffset: number) => `+${dayOffset}d`;

export function ReviewQueue({
  stats,
  pace,
}: {
  stats: ReviewStats;
  pace?: number;
}) {
  const tallest = Math.max(...stats.forecast.map((d) => d.count));
  const note = paceForecastNote(stats, pace);
  const label = REVIEW_PACE_OPTIONS.find(
    (option) => option.value === resolveReviewPace(pace),
  )?.label;
  return (
    <>
      <div
        role="group"
        aria-label="Review queue"
        style={{
          display: "flex",
          alignItems: "stretch",
          gap: 26,
          border: "1px solid var(--border)",
          background: "var(--panel)",
          padding: "15px 18px",
          marginBottom: note ? 9 : 27,
        }}
      >
        <div style={{ display: "flex", flexDirection: "column", gap: 9 }}>
          <div className="eyebrow">
            <span className="eyebrow-line" />
            {label && label !== "Standard"
              ? `REVIEW QUEUE · ${label.toUpperCase()} PACE`
              : "REVIEW QUEUE"}
          </div>
          <div
            style={{
              fontSize: 24,
              letterSpacing: "-1px",
              lineHeight: 1.15,
              fontVariantNumeric: "tabular-nums",
            }}
          >
            {stats.dueNow}{" "}
            <span style={{ fontSize: 10, color: "var(--muted)" }}>due now</span>
          </div>
          <div
            style={{
              fontSize: 9,
              letterSpacing: "1.2px",
              color: stats.overdue ? "var(--text)" : "var(--muted)",
            }}
          >
            {stats.overdue} OVERDUE · {stats.dueToday} DUE TODAY
          </div>
        </div>
        {/* Layout wrapper only: each column carries its own `title` tooltip
            and day label, and the surrounding group is labelled "Review
            queue". An aria-label here sat on a roleless div (invalid ARIA). */}
        <div
          style={{
            flex: 1,
            display: "flex",
            alignItems: "flex-end",
            gap: 7,
          }}
        >
          {stats.forecast.map((day) => (
            <div
              key={day.dayOffset}
              title={`${day.count} due in ${day.dayOffset} day${day.dayOffset !== 1 ? "s" : ""}`}
              style={{
                flex: 1,
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                gap: 5,
                borderTop: "1px solid var(--border)",
                paddingTop: 10,
                minWidth: 0,
              }}
            >
              <div
                style={{
                  width: "100%",
                  height: BAR_AREA,
                  display: "flex",
                  alignItems: "flex-end",
                }}
              >
                <div
                  style={{
                    width: "100%",
                    height: `${tallest ? (day.count / tallest) * 100 : 0}%`,
                    background:
                      day.count && day.count === tallest
                        ? "var(--text)"
                        : "var(--panel2)",
                    borderTop: "1px solid var(--border)",
                  }}
                />
              </div>
              <div
                style={{
                  fontSize: 8,
                  letterSpacing: "0.6px",
                  color: day.count ? "var(--text)" : "var(--muted)",
                  fontVariantNumeric: "tabular-nums",
                }}
              >
                {day.count}
              </div>
              <div
                style={{
                  fontFamily: "var(--mono)",
                  fontSize: 8,
                  color: "var(--muted)",
                  letterSpacing: "0.8px",
                }}
              >
                {dayLabel(day.dayOffset)}
              </div>
            </div>
          ))}
        </div>
      </div>
      {note ? (
        <div style={{ fontSize: 12, color: "var(--muted)", marginBottom: 27 }}>
          {note}
        </div>
      ) : null}
    </>
  );
}

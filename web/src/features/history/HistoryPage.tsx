import { ChevronDown, History, Target, Trophy } from "lucide-react";
import { useState } from "react";
import type { CSSProperties } from "react";
import { Link } from "react-router-dom";
import { useOverlays } from "../../shared/state/OverlayProvider";
import { Button } from "../../shared/ui/Button";
import { Empty } from "../../shared/ui/Empty";
import { Stat } from "../../shared/ui/Stat";
import { useWorkspace } from "../workspace/WorkspaceProvider";
import {
  filterAttempts,
  groupAttemptsByDay,
  summarizeAttempts,
} from "./model";

const PREVIEW_ROWS = 8;
const DAYS_STEP = 14;
const PASS_MARK = 60;

const timeOfDay = (createdAt: string) => {
  const date = new Date(createdAt);
  const hh = String(date.getHours()).padStart(2, "0");
  const mm = String(date.getMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
};

const elapsedLabel = (seconds: number) => {
  const minutes = Math.floor(seconds / 60);
  if (minutes >= 60) {
    const hours = Math.floor(minutes / 60);
    return `${hours}h ${String(minutes % 60).padStart(2, "0")}m`;
  }
  return minutes
    ? `${minutes}m ${String(seconds % 60).padStart(2, "0")}s`
    : `${seconds}s`;
};

const chipStyle = (score: number): CSSProperties => ({
  color: score >= PASS_MARK ? "var(--success)" : "var(--muted)",
  background: "var(--panel2)",
  border: "1px solid var(--border)",
  borderRadius: 999,
  padding: "3px 0",
  width: 48,
  textAlign: "center",
  fontSize: 12,
  fontWeight: 600,
  flexShrink: 0,
});

const BANDS = {
  all: {},
  struggled: { maxScore: 59 },
  passed: { minScore: 60 },
} as const;

const PageHeading = () => (
  <div className="page-heading">
    <div>
      <div className="eyebrow">YOUR PRACTICE RECORD</div>
      <h1>Where your time went.</h1>
      <p>
        Your most recent attempts, grouped by day. A record worth studying is
        one you can actually browse.
      </p>
    </div>
  </div>
);

export function HistoryPage() {
  const { data } = useWorkspace();
  const { session } = useOverlays();
  const [topic, setTopic] = useState("");
  const [band, setBand] = useState<keyof typeof BANDS>("all");
  const [visibleDays, setVisibleDays] = useState(DAYS_STEP);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  const attempts = data.attempts;
  const topicsById = new Map(data.topics.map((t) => [t.id, t]));
  const touchedTopics = new Set(attempts.map((a) => a.topic));
  const topicOptions = data.topics.filter((t) => touchedTopics.has(t.id));

  const summary = summarizeAttempts(attempts);
  const filtered = filterAttempts(attempts, {
    topic: topic || undefined,
    ...BANDS[band],
  });
  const groups = groupAttemptsByDay(filtered);
  const shown = groups.slice(0, visibleDays);

  if (!attempts.length)
    return (
      <>
        <PageHeading />
        <Empty
          icon={History}
          title="Your history starts with the first attempt."
          description="Practice a question and every attempt lands here, grouped by day, with the score you earned and the time it took."
          action={<Button onClick={() => session()}>Practice a session</Button>}
        />
      </>
    );

  const toggle = (label: string) =>
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(label)) next.delete(label);
      else next.add(label);
      return next;
    });

  return (
    <>
      <PageHeading />
      <div className="stats-grid">
        <Stat
          label="Attempts logged"
          value={String(attempts.length)}
          icon={History}
          sub={
            attempts.length >= 50
              ? "Your 50 most recent attempts."
              : `${summary.topicsTouched} topic${summary.topicsTouched === 1 ? "" : "s"} touched`
          }
        />
        <Stat
          label="Average score"
          value={String(summary.average)}
          suffix="%"
          icon={Target}
          sub="Across everything you have practiced."
        />
        <Stat
          label="Best score"
          value={String(summary.best)}
          suffix="%"
          icon={Trophy}
          sub={
            summary.best >= PASS_MARK
              ? "Proof it can be done."
              : "The next attempt is yours to take."
          }
        />
      </div>
      <div
        style={{
          display: "flex",
          gap: 10,
          alignItems: "center",
          flexWrap: "wrap",
          margin: "18px 0 14px",
        }}
      >
        <label className="filter-select">
          <span className="sr-only">Topic</span>
          <select
            aria-label="Filter by topic"
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
          >
            <option value="">All topics</option>
            {topicOptions.map((t) => (
              <option value={t.id} key={t.id}>
                {t.name}
              </option>
            ))}
          </select>
          <ChevronDown size={14} />
        </label>
        <label className="filter-select">
          <span className="sr-only">Score band</span>
          <select
            aria-label="Filter by score band"
            value={band}
            onChange={(e) => setBand(e.target.value as keyof typeof BANDS)}
          >
            <option value="all">All scores</option>
            <option value="struggled">Struggled · below 60</option>
            <option value="passed">Passed · 60 and up</option>
          </select>
          <ChevronDown size={14} />
        </label>
        <span style={{ color: "var(--muted)", fontSize: 12 }}>
          {filtered.length === attempts.length
            ? `${attempts.length} attempt${attempts.length === 1 ? "" : "s"}`
            : `${filtered.length} of ${attempts.length} attempts`}
        </span>
      </div>
      {groups.length ? (
        <>
          {shown.map((group) => {
            const isOpen = expanded.has(group.dayLabel);
            const rows = isOpen
              ? group.attempts
              : group.attempts.slice(0, PREVIEW_ROWS);
            return (
              <section
                key={group.dayLabel}
                style={{
                  background: "var(--panel)",
                  border: "1px solid var(--border)",
                  borderRadius: 12,
                  overflow: "hidden",
                  marginBottom: 12,
                }}
              >
                <header
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    padding: "9px 14px",
                    background: "var(--panel2)",
                    borderBottom: "1px solid var(--border)",
                    fontSize: 11,
                    letterSpacing: "0.08em",
                    textTransform: "uppercase",
                    color: "var(--muted)",
                  }}
                >
                  <span>{group.dayLabel}</span>
                  <span>
                    {group.attempts.length} attempt
                    {group.attempts.length === 1 ? "" : "s"}
                  </span>
                </header>
                {rows.map((a, i) => {
                  const t = topicsById.get(a.topic);
                  return (
                    <div
                      key={a.id}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 12,
                        padding: "10px 14px",
                        borderTop: i ? "1px solid var(--border)" : undefined,
                        fontSize: 13,
                      }}
                    >
                      <span style={chipStyle(a.score)}>{a.score}%</span>
                      <Link
                        to={`/questions/${a.questionId}`}
                        style={{
                          color: "var(--text)",
                          fontWeight: 600,
                          flex: 1,
                          minWidth: 0,
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {a.title}
                      </Link>
                      <span
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 6,
                          color: "var(--muted)",
                          fontSize: 12,
                          flexShrink: 0,
                        }}
                      >
                        {t && (
                          <i
                            style={{
                              display: "inline-block",
                              width: 7,
                              height: 7,
                              borderRadius: 999,
                              background: t.color,
                            }}
                          />
                        )}
                        {t ? t.short || t.name : a.topic}
                      </span>
                      <span style={{ color: "var(--muted)", flexShrink: 0 }}>
                        {timeOfDay(a.createdAt)}
                      </span>
                      {a.elapsedSeconds > 0 && (
                        <span style={{ color: "var(--muted)", flexShrink: 0 }}>
                          {elapsedLabel(a.elapsedSeconds)}
                        </span>
                      )}
                    </div>
                  );
                })}
                {!isOpen && group.attempts.length > PREVIEW_ROWS && (
                  <button
                    onClick={() => toggle(group.dayLabel)}
                    style={{
                      width: "100%",
                      padding: "8px 14px",
                      borderTop: "1px solid var(--border)",
                      color: "var(--muted)",
                      fontSize: 12,
                      textAlign: "left",
                    }}
                  >
                    Show {group.attempts.length - PREVIEW_ROWS} older attempts
                    from this day
                  </button>
                )}
              </section>
            );
          })}
          {groups.length > visibleDays && (
            <div style={{ margin: "16px 0", textAlign: "center" }}>
              <Button
                secondary
                onClick={() => setVisibleDays((v) => v + DAYS_STEP)}
              >
                Show older
              </Button>
            </div>
          )}
        </>
      ) : (
        <Empty
          icon={Target}
          title="No attempts match these filters."
          description="Try another topic or widen the score band to see the rest of your history."
          action={
            <Button
              secondary
              onClick={() => {
                setTopic("");
                setBand("all");
              }}
            >
              Clear filters
            </Button>
          }
        />
      )}
    </>
  );
}

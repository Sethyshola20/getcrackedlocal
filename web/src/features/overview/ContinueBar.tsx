import { ArrowRight } from "lucide-react";
import { Link } from "react-router-dom";
import { TopicMark } from "../../entities/curriculum/TopicMark";
import { readSession } from "../sessions/storage";
import { useWorkspace } from "../workspace/WorkspaceProvider";
import { continueSuggestion } from "./continue";

// Slim one-line resume pointer between the hero and the stats row. The
// decision (hide on no attempts, hide on a question deleted from the bank,
// session link only for a queue that still holds the question) lives in
// continue.ts and is unit-tested there.
//
// Trade-off, deliberate: no dismissal state. There is no persistence infra
// for a "dismissed" flag, so the bar simply stays while its condition
// holds; one quiet line under the hero is acceptable. Focus order is the
// natural DOM order (hero actions -> this link -> stats), nothing here is
// aria-hidden except the decorative topic mark and arrow.
export function ContinueBar() {
  const { data } = useWorkspace();
  const { ids: sessionQueue } = readSession();
  const resume = continueSuggestion(
    data.attempts,
    data.questions,
    sessionQueue,
  );
  if (!resume) return null;
  const topic = data.topics.find((t) => t.id === resume.topic);
  return (
    <Link
      to={resume.href}
      style={{
        display: "flex",
        alignItems: "center",
        gap: 12,
        marginBottom: 21,
        padding: "11px 16px",
        borderRadius: 7,
        border: "1px solid var(--border)",
        background: "var(--panel)",
        color: "var(--text)",
        textDecoration: "none",
      }}
    >
      {topic && (
        <span aria-hidden="true" style={{ display: "flex", flexShrink: 0 }}>
          <TopicMark topic={topic} small />
        </span>
      )}
      <span
        style={{
          fontSize: 10,
          fontFamily: "var(--mono)",
          letterSpacing: 1.2,
          color: "var(--muted)",
          whiteSpace: "nowrap",
        }}
      >
        CONTINUE WHERE YOU LEFT OFF
      </span>
      <span
        style={{
          flex: 1,
          minWidth: 0,
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap",
          fontSize: 12,
          fontWeight: 450,
        }}
      >
        {resume.title}
      </span>
      <span
        style={{
          fontSize: 10,
          color: "var(--muted)",
          whiteSpace: "nowrap",
          flexShrink: 0,
        }}
      >
        {resume.minutes} min
      </span>
      <ArrowRight
        size={14}
        aria-hidden="true"
        style={{ flexShrink: 0, color: "var(--muted)" }}
      />
    </Link>
  );
}

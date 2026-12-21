import { Play } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useOverlays } from "../../../shared/state/OverlayProvider";
import { Button } from "../../../shared/ui/Button";
import { chooseSession, eligibleQuestions } from "../../sessions/model";
import { startSession } from "../../sessions/storage";
import { useWorkspace } from "../../workspace/WorkspaceProvider";
import { recommendLevel } from "../placement";

const SESSION_COUNT = 5;

// The "find your level" strip above the topic grid: one honest line about
// where the learner stands and one button that opens a session filtered to
// the recommended difficulty. The button mirrors the exact start chain of
// SessionModal (web/src/features/sessions/SessionModal.tsx:52-64) with the
// difficulty preselected, so no new session flow is invented. It renders
// nothing unless recommendLevel has something real to say — guests and
// accounts without attempts get no card at all.
export function LevelPlacement() {
  const { data } = useWorkspace();
  const { toast } = useOverlays();
  const navigate = useNavigate();
  const placement = recommendLevel(data.questions, data.progress);
  if (!placement) return null;
  const start = () => {
    const eligible = eligibleQuestions(
      data.questions,
      data.progress,
      { topic: "", difficulty: placement.level, source: "all" },
      Date.now(),
    );
    const ids = chooseSession(eligible, SESSION_COUNT);
    if (!ids.length) return;
    if (!startSession(ids))
      toast("Browser storage is unavailable; opening a single question.");
    navigate("/questions/" + ids[0] + "?session=1");
  };
  return (
    <div
      role="group"
      aria-label="Recommended level"
      style={{
        display: "flex",
        alignItems: "center",
        flexWrap: "wrap",
        gap: 26,
        border: "1px solid var(--border)",
        background: "var(--panel)",
        padding: "15px 18px",
        marginBottom: 27,
      }}
    >
      <div style={{ flex: 1, minWidth: 260 }}>
        <div className="eyebrow">
          <span className="eyebrow-line" />
          FIND YOUR LEVEL
        </div>
        <p style={{ margin: "7px 0 0", fontSize: 14, lineHeight: 1.45 }}>
          <strong>{placement.level}</strong>
          {" · "}
          {placement.rationale}
        </p>
      </div>
      <Button onClick={start}>
        <Play size={15} />
        Practice {placement.level}
      </Button>
    </div>
  );
}

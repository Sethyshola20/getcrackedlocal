import { AnswerEditor } from "./AnswerEditor";
import { QuestionFeedback } from "./QuestionFeedback";

import {
  ArrowLeft,
  Bookmark,
  BookOpen,
  Clock3,
  Code2,
  Lightbulb,
  LoaderCircle,
  Plus,
  Search,
} from "lucide-react";
import Markdown from "react-markdown";
import { Fragment, useEffect, useMemo } from "react";
import { Link } from "react-router-dom";
import { Difficulty } from "../../entities/curriculum/Difficulty";
import { formats } from "../../entities/curriculum/labels";
import { formatIcon } from "../../entities/curriculum/presentation";
import { lessonUrl } from "../courses/links";
import { cx } from "../../shared/lib/styles";
import { useOverlays } from "../../shared/state/OverlayProvider";
import { CodeBlock } from "../../shared/ui/CodeBlock";
import { Empty } from "../../shared/ui/Empty";
import { lessonAllFor } from "./lessonFor";
import { NotesPanel } from "./NotesPanel";

import { levels } from "../../entities/curriculum/labels";

import { applyChoiceSelection, feedbackAnnouncement } from "./model";
import { isTypingContext, resolveShortcut } from "./keyboard";

import { useQuestionWorkspace } from "./useQuestionWorkspace";

// Shared eyebrow-row style for the TAUGHT IN meta line below: applied to the
// link itself when one lesson teaches the question, to the row wrapper when
// several do. Inline styles + design tokens only — a one-off eyebrow,
// mirroring the shortcuts hint further down the page.
const taughtRowStyle = {
  display: "inline-flex",
  alignItems: "baseline",
  flexWrap: "wrap",
  columnGap: 7,
  marginTop: 10,
  fontSize: 9,
  lineHeight: 1.7,
  fontWeight: 500,
  color: "var(--accent)",
} as const;

export function QuestionPage() {
  const workspace = useQuestionWorkspace();
  const {
    auth,
    draftKey,
    data,
    id,
    q,
    error,
    answer,
    setAnswer,
    choices,
    setChoices,
    hint,
    setHint,
    feedback,
    criteria,
    setCriteria,
    submitting,
    assessed,
    reviewedAttempt,
    tab,
    setTab,
    notes,
    saveNote,
    submit,
    assess,
    bookmark,
    path,
    sessionActive,
    ids,
    index,
    nextID,
    prevID,
    next,
    prev,
    retry,
  } = workspace;
  const { dialog } = useOverlays();
  useEffect(() => {
    if (!q) return;
    const onKeyDown = (e: KeyboardEvent) => {
      // CodeMirror content, scratchpad and private note all type here:
      // their keystrokes must never change selections.
      if (isTypingContext(e.target)) return;
      if (dialog) return; // an overlay (auth/search/session) owns the keyboard
      if (submitting) return; // same gate that disables the submit buttons
      const shortcut = resolveShortcut(e.key, e.metaKey, e.ctrlKey, e.altKey);
      if (shortcut.type === "option") {
        if (q.format !== "choice" && q.format !== "multi_select") return;
        if (!q.options || shortcut.index >= q.options.length) return;
        e.preventDefault();
        setChoices(
          applyChoiceSelection(
            choices,
            shortcut.index,
            q.format === "multi_select",
          ),
        );
        return;
      }
      if (shortcut.type === "submit") {
        if (feedback) return; // already graded; the answer area is gone
        // A focused button or link consumes Enter itself — never steal it.
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag === "BUTTON" || tag === "A") return;
        e.preventDefault();
        submit();
        return;
      }
      if (shortcut.type === "next" && feedback && assessed) {
        // Mirrors the "Next question" button, which is disabled until assessed.
        e.preventDefault();
        next();
        return;
      }
      if (shortcut.type === "prev" && prevID) {
        // Backward is a view movement, not progress: allowed even before
        // answering, so only the shared gates above (typing, dialog, a
        // submit in flight) apply — not the assessed requirement of next.
        e.preventDefault();
        prev();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    q,
    dialog,
    submitting,
    feedback,
    assessed,
    choices,
    setChoices,
    submit,
    next,
    prev,
    prevID,
  ]);
  // Where this question is taught, resolved from the client-side catalog
  // (Lesson.questionIds reach the client; lesson bodies deliberately do not).
  // Empty when no lesson references the question: the meta row below is
  // hidden entirely rather than rendered as an empty shell. ALL teaching
  // lessons, catalog order — a question taught by two lessons shows both.
  const lessons = useMemo(
    () => lessonAllFor(data.courses, q?.id ?? ""),
    [data.courses, q?.id],
  );
  if (!q)
    return error ? (
      <Empty
        icon={Search}
        title="This question could not be opened."
        description={error}
        action={
          <Link className="button" to="/questions">
            Back to the library
          </Link>
        }
      />
    ) : (
      <div className="question-loading">
        <LoaderCircle size={24} className="spin" />
        Opening a good question...
      </div>
    );
  const topic = data.topics.find((t) => t.id === q.topic)!;
  const Icon = formatIcon[q.format] || BookOpen;
  return (
    <>
      <div className="question-topline">
        <Link
          className="back-link"
          to={
            path
              ? "/paths/" + path.id
              : "/questions" + (q.topic ? "?topic=" + q.topic : "")
          }
        >
          <ArrowLeft size={14} />
          {path ? path.name : "Question library"}
        </Link>
        <div>
          {(path || sessionActive) && (
            <span className="session-counter">
              {index + 1} / {ids.length}
              <span>{path ? "IN THIS PATH" : "IN THIS SESSION"}</span>
            </span>
          )}
          <button
            onClick={bookmark}
            className={cx(
              "save-question",
              data.progress[id]?.bookmarked && "saved",
            )}
          >
            <Bookmark
              size={15}
              fill={data.progress[id]?.bookmarked ? "currentColor" : "none"}
            />
            {data.progress[id]?.bookmarked ? "Saved" : "Save question"}
          </button>
        </div>
      </div>
      <div className="question-layout">
        <article className="question-content">
          <div className="question-meta">
            <Link to={"/questions?topic=" + q.topic}>{topic.name}</Link>
            <span>·</span>
            <span>
              <Icon size={13} />
              {formats[q.format]}
            </span>
          </div>
          {lessons.length > 0 &&
            /* Navigation, never an action: same-tab Links, the answer flow
               above is untouched. Inline styles + design tokens only — this
               row is a one-off eyebrow, mirroring the shortcuts hint below.
               One teaching lesson → one link, the original shape. Several →
               EVERY teaching lesson as its own link on the same meta line,
               separated by the middot the question-meta row uses: the old
               first-in-catalog dedupe silently hid the second lesson, and
               "which lesson is primary" is the reader's call to make. */
            (lessons.length === 1 ? (
              <Link
                to={lessonUrl(lessons[0].courseId, lessons[0].lessonId)}
                style={taughtRowStyle}
              >
                <span style={{ color: "var(--dim)", letterSpacing: "0.7px" }}>
                  TAUGHT IN
                </span>
                <span>
                  {lessons[0].courseTitle} <span aria-hidden="true">→</span>{" "}
                  {lessons[0].lessonTitle}
                </span>
              </Link>
            ) : (
              <span style={taughtRowStyle}>
                <span style={{ color: "var(--dim)", letterSpacing: "0.7px" }}>
                  TAUGHT IN
                </span>
                {lessons.map((lesson, i) => (
                  <Fragment key={lesson.courseId + "/" + lesson.lessonId}>
                    {i > 0 && (
                      <span aria-hidden="true" style={{ color: "var(--dim)" }}>
                        ·
                      </span>
                    )}
                    <Link
                      to={lessonUrl(lesson.courseId, lesson.lessonId)}
                      style={{ color: "var(--accent)" }}
                    >
                      {lesson.courseTitle} <span aria-hidden="true">→</span>{" "}
                      {lesson.lessonTitle}
                    </Link>
                  </Fragment>
                ))}
              </span>
            ))}
          <h1>{q.title}</h1>
          <div className="question-submeta">
            <Difficulty value={q.difficulty} />
            <span>
              <Clock3 size={14} />
              {q.minutes} min of thought
            </span>
            <span className="question-id">{q.id.toUpperCase()}</span>
          </div>
          <div className="markdown prompt">
            <Markdown>{q.prompt}</Markdown>
          </div>
          {q.code && q.format !== "code" && (
            <CodeBlock code={q.code} language={q.language} />
          )}
          {q.format === "code" && q.code && (
            <div className="code-exercise-note">
              <Code2 size={16} />
              {["go", "rust", "cpp"].includes(q.language || "")
                ? "Implement, run, and test your code before comparing your approach."
                : "Write your pseudocode and explain its guarantees below."}
            </div>
          )}
          <div className="tags">
            {q.tags.map((t) => (
              <span key={t}>{t}</span>
            ))}
          </div>
          {/* Always mounted so screen readers announce changes to it, not
              its appearance: submit and self-assessment currently render
              only visible text, which assistive tech never reads aloud. */}
          <div className="sr-only" role="status" aria-live="polite">
            {feedbackAnnouncement(feedback, assessed)}
          </div>
          <div className="hint-box">
            <button
              onClick={() =>
                setHint((h) => Math.min((q.hints || []).length, h + 1))
              }
              disabled={hint === (q.hints || []).length}
            >
              <span>
                <Lightbulb size={16} />A nudge in the right direction
              </span>
              <span>
                {hint ? `${hint} / ${q.hints?.length}` : "Reveal a hint"}
                <Plus size={14} />
              </span>
            </button>
            {q.hints?.slice(0, hint).map((h, i) => (
              <p key={i}>
                <span>0{i + 1}</span>
                {h}
              </p>
            ))}
          </div>
          {!feedback ? (
            <AnswerEditor
              draftKey={draftKey}
              q={q}
              answer={answer}
              setAnswer={setAnswer}
              choices={choices}
              setChoices={setChoices}
              submitting={submitting}
              tab={tab}
              setTab={setTab}
              notes={notes}
              saveNote={saveNote}
              submit={submit}
            />
          ) : (
            <QuestionFeedback
              auth={auth}
              data={data}
              q={q}
              answer={answer}
              choices={choices}
              feedback={feedback}
              criteria={criteria}
              setCriteria={setCriteria}
              submitting={submitting}
              assessed={assessed}
              reviewedAttempt={reviewedAttempt}
              assess={assess}
              path={path}
              sessionActive={sessionActive}
              nextID={nextID}
              next={next}
              retry={retry}
            />
          )}
          {window.matchMedia?.("(pointer: fine)").matches && (
            <p
              aria-hidden="true"
              style={{
                color: "var(--muted)",
                fontSize: 11,
                fontFamily: "var(--mono)",
                margin: "10px 0 0",
              }}
            >
              1-9 select · enter submit · j/k navigate
            </p>
          )}
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
        </article>
        {/* Named: the app shell's sidebar is also a complementary landmark —
            two unlabeled <aside>s fail axe's landmark-unique rule. */}
        <aside className="question-aside" aria-label="Question context">
          <div className="thinking-card">
            <span className="tiny-spark">✳</span>
            <div className="small-label">A BETTER WAY TO PRACTICE</div>
            <div className="thinking-card-title">
              Take your time.
              <br />
              Make the connections.
            </div>
            <p>
              The goal isn’t a quick answer. It’s a mental model you can use
              again.
            </p>
            <ol>
              <li>
                <span>01</span>State your assumptions.
              </li>
              <li>
                <span>02</span>Reason through the edges.
              </li>
              <li>
                <span>03</span>Explain the why.
              </li>
            </ol>
          </div>
          <div className="question-depth">
            <span className="small-label">
              DEPTH / {levels.indexOf(q.difficulty) + 1} OF 4
            </span>
            <div className="depth-track">
              {levels.map((l, i) => (
                <span
                  key={l}
                  className={i <= levels.indexOf(q.difficulty) ? "filled" : ""}
                />
              ))}
            </div>
            <div className="question-depth-level">{q.difficulty}</div>
            <p>
              {q.difficulty === "Foundation"
                ? "Build a reliable starting mental model."
                : q.difficulty === "Intermediate"
                  ? "Apply the model. Notice what changes."
                  : q.difficulty === "Advanced"
                    ? "Find the edge cases and hidden assumptions."
                    : "Connect multiple models. Defend your tradeoffs."}
            </p>
          </div>
          {data.progress[id]?.attempts > 0 && (
            <div className="your-history">
              <span className="small-label">YOUR HISTORY</span>
              <div>
                <span>Attempts</span>
                <strong>{data.progress[id].attempts}</strong>
              </div>
              <div>
                <span>Best understanding</span>
                <strong>{data.progress[id].bestScore}%</strong>
              </div>
              {data.progress[id].dueAt && (
                <div>
                  <span>Next review</span>
                  <strong>
                    {new Date(data.progress[id].dueAt).toLocaleDateString(
                      "en-US",
                      { month: "short", day: "numeric" },
                    )}
                  </strong>
                </div>
              )}
            </div>
          )}
          {data.user && (
            <NotesPanel
              key={id}
              id={id}
              note={data.notes[id]}
            />
          )}
        </aside>
      </div>
    </>
  );
}

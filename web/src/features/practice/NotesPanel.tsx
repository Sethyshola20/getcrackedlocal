import { useState } from "react";
import type { Note } from "../../entities/learning/model";
import { useWorkspace } from "../workspace/WorkspaceProvider";
import { practiceApi } from "./api";

const MAX_NOTE_CHARS = 5000;

type Props = { id: string; note: Note | undefined };

function formatSavedAt(value: string) {
  const time = new Date(value);
  if (Number.isNaN(time.getTime())) return "";
  return time.toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

// A private note is stored on the account (unlike the browser-only
// scratchpad), so it only exists for signed-in learners.
export function NotesPanel({ id, note }: Props) {
  const { patchNote } = useWorkspace();
  const [draft, setDraft] = useState(note?.body ?? "");
  const [savedBody, setSavedBody] = useState(note?.body ?? "");
  const [savedAt, setSavedAt] = useState(note?.updatedAt ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const trimmed = draft.trim();
  const unchanged = trimmed === savedBody;
  const canSave = !saving && trimmed.length > 0 && !unchanged;
  const exists = savedBody.length > 0;

  async function save() {
    if (!canSave) return;
    setSaving(true);
    setError("");
    const submitted = trimmed;
    try {
      const saved = await practiceApi.saveNote(id, submitted);
      setSavedBody(saved.body);
      setSavedAt(saved.updatedAt);
      patchNote(id, saved);
      setDraft((current) =>
        current.trim() === submitted ? saved.body : current,
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    if (saving || !exists) return;
    setSaving(true);
    setError("");
    try {
      await practiceApi.deleteNote(id);
      setSavedBody("");
      setSavedAt("");
      patchNote(id, null);
      setDraft("");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <section
      className="question-notes"
      aria-label="Private note"
      style={{
        border: "1px solid var(--border)",
        background: "var(--panel)",
        borderRadius: 12,
        padding: 14,
        display: "grid",
        gap: 10,
      }}
    >
      <span
        style={{
          color: "var(--muted)",
          fontSize: 11,
          letterSpacing: "0.12em",
        }}
      >
        PRIVATE NOTE · YOUR ACCOUNT
      </span>
      <textarea
        aria-label="Private note about this question"
        placeholder="Write a private note about this question…"
        maxLength={MAX_NOTE_CHARS}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        style={{
          width: "100%",
          minHeight: 110,
          resize: "vertical",
          border: "1px solid var(--border)",
          borderRadius: 8,
          background: "var(--panel)",
          color: "var(--text)",
          padding: "10px 12px",
          lineHeight: 1.55,
          boxSizing: "border-box",
        }}
      />
      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        <button
          onClick={save}
          disabled={!canSave}
          style={{
            border: "1px solid var(--border)",
            borderRadius: 8,
            padding: "6px 14px",
            fontSize: 13,
            fontWeight: 600,
            cursor: canSave ? "pointer" : "default",
            background: canSave ? "var(--text)" : "transparent",
            color: canSave ? "var(--panel)" : "var(--muted)",
          }}
        >
          {saving ? "Saving…" : "Save note"}
        </button>
        {exists && (
          <button
            onClick={remove}
            disabled={saving}
            style={{
              border: "none",
              background: "none",
              padding: 0,
              color: "var(--muted)",
              textDecoration: "underline",
              cursor: "pointer",
              fontSize: 13,
            }}
          >
            Delete note
          </button>
        )}
        {exists && !error && (
          <span style={{ marginLeft: "auto", color: "var(--muted)", fontSize: 12 }}>
            {saving ? "Saving…" : `Saved ${formatSavedAt(savedAt)}`}
          </span>
        )}
      </div>
      {error && (
        <span role="alert" style={{ color: "var(--muted)", fontSize: 12 }}>
          {error}
        </span>
      )}
    </section>
  );
}

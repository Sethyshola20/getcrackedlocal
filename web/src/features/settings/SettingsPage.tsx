import type { ChangeEvent, FormEvent } from "react";
import { useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useOverlays } from "../../shared/state/OverlayProvider";
import { authApi } from "../auth/api";
import { useWorkspace } from "../workspace/WorkspaceProvider";
import { settingsApi } from "./api";
import { summarizeRestore } from "./restore";

import {
  ArrowDownToLine,
  ArrowRight,
  ArrowUpFromLine,
  Check,
  Gauge,
  LoaderCircle,
  LogOut,
  Moon,
  Settings2,
  Sun,
} from "lucide-react";
import { Button } from "../../shared/ui/Button";
import { Empty } from "../../shared/ui/Empty";
import {
  applyTheme,
  getTheme,
  setTheme,
  type Theme,
} from "../../shared/storage/browser";
import { cx } from "../../shared/lib/styles";
import {
  REVIEW_PACE_OPTIONS,
  resolveReviewPace,
  type ReviewPace,
} from "./pace";

// Mirrors the server's per-route cap for POST /api/import; the server remains
// the authority, this only spares the user a doomed upload.
const MAX_RESTORE_BYTES = 16 * 1024 * 1024;

export function SettingsPage() {
  const { data, refresh } = useWorkspace();
  const { auth, toast } = useOverlays();
  const [name, setName] = useState(data.user?.name || ""),
    [goal, setGoal] = useState(data.user?.goal || 5),
    [timezone, setTimezone] = useState(
      data.user?.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone,
    ),
    [pace, setPaceState] = useState<ReviewPace>(() =>
      resolveReviewPace(data.user?.reviewPace),
    ),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [theme, setThemeState] = useState<Theme>(() => getTheme());
  const [restoreFile, setRestoreFile] = useState<{
    name: string;
    payload: string;
  } | null>(null),
    [restoreBusy, setRestoreBusy] = useState(false),
    [restoreError, setRestoreError] = useState("");
  // Deck scope only rewrites the Anki download link's query string; the
  // server stays the authority on whether the topic exists.
  const [deckTopic, setDeckTopic] = useState("");
  const restoreInput = useRef<HTMLInputElement>(null);
  const navigate = useNavigate();
  function pickTheme(next: Theme) {
    setThemeState(next);
    setTheme(next);
    applyTheme(next);
  }
  async function pickPace(next: ReviewPace) {
    setPaceState(next);
    setError("");
    try {
      // Pace is saved instantly with the profile values already on the
      // account, so unsaved edits in the form are never committed along
      // with it.
      await settingsApi.save({
        name: data.user?.name ?? name,
        goal: data.user?.goal ?? goal,
        timezone: data.user?.timezone ?? timezone,
        reviewPace: next,
      });
      await refresh();
      toast("Your review pace is saved.");
    } catch (e) {
      setError((e as Error).message);
      await refresh();
      // Roll the control back to what the server actually kept.
      setPaceState(resolveReviewPace(data.user?.reviewPace));
    }
  }
  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await settingsApi.save({ name, goal, timezone, reviewPace: pace });
      await refresh();
      toast("Your workspace settings are saved.");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function logout() {
    try {
      await authApi.logout();
      await refresh();
      navigate("/");
      toast("You’re signed out. Your progress is safe.");
    } catch (e) {
      setError((e as Error).message);
    }
  }
  async function pickRestoreFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    // Reset the input so picking the same file again still fires a change.
    e.target.value = "";
    if (!file) return;
    // The server enforces this cap too; checking here avoids uploading a
    // file that can only be rejected.
    if (file.size > MAX_RESTORE_BYTES) {
      setRestoreFile(null);
      setRestoreError("That file is too large to restore (16 MB limit).");
      return;
    }
    try {
      const text = await file.text();
      const parsed: unknown = JSON.parse(text);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new Error("not an object");
      }
      setRestoreError("");
      setRestoreFile({ name: file.name, payload: text });
    } catch {
      setRestoreFile(null);
      setRestoreError("That file is not an Understack export (invalid JSON).");
    }
  }
  async function confirmRestore() {
    if (!restoreFile) return;
    setRestoreBusy(true);
    setRestoreError("");
    try {
      const result = await settingsApi.restore(restoreFile.payload);
      setRestoreFile(null);
      await refresh();
      toast(summarizeRestore(result.imported));
    } catch (e) {
      setRestoreError((e as Error).message);
    } finally {
      setRestoreBusy(false);
    }
  }
  return (
    <>
      <div className="page-heading">
        <div>
          <div className="eyebrow">MAKE ROOM FOR YOUR CURIOSITY</div>
          <h1>Your workspace, your pace.</h1>
          <p>
            {data.user
              ? "A few details to make your learning feel like yours."
              : "Theme is saved on this device. Everything else needs an account."}
          </p>
        </div>
      </div>
      <div className="settings-panel">
        <div className="settings-section">
          <h2>Theme</h2>
          <p>
            {data.user
              ? "Light or dark, your call. It applies instantly and sticks."
              : "Light or dark, your call. It applies instantly and stays on this device — no account needed."}
          </p>
          <div className="theme-toggle" role="group" aria-label="Color theme">
            <button
              type="button"
              className={cx("theme-option", theme === "light" && "active")}
              aria-pressed={theme === "light"}
              onClick={() => pickTheme("light")}
            >
              <Sun size={15} />
              Light
            </button>
            <button
              type="button"
              className={cx("theme-option", theme === "dark" && "active")}
              aria-label="Dark theme"
              aria-pressed={theme === "dark"}
              onClick={() => pickTheme("dark")}
            >
              <Moon size={15} />
              Dark
            </button>
          </div>
        </div>
        {data.user ? (
          <>
            <div className="settings-section">
              <h2>Review pace</h2>
              <p>
                How quickly questions come back. Gentle reviews sooner,
                aggressive later — a miss is always due tomorrow. Applies from
                the next question you answer; already scheduled reviews keep
                their dates.
              </p>
              <div className="theme-toggle" role="group" aria-label="Review pace">
                {REVIEW_PACE_OPTIONS.map((option) => (
                  <button
                    type="button"
                    key={option.value}
                    className={cx("theme-option", pace === option.value && "active")}
                    aria-pressed={pace === option.value}
                    onClick={() => pickPace(option.value)}
                  >
                    <Gauge size={15} />
                    {option.label}
                  </button>
                ))}
              </div>
            </div>
            <form onSubmit={save}>
              <div className="settings-section">
                <h2>Profile & practice</h2>
                <p>Your daily activity follows your selected time zone.</p>
                <label>
                  Display name
                  <input
                    required
                    minLength={2}
                    maxLength={40}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                  />
                </label>
                <label>
                  Email address
                  <input disabled value={data.user.email} />
                </label>
                <div className="settings-fields">
                  <label>
                    Daily question goal
                    <input
                      type="number"
                      required
                      min={1}
                      max={30}
                      value={goal}
                      onChange={(e) => setGoal(Number(e.target.value))}
                    />
                  </label>
                  <label>
                    Time zone
                    <input
                      required
                      value={timezone}
                      onChange={(e) => setTimezone(e.target.value)}
                      placeholder="Europe/Paris"
                      list="timezones"
                    />
                    <datalist id="timezones">
                      {[
                        "UTC",
                        "Europe/Paris",
                        "Europe/London",
                        "America/New_York",
                        "America/Chicago",
                        "America/Los_Angeles",
                        "Asia/Tokyo",
                        "Asia/Singapore",
                        "Asia/Kolkata",
                        "Australia/Sydney",
                      ].map((z) => (
                        <option value={z} key={z} />
                      ))}
                    </datalist>
                  </label>
                </div>
                {error && (
                  <p className="form-error" role="alert">
                    {error}
                  </p>
                )}
                <Button type="submit" disabled={busy}>
                  {busy ? (
                    <LoaderCircle size={16} className="spin" />
                  ) : (
                    <>
                      Save settings <Check size={16} />
                    </>
                  )}
                </Button>
              </div>
            </form>
            <div className="settings-section export-section">
              <h2>Your learning belongs to you.</h2>
              <p>
                Download your profile, question progress, private notes, and
                complete answer history as JSON.
              </p>
              <a className="button secondary" href="/api/export" download>
                <ArrowDownToLine size={16} />
                Export my progress
              </a>
              <p>
                Question fronts and backs for import into Anki or any
                spaced-repetition app. Answer history is not included.
              </p>
              <label>
                Deck scope
                <select
                  value={deckTopic}
                  onChange={(e) => setDeckTopic(e.target.value)}
                >
                  <option value="">All topics</option>
                  {data.topics.map((topic) => (
                    <option value={topic.id} key={topic.id}>
                      {topic.name}
                    </option>
                  ))}
                </select>
              </label>
              <a
                className="button secondary"
                href={
                  deckTopic
                    ? `/api/export/anki.csv?topic=${encodeURIComponent(deckTopic)}`
                    : "/api/export/anki.csv"
                }
                download
              >
                <ArrowDownToLine size={16} />
                Download Anki deck (CSV)
              </a>
              <p>
                Restore an exported file to this account. Adds what isn’t
                already here. Existing answers and notes stay.
              </p>
              <input
                ref={restoreInput}
                type="file"
                accept=".json,application/json"
                hidden
                aria-label="Restore from exported file"
                onChange={pickRestoreFile}
              />
              <button
                className="button secondary"
                type="button"
                disabled={restoreBusy}
                onClick={() => restoreInput.current?.click()}
              >
                <ArrowUpFromLine size={16} />
                Restore from file
              </button>
              {restoreFile && (
                <p role="status">
                  Merge “{restoreFile.name}” into your account — nothing is
                  deleted.{" "}
                  <button
                    type="button"
                    disabled={restoreBusy}
                    onClick={confirmRestore}
                  >
                    {restoreBusy ? (
                      <LoaderCircle size={16} className="spin" />
                    ) : (
                      "Restore"
                    )}
                  </button>{" "}
                  <button type="button" onClick={() => setRestoreFile(null)}>
                    Cancel
                  </button>
                </p>
              )}
              {restoreError && (
                <p className="form-error" role="alert">
                  {restoreError}
                </p>
              )}
            </div>
            <div className="settings-section">
              <button className="logout-button" onClick={logout}>
                <LogOut size={16} />
                Sign out of this workspace
              </button>
            </div>
          </>
        ) : null}
      </div>
      {!data.user && (
        <Empty
          icon={Settings2}
          title="A workspace with your name on it."
          description="Create an account to set a daily goal and keep your learning history."
          action={
            <Button onClick={auth}>
              Sign in or create account <ArrowRight size={16} />
            </Button>
          }
        />
      )}
    </>
  );
}

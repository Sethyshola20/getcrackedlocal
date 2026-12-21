import { Layers3 } from "lucide-react";
import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { isTypingContext } from "../../features/practice/keyboard";
import { useOverlays } from "../../shared/state/OverlayProvider";
import { Modal } from "../../shared/ui/Modal";
import { AppRoutes } from "../AppRoutes";
import { buildShortcutRows, isHelpShortcut } from "./shortcuts";
import { Sidebar } from "./Sidebar";
import { Topbar } from "./Topbar";

// The reference list is data-driven (tested in web/tests/shortcuts-help.test.mjs)
// and constant: computing it once at module scope keeps the render pure.
const HELP_ROWS = buildShortcutRows();

const KEY_STYLE = {
  border: "1px solid var(--border)",
  background: "var(--panel2)",
  fontFamily: "var(--mono)",
  fontSize: 11,
  padding: "2px 7px",
  borderRadius: 4,
  color: "var(--text-2)",
  fontStyle: "normal",
} as const;

export function WorkspaceLayout() {
  const [mobile, setMobile] = useState(false);
  const [help, setHelp] = useState(false);
  const location = useLocation();
  const { dialog } = useOverlays();
  useEffect(() => {
    setMobile(false);
    window.scrollTo(0, 0);
  }, [location.pathname]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMobile(false);
      if (!isHelpShortcut(e.key, e.shiftKey)) return;
      // "?" typed into an input, editor or contentEditable is text, not a
      // shortcut (same guard the question page applies to its own keys).
      if (isTypingContext(e.target)) return;
      // A global overlay (auth/search/session) owns the keyboard — the
      // overlay state is reachable here via useOverlays, so help stays
      // closed. Page-level modals (e.g. ProgressPage attempt details) are
      // invisible to this context and rely on Modal's topmost-wins
      // arbitration instead: help opens above them and only the topmost
      // dialog answers to Escape.
      if (dialog) return;
      e.preventDefault();
      setHelp(true);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [dialog]);
  return (
    <div className="app-shell">
      {mobile && (
        <button
          className="sidebar-backdrop"
          onClick={() => setMobile(false)}
          aria-label="Close navigation"
        />
      )}
      <Sidebar mobile={mobile} />
      <div className="workspace-main">
        <Topbar onMenu={() => setMobile(true)} />
        <main className="page">
          <AppRoutes />
        </main>
        <footer className="page-footer">
          <span>Built for understanding. Not just remembering.</span>
          <span>
            Go a level deeper <Layers3 size={13} />
          </span>
        </footer>
      </div>
      {help && (
        <Modal close={() => setHelp(false)} label="Keyboard shortcuts">
          <h2
            style={{
              margin: "0 0 2px",
              fontFamily: "var(--mono)",
              fontSize: 11,
              fontWeight: 500,
              letterSpacing: 2,
              textTransform: "uppercase",
              color: "var(--muted)",
            }}
          >
            Keyboard shortcuts
          </h2>
          <dl style={{ margin: "12px 0 0" }}>
            {HELP_ROWS.map((row, index) => (
              <div
                key={row.keys.join(" ")}
                style={{
                  display: "flex",
                  alignItems: "baseline",
                  justifyContent: "space-between",
                  gap: 16,
                  padding: "9px 0",
                  borderTop: index === 0 ? "none" : "1px solid var(--border)",
                }}
              >
                <dt style={{ display: "flex", gap: 5, flexShrink: 0 }}>
                  {row.keys.map((k) => (
                    <kbd key={k} style={KEY_STYLE}>
                      {k}
                    </kbd>
                  ))}
                </dt>
                <dd
                  style={{
                    margin: 0,
                    fontFamily: "var(--mono)",
                    fontSize: 11,
                    color: "var(--muted)",
                    textAlign: "right",
                  }}
                >
                  {row.description}
                </dd>
              </div>
            ))}
          </dl>
        </Modal>
      )}
    </div>
  );
}

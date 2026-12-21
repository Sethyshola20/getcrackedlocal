import {
  BookOpen,
  ChartNoAxesCombined,
  CornerDownLeft,
  GitBranch,
  GraduationCap,
  History,
  PanelTop,
  Play,
  RotateCcw,
  Search,
  Settings2,
  SunMoon,
  Timer,
} from "lucide-react";
import type { CSSProperties, ComponentType } from "react";
import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { applyTheme, getTheme, setTheme } from "../../shared/storage/browser";
import { Modal } from "../../shared/ui/Modal";
import { useOverlays } from "../../shared/state/OverlayProvider";
import { useWorkspace } from "../workspace/WorkspaceProvider";
import { buildCommands, filterCommands } from "./model";
import type { Command, CommandIcon } from "./model";

const ICONS: Record<
  CommandIcon,
  ComponentType<{ size?: number; style?: CSSProperties }>
> = {
  play: Play,
  rotate: RotateCcw,
  timer: Timer,
  search: Search,
  overview: PanelTop,
  library: BookOpen,
  paths: GitBranch,
  courses: GraduationCap,
  review: RotateCcw,
  history: History,
  progress: ChartNoAxesCombined,
  settings: Settings2,
  theme: SunMoon,
};

const rowStyle = (selected: boolean): CSSProperties => ({
  display: "flex",
  alignItems: "center",
  gap: 11,
  width: "100%",
  padding: "9px 12px",
  border: "1px solid transparent",
  borderRadius: 9,
  background: selected ? "var(--panel)" : "transparent",
  color: "var(--text)",
  cursor: "pointer",
  textAlign: "left",
  fontSize: 14,
  lineHeight: 1.3,
});

export function CommandPalette({ close }: { close: () => void }) {
  const { data } = useWorkspace();
  const { openSearch, session } = useOverlays();
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const commands = useMemo(() => buildCommands(data), [data]);
  const results = useMemo(
    () => filterCommands(commands, query),
    [commands, query],
  );
  const current = Math.min(active, Math.max(0, results.length - 1));

  function run(command: Command) {
    close();
    if (command.kind === "session") session(command.topic ?? "");
    else if (command.kind === "navigate" && command.to) navigate(command.to);
    else if (command.kind === "search") openSearch();
    else {
      const next = getTheme() === "light" ? "dark" : "light";
      setTheme(next);
      applyTheme(next);
    }
  }

  return (
    <Modal close={close} className="search-modal" label="Command palette">
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 13,
          padding: "22px",
          borderBottom: "1px solid var(--border)",
          color: "var(--muted)",
        }}
      >
        <Search size={20} />
        <input
          autoFocus
          role="combobox"
          aria-expanded="true"
          aria-controls="command-palette-list"
          aria-activedescendant={
            results[current] ? `command-option-${current}` : undefined
          }
          aria-autocomplete="list"
          aria-label="Run a command"
          placeholder="Type a command or destination..."
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setActive(Math.min(current + 1, results.length - 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActive(Math.max(current - 1, 0));
            } else if (e.key === "Enter") {
              e.preventDefault();
              const command = results[current];
              if (command) run(command);
            }
          }}
          style={{
            flex: 1,
            border: 0,
            background: "none",
            color: "var(--text)",
            fontSize: 16,
            outline: "none",
          }}
        />
      </div>
      <div
        role="listbox"
        id="command-palette-list"
        aria-label="Commands"
        style={{ display: "flex", flexDirection: "column", gap: 2, padding: 10 }}
      >
        {results.map((command, index) => {
          const selected = index === current;
          const Icon = ICONS[command.icon];
          return (
            <button
              key={command.id}
              id={`command-option-${index}`}
              role="option"
              aria-selected={selected}
              onClick={() => run(command)}
              onMouseEnter={() => setActive(index)}
              style={rowStyle(selected)}
            >
              <Icon size={16} style={{ color: selected ? "var(--highlight)" : "var(--muted)" }} />
              <span style={{ flex: 1 }}>{command.label}</span>
              <CornerDownLeft
                size={13}
                style={{ color: "var(--muted)", opacity: selected ? 1 : 0 }}
              />
            </button>
          );
        })}
        {!results.length && (
          <p style={{ color: "var(--muted)", padding: "14px 12px", margin: 0 }}>
            No command matches. Try “review”, “exam”, or a topic name.
          </p>
        )}
      </div>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "12px 22px",
          borderTop: "1px solid var(--border)",
          color: "var(--muted)",
          fontSize: 12,
        }}
      >
        <span>↑↓ to move · Enter to run · Esc to close</span>
        <span>{results.length} command{results.length === 1 ? "" : "s"}</span>
      </div>
    </Modal>
  );
}

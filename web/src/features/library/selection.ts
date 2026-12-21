// Pure selection model for the library list keyboard cursor. No side effects,
// no DOM access: useLibraryKeyboard.ts owns the listener and the effects.
//
// The cursor is a VISUAL selection, never a focus change — rows keep their
// native link semantics and Tab/F6 behavior is untouched. Screen-reader
// communication is aria-current="true" on the row plus a polite live region
// ("Row X of Y: <title>"); see QuestionRow.tsx for why listbox semantics were
// rejected.

/** What a raw key press means to the list. Modifiers → none, so ⌘K, ⌘S and
 * browser shortcuts are never captured (same contract as practice/keyboard.ts). */
export type ListKeyAction =
  | { type: "down" }
  | { type: "up" }
  | { type: "open" }
  | { type: "bookmark" }
  | { type: "search" }
  | { type: "clear" }
  | { type: "none" };

export function resolveListKey(
  key: string,
  metaKey: boolean,
  ctrlKey: boolean,
  altKey: boolean,
): ListKeyAction {
  if (metaKey || ctrlKey || altKey) return { type: "none" };
  if (key === "j" || key === "ArrowDown") return { type: "down" };
  if (key === "k" || key === "ArrowUp") return { type: "up" };
  if (key === "Enter" || key === "o") return { type: "open" };
  if (key === "s") return { type: "bookmark" };
  if (key === "/") return { type: "search" };
  if (key === "Escape") return { type: "clear" };
  return { type: "none" };
}

/**
 * Selection cursor over the rows visible on the current page.
 *
 * `rowCount` travels with the state so every transition is total: a move on an
 * empty list is a no-op instead of a crash, and a refresh that shrinks the
 * visible set cannot leave a dangling index.
 */
export type ListSelectionState = { index: number | null; rowCount: number };

export const emptyListSelection: ListSelectionState = {
  index: null,
  rowCount: 0,
};

export type ListSelectionAction =
  /** j/k or arrows. Activates the cursor: first down → row 0, first up → last row. */
  | { type: "move"; delta: 1 | -1 }
  /** Esc (or navigating away semantics): drop the cursor entirely. */
  | { type: "clear" }
  /** Filters, mode or page changed: the user's mental position is gone, so the
   * cursor resets to NONE (not row 0 — a highlight the user did not place reads
   * as "this row is selected" and would be a lie). */
  | { type: "filtersChanged"; rowCount: number }
  /** Same filter, different rows (e.g. the workspace refresh after a bookmark
   * toggle, or a row leaving a "saved" list): KEEP the position, clamped into
   * the new range — the list only grew/shrank underneath a standing cursor. */
  | { type: "rowsChanged"; rowCount: number };

function clamp(index: number, rowCount: number): number | null {
  if (rowCount <= 0) return null;
  return Math.min(Math.max(index, 0), rowCount - 1);
}

export function listSelectionReducer(
  state: ListSelectionState,
  action: ListSelectionAction,
): ListSelectionState {
  switch (action.type) {
    case "move": {
      // Clamp, never wrap: the command palette cursor and the question page's
      // j/k both stop at the edges; consistency beats vim muscle memory here.
      if (state.rowCount <= 0) return state;
      if (state.index === null)
        return { ...state, index: action.delta > 0 ? 0 : state.rowCount - 1 };
      return { ...state, index: clamp(state.index + action.delta, state.rowCount) };
    }
    case "clear":
      return { ...state, index: null };
    case "filtersChanged":
      return { index: null, rowCount: action.rowCount };
    case "rowsChanged":
      return {
        rowCount: action.rowCount,
        index: state.index === null ? null : clamp(state.index, action.rowCount),
      };
  }
}

/** The question id under the cursor, or null when the cursor is idle/in-range-safe. */
export function selectedId(
  state: ListSelectionState,
  ids: readonly string[],
): string | null {
  if (state.index === null) return null;
  return ids[state.index] ?? null;
}

/** Live-region copy for the cursor row: "" when nothing is selected. */
export function selectionAnnouncement(
  state: ListSelectionState,
  titles: readonly string[],
): string {
  if (state.index === null) return "";
  const title = titles[state.index];
  if (title === undefined) return "";
  return `Row ${state.index + 1} of ${titles.length}: ${title}`;
}

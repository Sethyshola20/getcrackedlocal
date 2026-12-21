// Pure shortcut metadata for the global help overlay. No side effects, no DOM
// access: WorkspaceLayout owns the keydown listener and renders the list.

/** One row of the help overlay: key chips on the left, description on the right. */
export type ShortcutRow = { keys: string[]; description: string };

/**
 * The global help binding: the user pressed Shift + "/".
 *
 * `key === "?"` already implies Shift on most layouts (Shift+/ produces "?"),
 * so on a standard keyboard the shiftKey check is redundant. It is kept anyway:
 * the predicate then states the binding exactly ("shift held, question mark
 * typed") and stays strict under remapped or virtual keyboards that can report
 * "?" with shiftKey === false. Cost: a layout with a dedicated unshifted "?"
 * key will not open help — accepted; such users can still reach the overlay
 * with Shift held on their physical keyboard layout.
 */
export function isHelpShortcut(key: string, shiftKey: boolean): boolean {
  return key === "?" && shiftKey;
}

/**
 * The rows shown in the help overlay. Only shortcuts that actually exist:
 * ⌘K / Ctrl-K opens the command palette (OverlayProvider), 1-9 / Enter / j-k
 * drive the question page (features/practice/keyboard.ts, also surfaced by the
 * page's own hint line), j-k / Enter / s / "/" drive the library list cursor
 * (features/library/useLibraryKeyboard.ts), Escape closes dialogs (Modal +
 * OverlayProvider) and drops the library cursor.
 */
export function buildShortcutRows(): ShortcutRow[] {
  return [
    { keys: ["?"], description: "Open this shortcut list" },
    { keys: ["⌘K", "Ctrl-K"], description: "Open the command palette" },
    // Page-local: these work on the question page only.
    { keys: ["1-9"], description: "Select an option (question page)" },
    { keys: ["Enter"], description: "Submit the answer (question page)" },
    { keys: ["j", "k"], description: "Next / previous (question page)" },
    // Page-local: these work in the question library only.
    { keys: ["j", "k", "↓", "↑"], description: "Move the row selection (library)" },
    { keys: ["Enter", "o"], description: "Open the selected question (library)" },
    { keys: ["s"], description: "Bookmark the selected question (library)" },
    { keys: ["/"], description: "Focus the search box (library)" },
    { keys: ["Escape"], description: "Close dialogs · clear library selection" },
  ];
}

// Pure keyboard-shortcut resolution for the question page. No side effects,
// no DOM access: the page owns the listener and dispatches on the result.

/** Elements whose keystrokes belong to the user's text (inputs, editors). */
export function isTypingContext(target: EventTarget | null): boolean {
  if (!target || typeof (target as { tagName?: unknown }).tagName !== "string")
    return false;
  const el = target as unknown as { tagName: string; isContentEditable?: boolean };
  // CodeMirror renders its content inside a contentEditable element.
  if (el.isContentEditable === true) return true;
  return el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT";
}

export type Shortcut =
  | { type: "option"; index: number }
  | { type: "submit" }
  | { type: "next" }
  | { type: "prev" }
  | { type: "none" };

/**
 * Map a key event's essential parts to a page shortcut. Digits 1-9 pick the
 * matching option (1 → index 0). Any modifier held → none, so ⌘K and
 * browser shortcuts are never captured. The feedback flow has no separate
 * reveal step (the solution renders as soon as feedback exists), so there
 * is no reveal shortcut.
 */
export function resolveShortcut(
  key: string,
  metaKey: boolean,
  ctrlKey: boolean,
  altKey: boolean,
): Shortcut {
  if (metaKey || ctrlKey || altKey) return { type: "none" };
  if (/^[1-9]$/.test(key)) return { type: "option", index: Number(key) - 1 };
  if (key === "Enter") return { type: "submit" };
  if (key === "j" || key === "n") return { type: "next" };
  if (key === "k" || key === "p") return { type: "prev" };
  return { type: "none" };
}

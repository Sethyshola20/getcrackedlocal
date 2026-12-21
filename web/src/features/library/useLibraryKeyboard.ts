import { useEffect, useRef } from "react";
import { useReducer } from "react";
import { useNavigate } from "react-router-dom";
import { useOverlays } from "../../shared/state/OverlayProvider";
import { isTypingContext } from "../practice/keyboard";
import { practiceApi } from "../practice/api";
import { useWorkspace } from "../workspace/WorkspaceProvider";
import {
  emptyListSelection,
  listSelectionReducer,
  resolveListKey,
  selectedId,
  selectionAnnouncement,
} from "./selection";

// Bookmarking reuses the question page's exact mutation (practiceApi.bookmark +
// refresh + toast) instead of mirroring the endpoint: one network contract,
// one source of truth. The existing pattern is await-then-refresh, not
// optimistic, so that is what runs here too — same toasts, same guest auth()
// fallback.

type Options = {
  /** Question ids of the rows visible on the current page, in render order. */
  ids: string[];
  /** Row titles in the same order, for the live-region announcement. */
  titles: string[];
  /** Signature of every filter that reshapes the list (search, selects, mode,
   * view, page). A change resets the cursor to none. */
  filterSignature: string;
  /** The list container; arrow keys act only while focus sits inside it. */
  listRef: { readonly current: HTMLElement | null };
  searchRef: { readonly current: HTMLInputElement | null };
};

/**
 * Keyboard cursor for the library list. Global rules copied from the command
 * palette / help overlay arbitration:
 * - an open global overlay (auth/search/palette/session) owns the keyboard;
 * - keys typed anywhere inside a [role="dialog"] (help overlay, page modals)
 *   belong to that dialog;
 * - keystrokes in inputs/selects/editors are text, except Escape (which only
 *   drops the cursor — it never closes the page and never steals focus back).
 */
export function useLibraryKeyboard({
  ids,
  titles,
  filterSignature,
  listRef,
  searchRef,
}: Options) {
  const { data, refresh } = useWorkspace();
  const { dialog, auth, toast } = useOverlays();
  const navigate = useNavigate();
  const [selection, dispatch] = useReducer(listSelectionReducer, emptyListSelection);
  const rowRefs = useRef<(HTMLAnchorElement | null)[]>([]);

  // Filters/mode/view/page changed → the standing cursor no longer means
  // anything: reset to none (reducer documents why).
  useEffect(() => {
    dispatch({ type: "filtersChanged", rowCount: ids.length });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filterSignature]);

  // Same filter, different rows (refresh after a bookmark toggle): clamp only.
  const rowSignature = ids.join("\u0000");
  useEffect(() => {
    dispatch({ type: "rowsChanged", rowCount: ids.length });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rowSignature]);

  // Visual scroll only — never focus(): the selected row scrolls into view
  // while focus stays wherever the user left it.
  const selected = selection.index;
  useEffect(() => {
    if (selected === null) return;
    rowRefs.current[selected]?.scrollIntoView({ block: "nearest" });
  }, [selected]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const action = resolveListKey(e.key, e.metaKey, e.ctrlKey, e.altKey);
      if (action.type === "none") return;
      // A global overlay owns the keyboard (same guard as the help overlay).
      if (dialog) return;
      // Any modal dialog in the tree (help overlay, page-level modals) has
      // focus inside it; its keys are its own.
      const target = e.target as HTMLElement | null;
      if (
        target &&
        typeof target.closest === "function" &&
        target.closest('[role="dialog"]')
      )
        return;
      // Text typed into inputs/selects/editors is never a shortcut; Escape is
      // not text and stays available to drop the cursor.
      if (action.type !== "clear" && isTypingContext(e.target)) return;
      // Arrow keys move the cursor only when the list already has focus; j/k
      // work anywhere on the page outside of typing contexts.
      if (
        (action.type === "down" || action.type === "up") &&
        !listRef.current?.contains(e.target as Node | null)
      )
        return;

      if (action.type === "down" || action.type === "up") {
        e.preventDefault();
        dispatch({ type: "move", delta: action.type === "down" ? 1 : -1 });
      } else if (action.type === "clear") {
        dispatch({ type: "clear" });
      } else if (action.type === "search") {
        // preventDefault stops the "/" from being inserted into the input we
        // are about to focus (insertion applies to the newly focused element).
        e.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
      } else {
        const id = selectedId(selection, ids);
        if (!id) return; // no cursor: native Enter on a focused row still works
        // A row that holds focus is its own activation target: Enter on it
        // must navigate THAT row natively, not pull the action back to the
        // cursor. The cursor only claims keys pressed outside the list.
        const onRow = (e.target as HTMLElement | null)?.closest?.(
          "[data-question-row]",
        );
        if (onRow && (action.type === "open" || action.type === "bookmark"))
          return;
        if (action.type === "open") {
          e.preventDefault(); // cursor wins over non-row focused elements
          navigate("/questions/" + id);
        } else {
          void toggleBookmark(id);
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selection, rowSignature, dialog, navigate, data, refresh, auth, toast]);

  async function toggleBookmark(id: string) {
    if (!data.user) {
      auth();
      return;
    }
    const wasSaved = !!data.progress[id]?.bookmarked;
    try {
      await practiceApi.bookmark(id, !wasSaved);
      await refresh();
      toast(
        wasSaved
          ? "Question removed from saved."
          : "Question saved for another thought.",
      );
    } catch (e) {
      toast((e as Error).message);
    }
  }

  return {
    selected,
    rowRefs,
    announcement: selectionAnnouncement(selection, titles),
  };
}

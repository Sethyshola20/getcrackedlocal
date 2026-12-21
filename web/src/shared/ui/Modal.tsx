import { X } from "lucide-react";
import type { ReactNode } from "react";
import { useEffect, useRef } from "react";
import { cx } from "../lib/styles";
import { tabCycleTarget } from "./focusTrap";

// Module-level stack of live dialogs: with two modals open at once (a global
// overlay on top of a page-level modal), only the TOPMOST one may answer to
// Escape and Tab — otherwise one keypress dismisses the whole stack.
const dialogStack: symbol[] = [];

export function Modal({
  close,
  children,
  className = "",
  label = "Workspace dialog",
}: {
  close: () => void;
  children: ReactNode;
  className?: string;
  // Accessible name of the dialog; defaults to the generic workspace name.
  label?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement;
    const old = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const token = Symbol("dialog");
    dialogStack.push(token);
    const isTopmost = () => dialogStack[dialogStack.length - 1] === token;
    const el = ref.current;
    // Disabled controls are not focusable: listing them breaks the trap
    // (focus() on them is a no-op, so Tab would get stuck at a boundary).
    const items = () =>
      el?.querySelectorAll<HTMLElement>(
        'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex="0"]',
      );
    items()?.[0]?.focus();
    const handler = (e: KeyboardEvent) => {
      if (!isTopmost()) return;
      if (e.key === "Escape") {
        close();
        return;
      }
      if (e.key !== "Tab") return;
      const all = items();
      if (!el || !all?.length) return;
      const active = document.activeElement as HTMLElement | null;
      if (!active || !el.contains(active)) {
        // Focus fell out of the dialog (e.g. a click on empty space left it
        // on body): pull it back rather than let Tab walk the page behind
        // the backdrop. Focus inside another open dialog is left alone.
        if (active === document.body) {
          e.preventDefault();
          (e.shiftKey ? all[all.length - 1] : all[0]).focus();
        }
        return;
      }
      const { target, preventDefault } = tabCycleTarget(
        Array.from(all),
        active,
        e.shiftKey,
      );
      if (preventDefault && target) {
        e.preventDefault();
        target.focus();
      }
    };
    document.addEventListener("keydown", handler);
    return () => {
      document.body.style.overflow = old;
      document.removeEventListener("keydown", handler);
      const index = dialogStack.indexOf(token);
      if (index >= 0) dialogStack.splice(index, 1);
      previous?.focus();
    };
  }, []);
  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div
        className={cx("modal", className)}
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label={label}
      >
        <button
          className="modal-close icon-button"
          aria-label="Close dialog"
          onClick={close}
        >
          <X size={19} />
        </button>
        {children}
      </div>
    </div>
  );
}

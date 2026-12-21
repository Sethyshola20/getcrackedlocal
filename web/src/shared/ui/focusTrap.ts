// Pure boundary math for the minimal dialog focus trap in Modal.tsx.
// The caller queries the focusable elements and reads the keyboard event;
// this function only decides where Tab must land, so the wrap-around
// behavior can be tested without a DOM.
export type TabCycle<T> = {
  // Element to focus, or null to let the browser perform the default move.
  target: T | null;
  // True when the default Tab behavior must be suppressed.
  preventDefault: boolean;
};

export function tabCycleTarget<T>(
  items: readonly T[],
  active: T | null,
  shiftKey: boolean,
): TabCycle<T> {
  if (!items.length) return { target: null, preventDefault: false };
  const first = items[0]!;
  const last = items[items.length - 1]!;
  if (shiftKey && active === first)
    return { target: last, preventDefault: true };
  if (!shiftKey && active === last)
    return { target: first, preventDefault: true };
  return { target: null, preventDefault: false };
}

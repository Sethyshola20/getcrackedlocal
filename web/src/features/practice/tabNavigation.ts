// Pure roving-tabindex math for the code workspace tablist (WAI-ARIA tabs
// pattern). The caller reads the keyboard event and applies focus; this
// function only decides which tab gains focus, so the wrap-around behavior
// can be tested without a DOM (same split as focusTrap.ts / Modal.tsx).
// Arrow navigation wraps between the last and first tab, per the tabs
// pattern's keyboard interaction: selection follows focus, so Left/Right
// always land on the adjacent (or opposite, for two tabs) tab, Home on the
// first and End on the last.
export function nextTabIndex(
  key: string,
  current: number,
  count: number,
): number | null {
  if (count <= 0 || current < 0 || current >= count) return null;
  switch (key) {
    case "ArrowLeft":
      return (current - 1 + count) % count;
    case "ArrowRight":
      return (current + 1) % count;
    case "Home":
      return 0;
    case "End":
      return count - 1;
    default:
      return null; // Unhandled key: the caller keeps the browser default.
  }
}

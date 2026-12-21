export type StoragePort = Pick<Storage, "getItem" | "setItem" | "removeItem">;
export function createBrowserStorage(resolve: () => StoragePort) {
  return {
    read(key: string): string | null {
      try {
        return resolve().getItem(key);
      } catch {
        return null;
      }
    },
    write(key: string, value: string): boolean {
      try {
        resolve().setItem(key, value);
        return true;
      } catch {
        return false;
      }
    },
    remove(key: string): boolean {
      try {
        resolve().removeItem(key);
        return true;
      } catch {
        return false;
      }
    },
  };
}
export const tabStorage = createBrowserStorage(() => window.sessionStorage);
export const persistentStorage = createBrowserStorage(
  () => window.localStorage,
);
export function parseStoredJSON(value: string | null): unknown {
  if (value === null) return null;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

export type Theme = "light" | "dark";
export const THEME_KEY = "understack_theme";
/** Window event dispatched after the document theme changes. */
export const THEME_EVENT = "understack-theme";

/** Pure theme resolution: explicit stored value wins, then system preference, then dark. */
export function resolveTheme(
  stored: string | null,
  prefersLight: boolean,
): Theme {
  if (stored === "light" || stored === "dark") return stored;
  return prefersLight ? "light" : "dark";
}

export function getTheme(): Theme {
  const prefersLight =
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-color-scheme: light)").matches;
  return resolveTheme(persistentStorage.read(THEME_KEY), prefersLight);
}

export function setTheme(theme: Theme): void {
  persistentStorage.write(THEME_KEY, theme);
}

const THEME_CHROME_COLOR: Record<Theme, string> = {
  dark: "#121212",
  light: "#f5f4f1",
};

/** Dispatch the theme-change event; target injectable so tests need no DOM. */
export function emitThemeChange(
  theme: Theme,
  target: { dispatchEvent(event: CustomEvent<Theme>): boolean } = window,
): void {
  target.dispatchEvent(new CustomEvent<Theme>(THEME_EVENT, { detail: theme }));
}

export function applyTheme(theme: Theme): void {
  document.documentElement.dataset.theme = theme;
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute("content", THEME_CHROME_COLOR[theme]);
  emitThemeChange(theme);
}

/** Resolve the stored-or-system theme once and apply it to the document. */
export function initTheme(): void {
  applyTheme(getTheme());
}

/** A stored value pins the theme only when it is exactly "light" or "dark";
 * anything else (including nothing) means the system preference rules. */
export function shouldFollowSystem(stored: string | null): boolean {
  return stored !== "light" && stored !== "dark";
}

/**
 * Subscribe to live OS theme changes. `onChange` fires only while the user
 * has no explicit stored preference — the stored value is re-read on every
 * change so a preference picked mid-session pins immediately. Returns an
 * unsubscribe function.
 */
export function watchSystemTheme(onChange: (theme: Theme) => void): () => void {
  if (
    typeof window === "undefined" ||
    typeof window.matchMedia !== "function"
  ) {
    return () => {};
  }
  const media = window.matchMedia("(prefers-color-scheme: light)");
  const listener = (event: MediaQueryListEvent) => {
    if (!shouldFollowSystem(persistentStorage.read(THEME_KEY))) return;
    onChange(resolveTheme(null, event.matches));
  };
  media.addEventListener("change", listener);
  return () => {
    media.removeEventListener("change", listener);
  };
}

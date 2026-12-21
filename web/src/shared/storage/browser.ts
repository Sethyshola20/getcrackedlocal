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

export function applyTheme(theme: Theme): void {
  document.documentElement.dataset.theme = theme;
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute("content", THEME_CHROME_COLOR[theme]);
}

/** Resolve the stored-or-system theme once and apply it to the document. */
export function initTheme(): void {
  applyTheme(getTheme());
}

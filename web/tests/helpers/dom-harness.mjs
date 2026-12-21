// Minimal DOM smoke-render harness for web/tests — NOT a test framework.
//
// What this file does, in order:
//   1. Registers an ESM load hook that compiles the repo's .tsx sources with
//      esbuild (already present as vite's own dependency — no extra install).
//      Node's --experimental-strip-types cannot read JSX syntax at all, so this
//      hook is the only way to import the real components from .mjs tests.
//   2. Boots a happy-dom Window and installs it as the ambient globals
//      (window/document/navigator/…). React 19 must see a DOM at RENDER time
//      (see editorTheme.ts: useState(readDocumentTheme) reads
//      document.documentElement synchronously), which is why this harness uses
//      createRoot + real events instead of react-dom/server static markup.
//   3. Stubs global fetch so the real WorkspaceProvider can mount: its data
//      arrives through /api/bootstrap (shared/api/client.ts), and effects only
//      run with a real root — a static render would show the boot spinner
//      forever. The stub is a transport seam only; all provider logic runs.
//
// Deliberately NOT covered here and never claimed by these tests: browser
// layout/painting, CodeMirror's real editing behavior, focus management inside
// happy-dom beyond what the components themselves observe.
import { registerHooks } from "node:module";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { transformSync } from "esbuild";
import { Window } from "happy-dom";

// --- 1. TSX load hook -------------------------------------------------------
// The src tree mixes explicit ".ts" imports with vite-style extensionless
// ones ("./tabNavigation"); vite resolves both, node's ESM resolver does not.
// The resolve hook retries with the extensions vite would try, so the tests
// load exactly the same modules the build bundles.
const TS_EXTENSIONS = [".ts", ".tsx", "/index.ts", "/index.tsx"];
registerHooks({
  resolve(specifier, context, nextResolve) {
    try {
      return nextResolve(specifier, context);
    } catch (error) {
      if (specifier.startsWith(".") || specifier.startsWith("/")) {
        for (const suffix of TS_EXTENSIONS) {
          try {
            return nextResolve(specifier + suffix, context);
          } catch {
            /* try the next extension */
          }
        }
      }
      throw error;
    }
  },
  load(url, context, nextLoad) {
    if (!url.endsWith(".tsx")) return nextLoad(url, context);
    const source = readFileSync(new URL(url), "utf8");
    const { code } = transformSync(source, {
      loader: "tsx",
      jsx: "automatic",
      format: "esm",
      target: "es2022",
      sourcefile: new URL(url).pathname,
    });
    return { format: "module", source: code, shortCircuit: true };
  },
});

// --- 2. happy-dom as the ambient DOM ---------------------------------------
const window = new Window({ url: "http://localhost/" });
const exposed = {
  window,
  document: window.document,
  navigator: window.navigator,
  HTMLElement: window.HTMLElement,
  HTMLInputElement: window.HTMLInputElement,
  HTMLTextAreaElement: window.HTMLTextAreaElement,
  Element: window.Element,
  Node: window.Node,
  CustomEvent: window.CustomEvent,
  Event: window.Event,
  KeyboardEvent: window.KeyboardEvent,
  MouseEvent: window.MouseEvent,
  MutationObserver: window.MutationObserver,
  Range: window.Range,
  DOMParser: window.DOMParser,
  // CodeMirror measures layout; happy-dom answers with zeros, which is fine
  // for a smoke render (no pixels involved).
  ResizeObserver: window.ResizeObserver ?? class { observe() {} unobserve() {} disconnect() {} },
  IntersectionObserver:
    window.IntersectionObserver ?? class { observe() {} unobserve() {} disconnect() {} },
  getComputedStyle: window.getComputedStyle.bind(window),
  requestAnimationFrame: window.requestAnimationFrame.bind(window),
  cancelAnimationFrame: window.cancelAnimationFrame.bind(window),
  localStorage: window.localStorage,
  sessionStorage: window.sessionStorage,
};
for (const [name, value] of Object.entries(exposed)) {
  Object.defineProperty(globalThis, name, {
    value,
    configurable: true,
    writable: true,
  });
}

// React 19's act() requires this flag to flush updates synchronously in tests.
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

// --- 3. fetch stub: the only seam between the suite and the backend ---------
let bootstrapResponse = { status: 200, body: null };
globalThis.fetch = async () =>
  new Response(JSON.stringify(bootstrapResponse.body), {
    status: bootstrapResponse.status,
    headers: { "Content-Type": "application/json" },
  });

/** Point the real WorkspaceProvider's /api/bootstrap call at a fixture. */
export function serveBootstrap(body) {
  bootstrapResponse = { status: 200, body };
}

/**
 * Render `ui` inside a MemoryRouter (the app mounts every view under one),
 * flush mount effects, and return the live container + cleanup.
 */
export async function renderInRouter(ui) {
  const { createElement } = await import("react");
  const { act } = await import("react");
  const { createRoot } = await import("react-dom/client");
  const { MemoryRouter } = await import("react-router-dom");
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container, {
    onUncaughtError(error) {
      throw error; // a crashed smoke render must fail loudly, not silently
    },
  });
  await act(async () => {
    root.render(createElement(MemoryRouter, null, ui));
  });
  return {
    container,
    unmount: async () => {
      await act(async () => root.unmount());
      container.remove();
    },
  };
}

/** Fire a real bubbling input event with the value React's control reads. */
export async function typeInto(input, value) {
  const { act } = await import("react");
  const setter = Object.getOwnPropertyDescriptor(
    globalThis.HTMLInputElement.prototype,
    "value",
  ).set;
  await act(async () => {
    setter.call(input, value);
    input.dispatchEvent(new window.Event("input", { bubbles: true }));
  });
}

/** Click an element and flush the resulting state updates. */
export async function click(el) {
  const { act } = await import("react");
  await act(async () => {
    el.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
  });
}

/** Dispatch a keydown on an element inside act() so state updates flush. */
export async function pressKey(el, key) {
  const { act } = await import("react");
  await act(async () => {
    el.dispatchEvent(
      new window.KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }),
    );
  });
}

/** A minimal-but-valid Bootstrap payload (web/src/features/workspace/model.ts). */
export function fakeBootstrap(overrides = {}) {
  return {
    courses: [],
    lessonProgress: {},
    user: null,
    topics: [{ id: "t-go", name: "Go", short: "Go", description: "", color: "#000", category: "languages" }],
    questions: [],
    paths: [],
    progress: {},
    notes: {},
    attempts: [],
    attemptsHasMore: false,
    activity: [],
    stats: { mastered: 0, attempts: 0, streak: 0, xp: 0, today: 0, due: 0 },
    ...overrides,
  };
}

export { window };

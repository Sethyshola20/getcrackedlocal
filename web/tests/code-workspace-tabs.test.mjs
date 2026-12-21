// Smoke render of CodeWorkspace's single-panel tabs (wave-8 invariants,
// asserted on RENDERED OUTPUT instead of the component's source text).
//
// The component is pure props (question/value/onChange/storageKey) so it needs
// no provider — the same React element the practice page mounts, rendered with
// createRoot. Both the click path and the keyboard path are exercised with
// real DOM events, including the roving-tabindex focus move.
//
// What it CANNOT prove: that CodeMirror's editing behaves (its editor mounts
// inside happy-dom but keystrokes/doc state are out of scope here), CSS
// layout, the run/test execution flow (practiceApi is never called), or the
// `window.confirm` guard on Reset file.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderInRouter, click, pressKey } from "./helpers/dom-harness.mjs";

const { CodeWorkspace } = await import("../src/features/practice/CodeWorkspace.tsx");

const goQuestion = {
  id: "q-channels",
  topic: "t-go",
  title: "Channels",
  difficulty: "Intermediate",
  format: "code",
  minutes: 12,
  tags: ["concurrency"],
  language: "go",
  code: "package main\n\nfunc main() {}\n",
  tests: "func TestMain(t *testing.T) {}\n",
};

async function renderWorkspace(overrides = {}) {
  const { container, unmount } = await renderInRouter(
    createElement(CodeWorkspace, {
      question: { ...goQuestion, ...overrides.question },
      value: "package main\n",
      onChange: () => {},
      storageKey: "smoke:tabs",
      ...overrides,
    }),
  );
  return { container, unmount };
}

function tabState(container) {
  const tabs = [...container.querySelectorAll("[role='tab']")];
  const panels = [...container.querySelectorAll("[role='tabpanel']")];
  return { tabs, panels };
}

test("the tablist renders two tabs controlling the one live panel", async () => {
  const { container, unmount } = await renderWorkspace();
  try {
    const { tabs, panels } = tabState(container);
    assert.equal(tabs.length, 2, "source and tests tabs are both present");
    assert.equal(panels.length, 1, "exactly ONE tabpanel is rendered");
    const tablist = container.querySelector("[role='tablist']");
    assert.equal(tablist.getAttribute("aria-label"), "Code files");
    const [source, tests] = tabs;
    assert.equal(source.id, "source-tab");
    assert.equal(tests.id, "tests-tab");
    // The wave-8 property, on rendered output in the default state: every tab
    // points at the panel that actually exists, derived from the active file.
    for (const tab of tabs) {
      assert.equal(
        tab.getAttribute("aria-controls"),
        panels[0].id,
        `${tab.id} aria-controls the live panel id`,
      );
    }
    assert.equal(panels[0].id, "source-panel", "the active file is source by default");
    assert.equal(panels[0].getAttribute("aria-labelledby"), "source-tab");
    assert.equal(source.getAttribute("aria-selected"), "true");
    assert.equal(tests.getAttribute("aria-selected"), "false");
    assert.equal(source.getAttribute("tabindex"), "0", "roving tabindex: active tab is reachable");
    assert.equal(tests.getAttribute("tabindex"), "-1", "roving tabindex: inactive tab is skipped");
  } finally {
    await unmount();
  }
});

test("switching tabs moves the single panel: aria-controls follows it", async () => {
  const { container, unmount } = await renderWorkspace();
  try {
    const testsTab = [...container.querySelectorAll("[role='tab']")].find(
      (t) => t.id === "tests-tab",
    );
    await click(testsTab);
    const { tabs, panels } = tabState(container);
    assert.equal(panels.length, 1, "still exactly one tabpanel after the switch");
    assert.equal(panels[0].id, "tests-panel", "the panel id swapped with the active file");
    for (const tab of tabs) {
      assert.equal(
        tab.getAttribute("aria-controls"),
        "tests-panel",
        `${tab.id} aria-controls follows the now-active tests panel`,
      );
    }
    assert.equal(panels[0].getAttribute("aria-labelledby"), "tests-tab");
    assert.equal(tabs[0].getAttribute("aria-selected"), "false");
    assert.equal(tabs[1].getAttribute("aria-selected"), "true");
    assert.equal(tabs[0].getAttribute("tabindex"), "-1");
    assert.equal(tabs[1].getAttribute("tabindex"), "0");
  } finally {
    await unmount();
  }
});

test("arrow keys move the roving tabindex and focus follows the selection", async () => {
  const { container, unmount } = await renderWorkspace();
  try {
    const tablist = container.querySelector("[role='tablist']");
    const testsTab = [...container.querySelectorAll("[role='tab']")].find((t) => t.id === "tests-tab");
    await pressKey(tablist, "ArrowRight");
    assert.equal(testsTab.getAttribute("aria-selected"), "true", "ArrowRight selects the tests tab");
    assert.equal(testsTab.getAttribute("tabindex"), "0");
    assert.equal(document.activeElement, testsTab, "focus follows the selection");
    // Wrap: ArrowLeft from the last tab returns to the first (WAI-ARIA tabs).
    await pressKey(tablist, "ArrowLeft");
    const sourceTab = [...container.querySelectorAll("[role='tab']")].find((t) => t.id === "source-tab");
    assert.equal(sourceTab.getAttribute("aria-selected"), "true", "ArrowLeft wraps back to source");
    assert.equal(document.activeElement, sourceTab);
  } finally {
    await unmount();
  }
});

test("a non-executable question renders the fallback textarea, no tabs", async () => {
  const { container, unmount } = await renderWorkspace({
    question: { language: "" },
  });
  try {
    assert.equal(container.querySelector("[role='tablist']"), null);
    const textarea = container.querySelector("textarea[aria-label='Your implementation']");
    assert.ok(textarea, "pseudocode questions get the plain textarea");
    assert.match(container.textContent, /Pseudocode/);
  } finally {
    await unmount();
  }
});

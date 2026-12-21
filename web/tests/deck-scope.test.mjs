// Rendered assertions for the settings page's Anki deck scope — the backend
// filter is covered by TestAnkiDeckTopicScope in Go; this file pins the
// MOUNTED control: one select offering every catalog topic above the
// download button, a plain href under "All topics", and the topic carried on
// the href as soon as one is chosen. The progress export link must stay
// untouched by the deck scope.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { fakeBootstrap, renderInRouter, serveBootstrap, window } from "./helpers/dom-harness.mjs";

const { SettingsPage } = await import("../src/features/settings/SettingsPage.tsx");
const { WorkspaceProvider } = await import("../src/features/workspace/WorkspaceProvider.tsx");
const { OverlayProvider } = await import("../src/shared/state/OverlayProvider.tsx");

const TOPICS = [
  { id: "t-go", name: "Go", short: "Go", description: "", color: "#0aa", category: "languages" },
  { id: "t-rust", name: "Rust", short: "Rust", description: "", color: "#b40", category: "languages" },
];

async function renderSettings() {
  serveBootstrap(
    fakeBootstrap({
      user: { id: "u1", name: "T", email: "t@t.dev", goal: 5, timezone: "UTC" },
      topics: TOPICS,
    }),
  );
  return renderInRouter(
    createElement(
      WorkspaceProvider,
      null,
      createElement(OverlayProvider, null, createElement(SettingsPage)),
    ),
  );
}

/** Pick an option on the real select and flush the state update. */
async function chooseOption(select, value) {
  const { act } = await import("react");
  await act(async () => {
    // The harness exposes only input/textarea prototypes as globals; the
    // select prototype comes from the happy-dom window itself.
    Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, "value").set.call(
      select,
      value,
    );
    select.dispatchEvent(new window.Event("change", { bubbles: true }));
  });
}

function ankiLink(container) {
  const link = [...container.querySelectorAll("a[download]")].find((a) =>
    a.textContent.includes("Download Anki deck (CSV)"),
  );
  assert.ok(link, "the Anki download link renders");
  return link;
}

test("the deck scope select offers every catalog topic above the download button", async () => {
  const { container, unmount } = await renderSettings();
  try {
    const select = container.querySelector("select");
    assert.ok(select, "the settings page renders a select");
    const options = [...select.querySelectorAll("option")];
    assert.deepEqual(
      options.map((o) => o.value),
      ["", ...TOPICS.map((t) => t.id)],
      "one option per topic after the All topics default",
    );
    assert.equal(options[0].textContent, "All topics");
    assert.equal(
      select.compareDocumentPosition(ankiLink(container)) &
        window.Node.DOCUMENT_POSITION_FOLLOWING,
      window.Node.DOCUMENT_POSITION_FOLLOWING,
      "the select sits above the download link",
    );
  } finally {
    await unmount();
  }
});

test("with All topics the download href stays plain", async () => {
  const { container, unmount } = await renderSettings();
  try {
    assert.equal(ankiLink(container).getAttribute("href"), "/api/export/anki.csv");
    assert.equal(
      [...container.querySelectorAll("a")].find((a) => a.textContent.includes("Export my progress"))
        ?.getAttribute("href"),
      "/api/export",
      "the progress export link is not affected by the deck scope",
    );
  } finally {
    await unmount();
  }
});

test("choosing a topic carries it on the download href", async () => {
  const { container, unmount } = await renderSettings();
  try {
    const select = container.querySelector("select");
    await chooseOption(select, "t-rust");
    assert.equal(
      ankiLink(container).getAttribute("href"),
      "/api/export/anki.csv?topic=t-rust",
    );
  } finally {
    await unmount();
  }
});

test("returning to All topics restores the plain href", async () => {
  const { container, unmount } = await renderSettings();
  try {
    const select = container.querySelector("select");
    await chooseOption(select, "t-go");
    assert.equal(
      ankiLink(container).getAttribute("href"),
      "/api/export/anki.csv?topic=t-go",
    );
    await chooseOption(select, "");
    assert.equal(ankiLink(container).getAttribute("href"), "/api/export/anki.csv");
  } finally {
    await unmount();
  }
});

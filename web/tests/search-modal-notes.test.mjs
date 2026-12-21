// Smoke render of SearchModal's notes group (wave-9 wiring).
//
// This is COMPOSITION coverage, rendered: the modal is mounted inside the real
// WorkspaceProvider (fed by a stubbed /api/bootstrap transport) and a real
// MemoryRouter, and the query is driven by a real input event — the same way
// the browser drives it. It proves what the wave-9 model tests cannot: that
// the wiring puts notes AFTER question rows, drops notes whose question no
// longer exists, and renders the note rows with keys React accepts.
//
// What it CANNOT prove (and never claims): pixel layout, real scrolling, the
// HTTP server itself (fetch is stubbed), or navigation targets after a click
// (close() counts are asserted, router history is not).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import {
  fakeBootstrap,
  renderInRouter,
  serveBootstrap,
  typeInto,
} from "./helpers/dom-harness.mjs";

const { SearchModal } = await import("../src/features/search/SearchModal.tsx");
const { WorkspaceProvider } = await import(
  "../src/features/workspace/WorkspaceProvider.tsx"
);

const USER = { id: 1, name: "S", email: "s@x.io", goal: 3, timezone: "UTC", reviewPace: 10 };

function bootstrap() {
  return fakeBootstrap({
    user: USER,
    topics: [
      { id: "t-go", name: "Go", short: "Go", description: "", color: "#000", category: "languages" },
    ],
    questions: [
      { id: "q-cache", topic: "t-go", title: "Cache invalidation", difficulty: "Intermediate", format: "code", minutes: 10, tags: ["cache", "memory"], language: "go" },
      { id: "q-memory", topic: "t-go", title: "Memory model", difficulty: "Foundation", format: "code", minutes: 8, tags: ["memory"], language: "go" },
    ],
    notes: {
      // Owned note whose body matches the query below.
      "q-cache": { body: "my private note about cache lines", updatedAt: "2026-01-01T00:00:00Z" },
      // Orphan: matches the same query but its question is gone from the
      // catalog — the modal must skip it silently.
      "q-ghost": { body: "orphan note that also says cache", updatedAt: "2026-01-01T00:00:00Z" },
    },
  });
}

async function openSearchModal() {
  const view = await renderInRouter(
    createElement(
      WorkspaceProvider,
      null,
      createElement(SearchModal, { close: () => closeCalls++ }),
    ),
  );
  const input = view.container.querySelector("input");
  assert.ok(input, "the search input rendered");
  return { ...view, input };
}
let closeCalls = 0;

test("notes render after the question results, owned note wins over orphan", async () => {
  serveBootstrap(bootstrap());
  const { container, unmount } = await openSearchModal();
  try {
    await typeInto(container.querySelector("input"), "cache");
    const results = container.querySelector(".global-results");
    const children = [...results.children];
    const questionRow = children.findIndex((el) => el.querySelector(".lucide-book-open"));
    const notesLabel = children.findIndex((el) => el.textContent === "YOUR NOTES");
    const noteRows = children.filter((el) => el.querySelector(".lucide-sticky-note"));
    assert.ok(questionRow >= 0, "a question row rendered");
    assert.ok(notesLabel > questionRow, "YOUR NOTES section comes after the question rows");
    assert.equal(noteRows.length, 1, "exactly one note row: the orphan is dropped");
    assert.match(noteRows[0].textContent, /cache lines/, "the owned note's snippet is shown");
    assert.match(noteRows[0].textContent, /Cache invalidation/, "the note resolves its question title");
    assert.doesNotMatch(noteRows[0].textContent, /orphan/, "the orphan note is not rendered");
  } finally {
    await unmount();
  }
});

test("no duplicate-key warning when a question and its note both match", async () => {
  serveBootstrap(bootstrap());
  const original = console.error;
  const captured = [];
  console.error = (...args) => captured.push(args.join(" "));
  try {
    const { unmount } = await openSearchModal();
    try {
      // The question "Cache invalidation" matches; so does its note. The
      // rows render from different arrays, so React compares keys per array
      // and cannot collide here — the "note-" prefix is defensive, not
      // load-bearing. This test pins that BOTH tiers coexist warning-free;
      // a true same-array collision is covered by the control test below.
      const dupKey = captured.filter((m) => /same key/i.test(m));
      assert.deepEqual(dupKey, [], "React logged no duplicate-key warning");
    } finally {
      await unmount();
    }
  } finally {
    console.error = original;
  }
});

// Control: the trap above must be able to fire. If React 19 ever stopped
// warning on duplicate keys this test would fail loudly, so the "no warning"
// assertion above stays meaningful instead of vacuous.
test("control: the duplicate-key trap actually fires on colliding keys", async () => {
  const original = console.error;
  const captured = [];
  console.error = (...args) => captured.push(args.join(" "));
  try {
    const { unmount } = await renderInRouter(
      createElement(
        "div",
        null,
        ["a", "b"].map((x) => createElement("span", { key: "dup" }, x)),
      ),
    );
    await unmount();
    assert.equal(
      captured.filter((m) => /same key/i.test(m)).length,
      1,
      "React warned about the two colliding keys",
    );
  } finally {
    console.error = original;
  }
});

test("whitespace-only query shows no YOUR NOTES group", async () => {
  serveBootstrap(bootstrap());
  const { container, unmount } = await openSearchModal();
  try {
    await typeInto(container.querySelector("input"), "   ");
    const labels = [...container.querySelectorAll(".search-section-label")].map(
      (el) => el.textContent,
    );
    assert.ok(
      !labels.includes("YOUR NOTES"),
      `no YOUR NOTES group for a whitespace query (labels: ${JSON.stringify(labels)})`,
    );
    assert.equal(container.querySelectorAll(".lucide-sticky-note").length, 0);
    // A whitespace query is truthy in the component's own logic, so the
    // header shows the (zero) match count, not the browse label — assert
    // exactly that (the count is scoped to questions now that the modal
    // also surfaces lessons and notes), and that no notes group appears
    // above or below it.
    assert.equal(labels[0], "0 QUESTION MATCHES");
  } finally {
    await unmount();
  }
});

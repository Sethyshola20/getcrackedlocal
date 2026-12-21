// Regression tests for the axe re-audit (feat/axeaudit): the four real
// violations axe.run() exposed on the routes the wave-6 matrix never
// covered (/questions/:id, /paths, /courses), asserted as the structural
// invariants the audit checked — not as axe itself:
//
//   1. heading-order: walking the page's h1–h6 in DOM order, a level may
//      never increase by more than one. Exposed: /paths and /courses card
//      titles were h3 directly under the page h1; the question page's aside
//      opened with a decorative h3 and a depth h4 under the question h1.
//   2. landmark-unique: the app renders at most two complementary landmarks
//      (shell sidebar + question aside) and BOTH carry a distinguishing
//      accessible name. Exposed: two unlabeled <aside>s on /questions/:id.
//
// Mounted like the audit: the real App (OverlayProvider > WorkspaceProvider >
// WorkspaceLayout, lazy routes included) under the shared happy-dom harness
// with a realistic bootstrap. NOT proven here: axe rules that need real
// rendering (color contrast, link-in-text-block) — see the audit report.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement, act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
// Importing the harness first installs the esbuild/tsx load hook and the
// happy-dom globals the React render below depends on.
import { fakeBootstrap } from "./helpers/dom-harness.mjs";

const { default: App } = await import("../src/app/App.tsx");

// --- seed (trimmed mirror of the audit seed) ---------------------------------

const TOPICS = [
  { id: "go", name: "Go", short: "Go", description: "Concurrency and runtime behaviour.", color: "#00add8", category: "languages" },
  { id: "rust", name: "Rust", short: "Rust", description: "Ownership, borrowing, memory.", color: "#dea584", category: "languages" },
];
const QUESTION_RUST = {
  id: "rust-publication", topic: "rust", title: "Why must &mut be exclusive to publish data safely?",
  difficulty: "Foundation", format: "choice", minutes: 6, tags: ["core"],
  prompt: "Explain your reasoning.", options: ["A", "B"],
};
const QUESTIONS = [
  QUESTION_RUST,
  { id: "go-channel-close", topic: "go", title: "Who should close this channel, and why?", difficulty: "Foundation", format: "choice", minutes: 5, tags: ["core"], options: ["Sender", "Receiver"] },
  { id: "go-goroutine-leak", title: "Why does this goroutine leak?", topic: "go", difficulty: "Foundation", format: "choice", minutes: 4, tags: ["core"], options: ["Unbuffered", "Nothing"] },
  { id: "backpressure-queue", title: "Where should this backpressure boundary live?", topic: "go", difficulty: "Intermediate", format: "explanation", minutes: 13, tags: ["core"] },
];
const PROGRESS = (questionId, patch = {}) => ({
  questionId, attempts: 2, bestScore: 65, lastScore: 65,
  dueAt: "2026-01-02T09:00:00Z", interval: 1, bookmarked: false, ...patch,
});
const BOOT = fakeBootstrap({
  user: { id: 1, name: "Sethy Laleye", email: "s@x.io", goal: 5, timezone: "UTC", reviewPace: 10 },
  topics: TOPICS,
  questions: QUESTIONS,
  courses: [
    {
      id: "rust", topic: "rust", title: "Rust: memory you can reason about",
      description: "Ownership from first principles to lock-free structures.",
      prerequisites: ["Comfort with stack vs heap"],
      outcomes: ["Reason about borrows without the compiler"],
      modules: [{ id: "m-rust-1", title: "Ownership", description: "The core rule.", level: "Foundation" }],
      lessons: [
        { id: "lesson-rust-1", title: "Sharing data across threads", summary: "Exclusive access is the price of a race-free publication.", moduleId: "m-rust-1", kind: "concept", objectives: ["Explain aliasing XOR mutability"], body: "## Aliasing XOR mutability", minutes: 18, questionIds: ["rust-publication"] },
        { id: "lesson-rust-2", title: "Epoch reclamation", summary: "Safe reclamation without stalls.", moduleId: "m-rust-1", kind: "workshop", objectives: ["Reason about epochs"], body: "## Epochs", minutes: 15, questionIds: ["epoch-reclamation"] },
      ],
    },
  ],
  paths: [
    {
      id: "concurrency-under-load", name: "Concurrency under load",
      description: "From goroutine hygiene to backpressure at the edges.",
      color: "#00add8", icon: "zap", topics: ["go"],
      questionIds: ["go-goroutine-leak", "backpressure-queue"],
    },
  ],
  progress: {
    "rust-publication": PROGRESS("rust-publication", { bestScore: 90, attempts: 3, bookmarked: true }),
    "go-goroutine-leak": PROGRESS("go-goroutine-leak", { dueAt: "2020-01-01T00:00:00Z" }),
  },
  notes: {
    "rust-publication": { body: "Alias XOR mutability.", updatedAt: "2026-01-01T10:00:00Z" },
  },
  attempts: [
    { id: 3, questionId: "rust-publication", title: QUESTION_RUST.title, topic: "rust", answer: "", choices: [0], score: 90, createdAt: "2026-01-03T09:00:00Z", elapsedSeconds: 240, criteria: [true] },
    { id: 2, questionId: "backpressure-queue", title: "Where should this backpressure boundary live?", topic: "go", answer: "Waiting for its rubric reflection.", choices: [], score: -1, createdAt: "2026-01-02T15:00:00Z", elapsedSeconds: 300, criteria: [] },
  ],
  attemptsHasMore: false,
  activity: [{ date: "2026-01-01", count: 2 }, { date: "2026-01-03", count: 1 }],
  stats: { mastered: 1, attempts: 2, streak: 2, xp: 130, today: 1, due: 1 },
});

// --- mount the real app at a route -------------------------------------------

// URL-dispatching transport seam (same discipline as taught-in.test.mjs —
// the shared harness's bootstrap-only stub would answer the question page's
// /api/questions/:id fetch with the whole bootstrap object). Each test file
// is its own node process, so reassigning fetch here is contained; every
// unstubbed URL throws rather than rendering against a wrong payload.
function serveRoutes(routes) {
  globalThis.fetch = async (input) => {
    const path = String(input).replace(/^https?:\/\/[^/]+/, "").split("?")[0];
    if (!(path in routes)) throw new Error("unstubbed fetch: " + path);
    return new Response(JSON.stringify(routes[path]), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  };
}

async function mountAt(route) {
  serveRoutes({
    "/api/bootstrap": BOOT,
    "/api/questions/rust-publication": QUESTION_RUST,
  });
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container, {
    onUncaughtError(error) { throw error; },
  });
  await act(async () => {
    root.render(createElement(MemoryRouter, { initialEntries: [route] }, createElement(App)));
  });
  // Lazy routes resolve async; poll until the route's content is present.
  for (let i = 0; i < 400; i++) {
    if (container.querySelector("h1")) break;
    await act(async () => { await new Promise((r) => setTimeout(r, 5)); });
  }
  return {
    container,
    unmount: async () => {
      await act(async () => root.unmount());
      container.remove();
    },
  };
}

// --- the two audit invariants -------------------------------------------------

/** The heading-order invariant axe enforced: in DOM order, a heading level
 * may never increase by more than one (drops are always allowed). Returns
 * the offending heading text instead of throwing, so the failure names it. */
function firstHeadingOrderJump(container) {
  let previous = 0;
  for (const h of container.querySelectorAll("h1, h2, h3, h4, h5, h6")) {
    const level = Number(h.tagName[1]);
    if (previous && level > previous + 1) {
      return `${h.tagName} "${h.textContent.trim().slice(0, 40)}" after h${previous}`;
    }
    previous = level;
  }
  return null;
}

/** The landmark-unique invariant for this app's complementary regions: every
 * <aside> (role complementary) must carry a distinguishing accessible name —
 * aria-label, or aria-labelledby resolving to a real element. */
function unlabeledAsides(container) {
  return [...container.querySelectorAll("aside")].filter(
    (aside) =>
      !aside.getAttribute("aria-label") &&
      !(aside.getAttribute("aria-labelledby") &&
        container.querySelector(`#${CSS.escape(aside.getAttribute("aria-labelledby"))}`)),
  );
}

// --- the route regressions ----------------------------------------------------

test("overview (shell only): heading order holds and the sidebar landmark is named", async () => {
  const { container, unmount } = await mountAt("/");
  try {
    assert.equal(firstHeadingOrderJump(container), null, "no heading level skip on /");
    assert.deepEqual(unlabeledAsides(container).map((a) => a.className), [], "every aside is named");
  } finally {
    await unmount();
  }
});

test("paths: card titles are h2 — the page h1 is never followed by an h3", async () => {
  const { container, unmount } = await mountAt("/paths");
  try {
    const cards = container.querySelectorAll(".path-card");
    assert.ok(cards.length >= 1, "at least one path card rendered");
    assert.ok(cards[0].querySelector("h2"), "path card title is an h2 (was h3)");
    assert.equal(cards[0].querySelector("h3"), null, "no h3 left in the card");
    assert.equal(firstHeadingOrderJump(container), null, "no heading level skip on /paths");
  } finally {
    await unmount();
  }
});

test("courses: curriculum card titles are h2 — no h1→h3 skip on the list page", async () => {
  const { container, unmount } = await mountAt("/courses");
  try {
    const cards = container.querySelectorAll(".curriculum-card");
    assert.ok(cards.length >= 1, "at least one course card rendered");
    assert.ok(cards[0].querySelector("h2"), "curriculum card title is an h2 (was h3)");
    assert.equal(cards[0].querySelector("h3"), null, "no h3 left in the card");
    assert.equal(firstHeadingOrderJump(container), null, "no heading level skip on /courses");
  } finally {
    await unmount();
  }
});

test("question page: aside is a named landmark and carries no heading skip", async () => {
  const { container, unmount } = await mountAt("/questions/rust-publication");
  try {
    const aside = container.querySelector(".question-aside");
    assert.ok(aside, "the question aside rendered");
    assert.equal(aside.getAttribute("aria-label"), "Question context", "aside carries its distinguishing name");
    assert.equal(aside.querySelector("h3, h4"), null, "aside has no h3/h4 (was decorative h3 + depth h4)");
    const sidebar = container.querySelector(".sidebar");
    assert.equal(sidebar?.getAttribute("aria-label"), "Workspace sidebar", "shell sidebar is named too");
    assert.equal(firstHeadingOrderJump(container), null, "no heading level skip on /questions/:id");
  } finally {
    await unmount();
  }
});

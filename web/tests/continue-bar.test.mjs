// Rendered assertions for the "continue where you left off" bar — the
// decision function is covered by continue.test.mjs; this file pins the
// MOUNTED component: hidden at zero attempts, live title, and the
// session-queue link rule.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { fakeBootstrap, renderInRouter, serveBootstrap } from "./helpers/dom-harness.mjs";

const { ContinueBar } = await import("../src/features/overview/ContinueBar.tsx");
const { WorkspaceProvider } = await import("../src/features/workspace/WorkspaceProvider.tsx");
const { OverlayProvider } = await import("../src/shared/state/OverlayProvider.tsx");

const QUESTION = {
  id: "go-channels",
  topic: "t-go",
  title: "A buffered channel does not block until full",
  minutes: 6,
  prompt: "",
  hints: [],
  rubric: [],
  tags: [],
  format: "explain",
  difficulty: "foundation",
  references: [],
  followUp: "",
  solution: "",
  criteria: [],
};

async function renderBar({ attempts = [], queue = [] } = {}) {
  serveBootstrap(
    fakeBootstrap({
      user: { id: "u1", name: "T", email: "t@t.dev" },
      questions: [QUESTION],
      attempts,
    }),
  );
  sessionStorage.setItem("understack-session", JSON.stringify(queue));
  const view = await renderInRouter(
    createElement(
      WorkspaceProvider,
      null,
      createElement(OverlayProvider, null, createElement(ContinueBar)),
    ),
  );
  return view;
}

const ATTEMPT = (id) => ({
  id,
  questionId: "go-channels",
  topic: "t-go",
  answer: "",
  choices: [],
  score: 100,
  createdAt: "2026-12-21T10:00:00Z",
  elapsedSeconds: 30,
  criteria: [],
});

test("continue bar renders the live question title and links it", async () => {
  const { container } = await renderBar({ attempts: [ATTEMPT(1)] });
  const link = container.querySelector("a");
  assert.ok(link, "bar renders a link");
  assert.match(link.getAttribute("href"), /\/questions\/go-channels$/);
  assert.ok(link.textContent.includes(QUESTION.title), "visible text is the question title");
});

test("continue bar links into the live session queue when it holds the question", async () => {
  const { container } = await renderBar({ attempts: [ATTEMPT(1)], queue: ["go-channels"] });
  assert.match(
    container.querySelector("a").getAttribute("href"),
    /session=1/,
    "queue hit resumes the session",
  );
});

test("continue bar links plain when the session queue no longer holds the question", async () => {
  const { container } = await renderBar({ attempts: [ATTEMPT(1)], queue: ["other-q"] });
  assert.doesNotMatch(
    container.querySelector("a").getAttribute("href"),
    /session=1/,
    "stale queue must not fake a session resume",
  );
});

test("continue bar renders nothing at zero attempts", async () => {
  const { container } = await renderBar({ attempts: [] });
  assert.equal(container.querySelector("a"), null, "no attempts, no bar");
});

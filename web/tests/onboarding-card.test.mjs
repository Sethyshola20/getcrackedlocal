// Smoke render of OnboardingCard: mounting states and action wiring.
//
// Mounted inside the REAL WorkspaceProvider (bootstrap payload stubbed at the
// fetch boundary) and the REAL OverlayProvider — the card's two context
// dependencies. State transitions are driven by real clicks; the overlay
// probe below reads the actual overlay context value, so "actions wired" is
// proven through the provider, not by counting buttons alone.
//
// What it CANNOT prove: that a started session dialog eventually opens (the
// dialog rendering lives in GlobalOverlays, not mounted here), visual
// layout, or that `Link` navigation works beyond React Router's own contract.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import {
  fakeBootstrap,
  renderInRouter,
  serveBootstrap,
  click,
} from "./helpers/dom-harness.mjs";

const { OnboardingCard } = await import("../src/features/overview/OnboardingCard.tsx");
const { WorkspaceProvider } = await import("../src/features/workspace/WorkspaceProvider.tsx");
const { OverlayProvider, useOverlays } = await import(
  "../src/shared/state/OverlayProvider.tsx"
);

const STEP_LABELS = [
  "Answer your first question",
  "Leave yourself a private note",
  "Answer two questions",
  "Practice two days in a row",
];

// Renders the card under both real providers plus, optionally, a probe that
// surfaces the overlay context's dialog state, so a click's effect is
// observable. Pass { probe: false } to get an otherwise-empty container —
// needed when asserting the card renders null.
async function renderCard(overrides = {}, { probe = true } = {}) {
  serveBootstrap(fakeBootstrap(overrides));
  const observed = [];
  function OverlayProbe() {
    const { dialog } = useOverlays();
    observed.push(dialog);
    return createElement(
      "span",
      { id: "overlay-probe" },
      dialog ? `${dialog.kind}:${dialog.topic}` : "none",
    );
  }
  const view = await renderInRouter(
    createElement(
      WorkspaceProvider,
      null,
      createElement(
        OverlayProvider,
        null,
        createElement(OnboardingCard),
        probe ? createElement(OverlayProbe) : null,
      ),
    ),
  );
  return { ...view, observed };
}

function rows(container) {
  // The card's section holds the .section-heading div plus the rows panel;
  // rows are the direct children of the non-heading div.
  return [
    ...container.querySelectorAll(
      "section[aria-label='Getting started'] > div:not(.section-heading) > div",
    ),
  ];
}

test("guest sees no onboarding card at all", async () => {
  const { container, unmount } = await renderCard({ user: null }, { probe: false });
  try {
    assert.equal(
      container.querySelector("section[aria-label='Getting started']"),
      null,
      "no Getting started section for a signed-out user",
    );
    assert.equal(container.textContent.trim(), "", "the card renders null, not an empty shell");
  } finally {
    await unmount();
  }
});

test("all steps done means no card, not an empty checklist", async () => {
  const { container, unmount } = await renderCard(
    {
      user: { id: 1, name: "S", email: "s@x.io", goal: 3, timezone: "UTC", reviewPace: 10 },
      stats: { mastered: 0, attempts: 2, streak: 2, xp: 10, today: 1, due: 0 },
      notes: { "q-cache": { body: "n", updatedAt: "2026-01-01T00:00:00Z" } },
    },
    { probe: false },
  );
  try {
    assert.equal(container.querySelector("section[aria-label='Getting started']"), null);
    assert.equal(container.textContent.trim(), "");
  } finally {
    await unmount();
  }
});

test("partial progress renders the four steps in order with wired actions", async () => {
  const { container, unmount } = await renderCard({
    user: { id: 1, name: "S", email: "s@x.io", goal: 3, timezone: "UTC", reviewPace: 10 },
    stats: { mastered: 0, attempts: 1, streak: 0, xp: 0, today: 1, due: 0 },
    notes: {},
  });
  try {
    const card = container.querySelector("section[aria-label='Getting started']");
    assert.ok(card, "the card renders while steps are open");
    const rendered = rows(container).map((row) => row.children[1].firstElementChild.textContent);
    assert.deepEqual(rendered, STEP_LABELS, "the four steps render in order with the right labels");
    assert.match(card.textContent, /1 of 4 done/);

    const byLabel = Object.fromEntries(
      rows(container).map((row) => [row.children[1].firstElementChild.textContent, row]),
    );
    // Done step: completed affordance, no action.
    assert.ok(byLabel[STEP_LABELS[0]].querySelector("svg"), "the done step shows its state icon");
    assert.equal(byLabel[STEP_LABELS[0]].querySelector("a, button"), null);
    // Open steps: each carries its own action affordance, wired to its target.
    const noteLink = byLabel[STEP_LABELS[1]].querySelector("a");
    assert.ok(noteLink, "the note step links somewhere");
    assert.equal(noteLink.getAttribute("href"), "/questions", "the note step routes to the library");
    assert.match(noteLink.textContent, /Open a question/);
    const reviewButton = [...byLabel[STEP_LABELS[2]].querySelectorAll("button")].find((b) =>
      /Review due/.test(b.textContent),
    );
    assert.ok(reviewButton, "the review step has its Review due button");
    const streakButton = [...byLabel[STEP_LABELS[3]].querySelectorAll("button")].find((b) =>
      /Practice again/.test(b.textContent),
    );
    assert.ok(streakButton, "the streak step has its Practice again button");
  } finally {
    await unmount();
  }
});

test("card buttons open a session through the real overlay context", async () => {
  const { container, unmount } = await renderCard({
    user: { id: 1, name: "S", email: "s@x.io", goal: 3, timezone: "UTC", reviewPace: 10 },
    stats: { mastered: 0, attempts: 1, streak: 0, xp: 0, today: 1, due: 0 },
    notes: {},
  });
  try {
    const probeText = () => container.querySelector("#overlay-probe").textContent;
    assert.equal(probeText(), "none");
    const reviewButton = [...container.querySelectorAll("button")].find((b) =>
      /Review due/.test(b.textContent),
    );
    await click(reviewButton);
    assert.equal(probeText(), "session:due", "Review due requests a due-review session");
    const practiceButton = [...container.querySelectorAll("button")].find((b) =>
      /Practice again/.test(b.textContent),
    );
    await click(practiceButton);
    assert.equal(probeText(), "session:", "Practice again requests a plain session");
  } finally {
    await unmount();
  }
});

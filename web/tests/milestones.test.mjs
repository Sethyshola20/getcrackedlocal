// Milestones: the honest-surfacing model (web/src/features/overview/milestones.ts),
// then a smoke render of the OverviewPage integration through the real
// providers — the replaced stat sub-line and the knowledge-map chips.
//
// The cleared semantics under test are the placement conventions exactly:
// attempted = a progress row with at least one attempt, passed = attempted
// AND bestScore >= MASTERY_SCORE (web/src/features/library/placement.ts:36-38),
// cross-checked against the real recommendLevel() evidence in one test.
//
// What the render tests CANNOT prove: real layout at phone width (the
// opt-in browser smoke script owns the 390px overflow gate), painting, and
// hover-title discoverability.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import {
  clearedLevels,
  isCleared,
  milestonesFromProgress,
} from "../src/features/overview/milestones.ts";
import { recommendLevel } from "../src/features/library/placement.ts";
import {
  fakeBootstrap,
  renderInRouter,
  serveBootstrap,
} from "./helpers/dom-harness.mjs";

const { Overview } = await import("../src/features/overview/OverviewPage.tsx");
const { WorkspaceProvider } = await import(
  "../src/features/workspace/WorkspaceProvider.tsx"
);
const { OverlayProvider } = await import(
  "../src/shared/state/OverlayProvider.tsx"
);

const topics = [
  { id: "go", name: "Go", color: "#5f9ea0" },
  { id: "rust", name: "Rust", color: "#c96f4a" },
];
const question = (id, topic, difficulty = "Foundation") => ({
  id,
  topic,
  title: id,
  difficulty,
  format: "explanation",
  minutes: 5,
  tags: [],
});
const entry = (attempts, bestScore, lastScore = bestScore) => ({
  questionId: "x",
  attempts,
  bestScore,
  lastScore,
  dueAt: "2026-01-01T00:00:00Z",
  interval: 1,
  bookmarked: false,
});

// --- 1. Empty account: silence, not theater --------------------------------

test("an empty account gets no milestone", () => {
  assert.equal(
    milestonesFromProgress([], {}, [], { mastered: 0 }),
    null,
    "no questions, no progress, no stats — null",
  );
  const questions = [question("g1", "go"), question("g2", "go")];
  assert.equal(
    milestonesFromProgress(questions, {}, topics, { mastered: 0 }),
    null,
    "a real catalog with no attempts is still no milestone",
  );
  assert.equal(
    milestonesFromProgress(questions, { g1: entry(2, 55) }, topics, {
      mastered: 0,
    }),
    null,
    "attempts below mastery are attempts, not masteries",
  );
});

// --- 2. Count-rung freshness -------------------------------------------------

test("a just-reached rung surfaces; one 20% into the next gap does not", () => {
  const milestone = (mastered) =>
    milestonesFromProgress(
      [question("g1", "go"), question("g2", "go")],
      {},
      topics,
      { mastered },
    );
  assert.deepEqual(milestone(1), {
    kind: "count-rung",
    rung: 1,
    sentence: "First one mastered.",
  });
  assert.equal(milestone(2)?.rung, 1, "2 traveled of the 1→10 gap: still fresh");
  assert.equal(milestone(3), null, "3 of the 9-gap traveled — 10 is close");
  assert.equal(milestone(12)?.rung, 10, "the documented example: 12 surfaces 10");
  assert.deepEqual(milestone(12)?.sentence, "Past the 10 mark.");
  assert.equal(milestone(13), null, "exactly 20% of the gap is already stale");
  assert.equal(milestone(21), null, "the documented example: 21 does not");
  assert.equal(milestone(25)?.rung, 25);
  assert.equal(milestone(29)?.rung, 25, "4 of the 25→50 gap: 4 < 5");
  assert.equal(milestone(30), null);
  assert.equal(milestone(100)?.rung, 100);
  assert.equal(milestone(115)?.rung, 100, "15 traveled of the 100→180 gap (20% = 16)");
  assert.equal(milestone(116), null, "exactly 16 traveled: stale");
  assert.equal(milestone(180)?.rung, 180);
  assert.equal(milestone(216), null, "36 of the 180→360 gap is past 20%");
  assert.equal(milestone(360)?.rung, 360);
  assert.equal(
    milestone(365)?.rung,
    360,
    "the ladder's top rung has no next rung to dim it",
  );
});

test("the highest rung reached is the one reported, never an older one", () => {
  const milestone = milestonesFromProgress([], {}, [], { mastered: 51 });
  assert.equal(milestone?.kind, "count-rung");
  assert.equal(milestone?.rung, 50, "50, not 25 or 10");
});

// --- 3. Topic-cleared: the strongest claim ----------------------------------

const goCleared = {
  "g1": entry(2, 90, 70),
  "g2": entry(1, 80, 80), // the mastery boundary itself counts
};

test("a fully cleared topic outranks a fresh count rung", () => {
  const milestone = milestonesFromProgress(
    [question("g1", "go"), question("g2", "go"), question("r1", "rust")],
    { ...goCleared, "r1": entry(1, 40, 40) },
    topics,
    { mastered: 12 }, // the 10-rung would be fresh on its own
  );
  assert.equal(milestone?.kind, "topic-cleared", "the topic claim wins");
  assert.deepEqual(milestone, {
    kind: "topic-cleared",
    topicId: "go",
    topicName: "Go",
    topicsUncleared: 1,
    sentence: "Go fully mastered — 1 topic still uncleared.",
  });
});

test("two cleared topics: first in canonical topic order wins", () => {
  const milestone = milestonesFromProgress(
    [question("g1", "go"), question("r1", "rust")],
    { "g1": entry(1, 100), "r1": entry(1, 100) },
    topics,
    { mastered: 2 },
  );
  assert.equal(milestone?.topicId, "go");
  assert.equal(milestone?.topicsUncleared, 0);
  assert.equal(milestone?.sentence, "Go fully mastered — the whole map is.");
});

// --- 4. Partial topics claim nothing ----------------------------------------

test("a partially cleared topic is no milestone and no chip", () => {
  const questions = [question("g1", "go"), question("g2", "go")];
  const partial = { "g1": entry(1, 100, 100), "g2": entry(3, 40, 10) };
  assert.equal(isCleared(questions, partial), false);
  // ...and the fall-through is the count rung, not a topic sentence
  const milestone = milestonesFromProgress(questions, partial, topics, {
    mastered: 12,
  });
  assert.equal(milestone?.kind, "count-rung");
  assert.deepEqual(
    clearedLevels(questions, partial, topics),
    [[], []],
    "no level claims a partial cell",
  );
});

test("one unattempted question refuses the chip even with perfect scores elsewhere", () => {
  const questions = [question("g1", "go"), question("g2", "go")];
  const progress = { "g1": entry(1, 100, 100) };
  assert.equal(isCleared(questions, progress), false);
  assert.deepEqual(clearedLevels(questions, progress, topics), [[], []]);
});

// --- 5. Cleared-level detection matches the placement semantics -------------

test("level chips agree with placement's attempted/passed evidence", () => {
  const questions = [
    question("g1", "go", "Foundation"),
    question("g2", "go", "Foundation"),
    question("g3", "go", "Intermediate"),
  ];
  const progress = {
    "g1": entry(2, 90, 70),
    "g2": entry(1, 80, 80),
    "g3": entry(1, 40, 40), // attempted, below mastery
  };
  const recommendation = recommendLevel(questions, progress);
  assert.ok(recommendation, "placement has an edge to report here");
  const evidence = Object.fromEntries(
    recommendation.evidence.map((e) => [e.level, e]),
  );
  const [chips] = clearedLevels(questions, progress, topics);
  assert.deepEqual(
    chips.map((c) => c.label),
    ["L1 cleared"],
    "Foundation is fully attempted and passed; Intermediate is not",
  );
  // The equivalence itself, per level: a chip exists exactly when
  // placement's counting sees every catalog question of that level
  // attempted and every attempt passed.
  const catalogTotals = { Foundation: 2, Intermediate: 1, Expert: 0 };
  for (const [level, total] of Object.entries(catalogTotals)) {
    const e = evidence[level] ?? { attempted: 0, passed: 0 };
    const chipped = chips.some((c) => c.level === level);
    assert.equal(
      chipped,
      total > 0 && e.attempted === total && e.passed === e.attempted,
      `${level}: chip=${chipped} vs evidence=${JSON.stringify(e)}`,
    );
  }
});

test("chips follow the catalog's canonical level order, gaps stay gaps", () => {
  const questions = [
    question("g1", "go", "Foundation"),
    question("g2", "go", "Intermediate"),
    question("g3", "go", "Expert"),
  ];
  const progress = {
    "g1": entry(1, 100, 100),
    "g3": entry(1, 100, 100),
    // Intermediate untouched: no chip, even though Expert is cleared.
  };
  const [chips] = clearedLevels(questions, progress, topics);
  assert.deepEqual(
    chips.map((c) => c.label),
    ["L1 cleared", "L4 cleared"],
  );
});

// --- 6. The OverviewPage integration, rendered through the real providers ---

function overviewTree() {
  return createElement(
    WorkspaceProvider,
    null,
    createElement(OverlayProvider, null, createElement(Overview)),
  );
}

function masteredStat(container) {
  return [...container.querySelectorAll(".stat")].find((s) =>
    s.textContent.includes("Questions mastered"),
  );
}

async function renderOverview(overrides = {}) {
  serveBootstrap(fakeBootstrap(overrides));
  return renderInRouter(overviewTree());
}

test("a fresh count rung replaces the mastered sub-line; the value stays", async () => {
  const view = await renderOverview({
    topics,
    questions: [question("g1", "go"), question("r1", "rust")],
    progress: { "g1": entry(2, 60, 40) },
    stats: { mastered: 12, attempts: 12, streak: 3, xp: 40, today: 2, due: 0 },
  });
  try {
    const stat = masteredStat(view.container);
    assert.ok(stat, "the mastered stat renders");
    assert.match(
      stat.querySelector(".stat-value").textContent,
      /^12/,
      "the stat value still shows the platform's own count",
    );
    assert.match(stat.querySelector(".stat-sub").textContent, /Past the 10 mark\./);
    assert.doesNotMatch(
      stat.querySelector(".stat-sub").textContent,
      /% of the library/,
      "the percent sub-line is replaced while the milestone is fresh",
    );
  } finally {
    await view.unmount();
  }
});

test("no milestone means the default sub-lines stay", async () => {
  // 1 mastered is the 1-rung: the first-run sentence replaces the default.
  // No topic is fully cleared here (go is half-done, rust untouched), so
  // the count rung is what surfaces.
  const view = await renderOverview({
    topics,
    questions: [question("g1", "go"), question("g2", "go"), question("r1", "rust")],
    progress: { "g1": entry(2, 90, 40) },
    stats: { mastered: 1, attempts: 2, streak: 1, xp: 5, today: 1, due: 0 },
  });
  try {
    const sub = masteredStat(view.container).querySelector(".stat-sub").textContent;
    assert.match(sub, /First one mastered\./);
  } finally {
    await view.unmount();
  }
  // A stale rung (3 mastered: 2 traveled of the 1→10 gap, past the 1.8
  // freshness window) restores the percent default — no theater for an
  // old rung.
  const view2 = await renderOverview({
    topics,
    questions: [question("g1", "go"), question("g2", "go"), question("r1", "rust")],
    progress: { "g1": entry(2, 90, 40) },
    stats: { mastered: 3, attempts: 12, streak: 3, xp: 40, today: 2, due: 0 },
  });
  try {
    const sub = masteredStat(view2.container).querySelector(".stat-sub").textContent;
    assert.doesNotMatch(sub, /mark/, "a stale rung is not theater");
    assert.match(sub, /% of the library/);
  } finally {
    await view2.unmount();
  }
});

test("a fully cleared level cell gets its chip; a partial cell stays silent", async () => {
  const view = await renderOverview({
    topics,
    questions: [
      question("g1", "go", "Foundation"),
      question("g2", "go", "Foundation"),
      question("g3", "go", "Intermediate"),
      question("r1", "rust", "Foundation"),
    ],
    progress: {
      "g1": entry(1, 90, 90),
      "g2": entry(1, 80, 80),
      "g3": entry(1, 40, 40),
    },
    stats: { mastered: 2, attempts: 3, streak: 1, xp: 20, today: 0, due: 1 },
  });
  try {
    const chips = [...view.container.querySelectorAll("span[title]")].filter(
      (s) => /cleared/.test(s.textContent),
    );
    assert.equal(chips.length, 1, "only the fully cleared cell is chipped");
    assert.equal(chips[0].textContent, "L1 cleared");
    assert.equal(chips[0].title, "Foundation", "the chip names the level");
  } finally {
    await view.unmount();
  }
});

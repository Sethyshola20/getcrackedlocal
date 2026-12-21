import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { nextTabIndex } from "../src/features/practice/tabNavigation.ts";

const codeWorkspace = fs.readFileSync(
  fileURLToPath(
    new URL("../src/features/practice/CodeWorkspace.tsx", import.meta.url),
  ),
  "utf8",
);

// The workspace renders ONE tabpanel whose id swaps between "source-panel"
// and "tests-panel" with the active file. A tab that hardcodes its panel id
// therefore points at an element that is missing half the time. Static
// invariants below keep the wiring derived (same style as architecture.test.mjs).

// The workspace tablist has exactly two tabs; index 0 = source, 1 = tests.
// Arrow navigation wraps (WAI-ARIA tabs pattern, selection follows focus):
// ArrowRight from the last tab lands on the first, ArrowLeft from the first
// lands on the last. Home and End jump to the first and last tab.

test("ArrowRight moves to the next tab", () => {
  assert.equal(nextTabIndex("ArrowRight", 0, 2), 1);
});

test("ArrowRight wraps from the last tab back to the first", () => {
  assert.equal(nextTabIndex("ArrowRight", 1, 2), 0);
});

test("ArrowLeft moves to the previous tab", () => {
  assert.equal(nextTabIndex("ArrowLeft", 1, 2), 0);
});

test("ArrowLeft wraps from the first tab to the last", () => {
  assert.equal(nextTabIndex("ArrowLeft", 0, 2), 1);
});

test("Home jumps to the first tab from anywhere", () => {
  assert.equal(nextTabIndex("Home", 0, 2), 0);
  assert.equal(nextTabIndex("Home", 1, 2), 0);
});

test("End jumps to the last tab from anywhere", () => {
  assert.equal(nextTabIndex("End", 0, 2), 1);
  assert.equal(nextTabIndex("End", 1, 2), 1);
});

test("unhandled keys report no target so the browser default applies", () => {
  assert.equal(nextTabIndex("ArrowUp", 0, 2), null);
  assert.equal(nextTabIndex("Enter", 1, 2), null);
  assert.equal(nextTabIndex("a", 0, 2), null);
});

test("a single-tab tablist stays put instead of wrapping out of range", () => {
  assert.equal(nextTabIndex("ArrowRight", 0, 1), 0);
  assert.equal(nextTabIndex("ArrowLeft", 0, 1), 0);
});

test("empty or out-of-range state yields no target", () => {
  assert.equal(nextTabIndex("ArrowRight", 0, 0), null);
  assert.equal(nextTabIndex("ArrowRight", 2, 2), null);
  assert.equal(nextTabIndex("ArrowRight", -1, 2), null);
});

test("the wrap math generalizes beyond two tabs", () => {
  assert.equal(nextTabIndex("ArrowRight", 2, 3), 0);
  assert.equal(nextTabIndex("ArrowLeft", 0, 3), 2);
  assert.equal(nextTabIndex("End", 1, 3), 2);
});

test("both tabs bind aria-controls to the live panel id, none is hardcoded", () => {
  // Exactly two role=tab buttons, each deriving aria-controls from the
  // active file so the reference always resolves to the rendered panel.
  // This pins the derived-id shape: a static shared id (like the palette's
  // code-panel pattern) is equally valid — update this test alongside it.
  const tabs = codeWorkspace.match(/aria-controls=\{file \+ "-panel"\}/g) ?? [];
  assert.equal(
    tabs.length,
    2,
    "both role=tab buttons must bind aria-controls to the live panel id",
  );
  assert.ok(
    !codeWorkspace.includes('aria-controls="source-panel"'),
    "hardcoded aria-controls resurrects the missing-id finding",
  );
  assert.ok(
    !codeWorkspace.includes('aria-controls="tests-panel"'),
    "hardcoded aria-controls resurrects the missing-id finding",
  );
  // The tabpanel keeps the matching derived id and labels itself from the
  // active tab, so tab -> panel -> tab stays a closed loop.
  assert.match(codeWorkspace, /id=\{file \+ "-panel"\}/);
  assert.match(codeWorkspace, /aria-labelledby=\{file \+ "-tab"\}/);
});

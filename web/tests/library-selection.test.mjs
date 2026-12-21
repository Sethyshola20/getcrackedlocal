import { test } from "node:test";
import assert from "node:assert/strict";
import {
  emptyListSelection,
  listSelectionReducer,
  resolveListKey,
  selectedId,
  selectionAnnouncement,
} from "../src/features/library/selection.ts";

// The selection cursor of the library list, as a pure reducer. Edges that
// matter: activation, clamping (no wrap — same contract as the command
// palette), reset on filter change, position kept on a plain refresh, and
// total safety on a 0-row list.

const withRows = (index, rowCount) => ({ index, rowCount });

test("j/k and arrows move the cursor, Enter/o open, s bookmarks", () => {
  assert.deepEqual(resolveListKey("j", false, false, false), { type: "down" });
  assert.deepEqual(resolveListKey("ArrowDown", false, false, false), {
    type: "down",
  });
  assert.deepEqual(resolveListKey("k", false, false, false), { type: "up" });
  assert.deepEqual(resolveListKey("ArrowUp", false, false, false), {
    type: "up",
  });
  assert.deepEqual(resolveListKey("Enter", false, false, false), {
    type: "open",
  });
  assert.deepEqual(resolveListKey("o", false, false, false), { type: "open" });
  assert.deepEqual(resolveListKey("s", false, false, false), {
    type: "bookmark",
  });
  assert.deepEqual(resolveListKey("/", false, false, false), {
    type: "search",
  });
  assert.deepEqual(resolveListKey("Escape", false, false, false), {
    type: "clear",
  });
});

test("any modifier held means the key is not a list shortcut", () => {
  assert.deepEqual(resolveListKey("j", true, false, false), { type: "none" });
  assert.deepEqual(resolveListKey("k", false, true, false), { type: "none" });
  assert.deepEqual(resolveListKey("s", false, false, true), { type: "none" });
  assert.deepEqual(resolveListKey("o", true, true, false), { type: "none" });
});

test("unknown keys resolve to none", () => {
  for (const key of ["x", "1", "Tab", "Shift", "Home", "a"]) {
    assert.deepEqual(resolveListKey(key, false, false, false), { type: "none" });
  }
});

test("the first move activates the cursor at the pressed edge", () => {
  assert.deepEqual(
    listSelectionReducer(withRows(null, 5), { type: "move", delta: 1 }),
    { index: 0, rowCount: 5 },
  );
  assert.deepEqual(
    listSelectionReducer(withRows(null, 5), { type: "move", delta: -1 }),
    { index: 4, rowCount: 5 },
  );
});

test("the cursor clamps at both ends instead of wrapping", () => {
  assert.deepEqual(
    listSelectionReducer(withRows(4, 5), { type: "move", delta: 1 }),
    { index: 4, rowCount: 5 },
  );
  assert.deepEqual(
    listSelectionReducer(withRows(0, 5), { type: "move", delta: -1 }),
    { index: 0, rowCount: 5 },
  );
});

test("a move walks one row in either direction", () => {
  let state = withRows(null, 12);
  for (let expected = 0; expected < 12; expected++) {
    state = listSelectionReducer(state, { type: "move", delta: 1 });
    assert.equal(state.index, expected);
  }
  for (let expected = 10; expected >= 0; expected--) {
    state = listSelectionReducer(state, { type: "move", delta: -1 });
    assert.equal(state.index, expected);
  }
});

test("a single-row list clamps every move onto row 0", () => {
  let state = withRows(null, 1);
  state = listSelectionReducer(state, { type: "move", delta: -1 });
  assert.equal(state.index, 0);
  state = listSelectionReducer(state, { type: "move", delta: 1 });
  assert.equal(state.index, 0);
  state = listSelectionReducer(state, { type: "move", delta: 1 });
  assert.equal(state.index, 0);
});

test("moves on an empty list are no-ops, never a dangling index", () => {
  assert.deepEqual(
    listSelectionReducer(withRows(null, 0), { type: "move", delta: 1 }),
    { index: null, rowCount: 0 },
  );
  assert.deepEqual(
    listSelectionReducer(withRows(null, 0), { type: "move", delta: -1 }),
    { index: null, rowCount: 0 },
  );
});

test("Escape clears the cursor but keeps the row count", () => {
  assert.deepEqual(
    listSelectionReducer(withRows(3, 7), { type: "clear" }),
    { index: null, rowCount: 7 },
  );
  assert.deepEqual(
    listSelectionReducer(withRows(null, 7), { type: "clear" }),
    { index: null, rowCount: 7 },
  );
});

test("a filter change resets to no selection, not to row 0", () => {
  assert.deepEqual(
    listSelectionReducer(withRows(4, 12), { type: "filtersChanged", rowCount: 3 }),
    { index: null, rowCount: 3 },
  );
  assert.deepEqual(
    listSelectionReducer(withRows(null, 12), { type: "filtersChanged", rowCount: 0 }),
    { index: null, rowCount: 0 },
  );
});

test("a plain refresh keeps the cursor position and clamps it if rows shrank", () => {
  assert.deepEqual(
    listSelectionReducer(withRows(2, 12), { type: "rowsChanged", rowCount: 12 }),
    { index: 2, rowCount: 12 },
  );
  assert.deepEqual(
    listSelectionReducer(withRows(11, 12), { type: "rowsChanged", rowCount: 4 }),
    { index: 3, rowCount: 4 },
  );
  assert.deepEqual(
    listSelectionReducer(withRows(2, 3), { type: "rowsChanged", rowCount: 0 }),
    { index: null, rowCount: 0 },
  );
  assert.deepEqual(
    listSelectionReducer(withRows(null, 3), { type: "rowsChanged", rowCount: 8 }),
    { index: null, rowCount: 8 },
  );
});

test("selectedId reads the id under the cursor and stays null when idle", () => {
  assert.equal(selectedId(withRows(null, 3), ["a", "b", "c"]), null);
  assert.equal(selectedId(withRows(1, 3), ["a", "b", "c"]), "b");
  // Defensive: a cursor left out of range by a bug resolves to no action.
  assert.equal(selectedId(withRows(9, 3), ["a", "b", "c"]), null);
});

test("the live region announces Row X of Y with the title", () => {
  assert.equal(
    selectionAnnouncement(withRows(1, 3), ["Alpha", "Beta", "Gamma"]),
    "Row 2 of 3: Beta",
  );
  assert.equal(selectionAnnouncement(withRows(null, 3), ["Alpha"]), "");
  assert.equal(selectionAnnouncement(withRows(5, 3), ["Alpha", "Beta"]), "");
});

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildShortcutRows,
  isHelpShortcut,
} from "../src/app/layout/shortcuts.ts";

test('"?" with shift opens the help overlay', () => {
  assert.equal(isHelpShortcut("?", true), true);
});

test("other keys never open the help overlay", () => {
  assert.equal(isHelpShortcut("/", true), false);
  assert.equal(isHelpShortcut("j", true), false);
  assert.equal(isHelpShortcut("Enter", true), false);
  assert.equal(isHelpShortcut("Escape", true), false);
  assert.equal(isHelpShortcut("", true), false);
});

test("shift plus letters does not open the help overlay", () => {
  for (const letter of "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz")
    assert.equal(isHelpShortcut(letter, true), false, letter);
});

test('"?" without shift (remapped layouts) does not open the overlay', () => {
  assert.equal(isHelpShortcut("?", false), false);
});

test("buildShortcutRows is non-empty and every row has keys and a description", () => {
  const rows = buildShortcutRows();
  assert.ok(rows.length > 0);
  for (const row of rows) {
    assert.ok(Array.isArray(row.keys), `keys not a list: ${row.description}`);
    assert.ok(row.keys.length > 0, `empty keys: ${row.description}`);
    assert.equal(typeof row.description, "string");
    assert.ok(row.description.length > 0, "empty description");
    for (const key of row.keys) assert.equal(typeof key, "string");
  }
});

test("the command palette row states the real binding", () => {
  const row = buildShortcutRows().find((r) => r.keys.includes("⌘K"));
  assert.ok(row, "no ⌘K row in the help overlay");
  assert.deepEqual(row.keys, ["⌘K", "Ctrl-K"]);
  assert.match(row.description, /palette/i);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { resolveTheme } from "../src/shared/storage/browser.ts";

test("stored dark wins over any system preference", () => {
  assert.equal(resolveTheme("dark", false), "dark");
  assert.equal(resolveTheme("dark", true), "dark");
});

test("stored light wins over any system preference", () => {
  assert.equal(resolveTheme("light", true), "light");
  assert.equal(resolveTheme("light", false), "light");
});

test("stored garbage falls back to the system preference", () => {
  assert.equal(resolveTheme("banana", true), "light");
  assert.equal(resolveTheme("LIGHT", false), "dark");
  assert.equal(resolveTheme('{"theme":"dark"}', false), "dark");
});

test("no stored value with a light system preference resolves light", () => {
  assert.equal(resolveTheme(null, true), "light");
});

test("no stored value and no light preference defaults to dark", () => {
  assert.equal(resolveTheme(null, false), "dark");
});

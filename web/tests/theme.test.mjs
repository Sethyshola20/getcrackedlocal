import { test } from "node:test";
import assert from "node:assert/strict";
import {
  resolveTheme,
  shouldFollowSystem,
  watchSystemTheme,
} from "../src/shared/storage/browser.ts";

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

test("shouldFollowSystem pins only on an exact stored theme", () => {
  assert.equal(shouldFollowSystem(null), true);
  assert.equal(shouldFollowSystem(""), true);
  assert.equal(shouldFollowSystem("banana"), true);
  assert.equal(shouldFollowSystem("LIGHT"), true);
  assert.equal(shouldFollowSystem('{"theme":"dark"}'), true);
  assert.equal(shouldFollowSystem("dark"), false);
  assert.equal(shouldFollowSystem("light"), false);
});

function fakeMediaQueryList() {
  const listeners = new Set();
  return {
    matches: false,
    addEventListener(_type, listener) {
      listeners.add(listener);
    },
    removeEventListener(_type, listener) {
      listeners.delete(listener);
    },
    emit(matches) {
      this.matches = matches;
      for (const listener of listeners) listener({ matches });
    },
  };
}

function installFakeWindow(t, { storage, media }) {
  const prior = globalThis.window;
  globalThis.window = {
    localStorage: storage,
    matchMedia: () => media,
  };
  t.after(() => {
    if (prior === undefined) delete globalThis.window;
    else globalThis.window = prior;
  });
}

function fakeStoragePort() {
  const values = new Map();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
    values,
  };
}

test("no stored preference follows OS theme changes live", (t) => {
  const port = fakeStoragePort();
  const media = fakeMediaQueryList();
  installFakeWindow(t, { storage: port, media });
  const seen = [];
  const unsubscribe = watchSystemTheme((theme) => seen.push(theme));
  media.emit(true);
  media.emit(false);
  assert.deepEqual(seen, ["light", "dark"]);
  unsubscribe();
});

test("an explicit stored preference pins the theme against OS changes", (t) => {
  const port = fakeStoragePort();
  const media = fakeMediaQueryList();
  installFakeWindow(t, { storage: port, media });
  const seen = [];
  const unsubscribe = watchSystemTheme((theme) => seen.push(theme));
  port.values.set("understack_theme", "dark");
  media.emit(true);
  port.values.set("understack_theme", "light");
  media.emit(false);
  port.values.set("understack_theme", "garbage");
  media.emit(true);
  assert.deepEqual(seen, ["light"]);
  unsubscribe();
});

test("unsubscribing stops following OS theme changes", (t) => {
  const port = fakeStoragePort();
  const media = fakeMediaQueryList();
  installFakeWindow(t, { storage: port, media });
  const seen = [];
  const unsubscribe = watchSystemTheme((theme) => seen.push(theme));
  unsubscribe();
  media.emit(true);
  assert.deepEqual(seen, []);
});

test("watchSystemTheme degrades to a no-op without matchMedia", (t) => {
  const prior = globalThis.window;
  globalThis.window = { localStorage: fakeStoragePort() };
  t.after(() => {
    if (prior === undefined) delete globalThis.window;
    else globalThis.window = prior;
  });
  const seen = [];
  const unsubscribe = watchSystemTheme((theme) => seen.push(theme));
  assert.equal(typeof unsubscribe, "function");
  assert.doesNotThrow(() => unsubscribe());
  assert.deepEqual(seen, []);
});

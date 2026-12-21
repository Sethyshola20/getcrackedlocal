import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildEditorPalette,
  buildEditorTheme,
  buildSyntaxHighlight,
  readDocumentTheme,
} from "../src/features/practice/editorTheme.ts";
import {
  applyTheme,
  emitThemeChange,
  THEME_EVENT,
} from "../src/shared/storage/browser.ts";

test("dark palette keeps the original hardcoded editor colors", () => {
  const dark = buildEditorPalette("dark");
  assert.equal(dark.background, "#191919");
  assert.equal(dark.ink, "#dedede");
  assert.equal(dark.gutterInk, "#777");
  assert.equal(dark.gutterBorder, "#303030");
  assert.equal(dark.activeLine, "#ffffff06");
  assert.equal(dark.selection, "#55555588");
  assert.equal(dark.keyword, "#c8a8e9");
  assert.equal(dark.comment, "#999f9a");
});

test("light palette switches to ink-on-paper values", () => {
  const light = buildEditorPalette("light");
  assert.equal(light.background, "#ffffff");
  assert.equal(light.ink, "#1c1c1c");
  assert.equal(light.gutterBackground, "#fafaf8");
  assert.equal(light.gutterInk, "#8b8881");
  assert.equal(light.activeLine, "#1c1c1c08");
  assert.equal(light.selection, "#55555533");
  assert.equal(light.keyword, "#7d3fa8");
  assert.equal(light.comment, "#7d837d");
});

test("every palette field differs between dark and light (no hybrid)", () => {
  const dark = buildEditorPalette("dark");
  const light = buildEditorPalette("light");
  assert.deepEqual(
    Object.keys(dark).sort(),
    Object.keys(light).sort(),
    "palettes must expose the same fields",
  );
  for (const key of Object.keys(dark))
    assert.notEqual(
      dark[key],
      light[key],
      `field ${key} is identical in both themes`,
    );
});

test("buildEditorTheme returns distinct CodeMirror extensions per theme", () => {
  const dark = buildEditorTheme("dark");
  const light = buildEditorTheme("light");
  assert.ok(Array.isArray(dark) && dark.length > 0);
  assert.ok(Array.isArray(light) && light.length > 0);
  // The dark flag is carried as an extra facet: 3 providers vs 2.
  assert.equal(dark.length, 3);
  assert.equal(light.length, 2);
  assert.notDeepEqual(dark, light);
});

test("dark and light theme extensions render their own palette CSS", () => {
  const darkCss = buildEditorTheme("dark")[1].value.getRules();
  const lightCss = buildEditorTheme("light")[1].value.getRules();
  assert.ok(darkCss.includes("background-color: #191919"));
  assert.ok(darkCss.includes("color: #dedede"));
  assert.ok(darkCss.includes("#55555588 !important"));
  // "#ffffff06" (active line) contains "#ffffff", so pin the exact declaration.
  assert.ok(
    !darkCss.includes("background-color: #ffffff;"),
    "dark CSS must not carry the light background",
  );
  assert.ok(
    !lightCss.includes("#191919"),
    "light CSS must not carry dark colors",
  );
});

test("light theme CSS uses the light palette and drops the dark one", () => {
  const css = buildEditorTheme("light")[1].value.getRules();
  assert.ok(css.includes("background-color: #ffffff"));
  assert.ok(css.includes("#55555533 !important"));
  assert.ok(!css.includes("#191919"), "light CSS must not carry dark colors");
});

test("syntax highlighting swaps token colors with the theme", () => {
  const light = buildSyntaxHighlight("light");
  const dark = buildSyntaxHighlight("dark");
  assert.ok(Array.isArray(light) && light.length > 0);
  assert.notDeepEqual(light, dark);
});

test("readDocumentTheme reads the applied attribute and defaults to dark", () => {
  assert.equal(readDocumentTheme({ dataset: { theme: "light" } }), "light");
  assert.equal(readDocumentTheme({ dataset: { theme: "dark" } }), "dark");
  assert.equal(readDocumentTheme({ dataset: {} }), "dark");
  assert.equal(readDocumentTheme({ dataset: { theme: "banana" } }), "dark");
});

test("emitThemeChange dispatches the understack-theme event on its target", () => {
  const events = [];
  const target = {
    dispatchEvent: (event) => {
      events.push(event);
      return true;
    },
  };
  emitThemeChange("light", target);
  emitThemeChange("dark", target);
  assert.equal(events.length, 2);
  assert.equal(events[0].type, THEME_EVENT);
  assert.equal(events[0].type, "understack-theme");
  assert.equal(events[0].detail, "light");
  assert.equal(events[1].detail, "dark");
});

test("applyTheme applies the document attribute and dispatches the event", (t) => {
  const events = [];
  const priorWindow = globalThis.window;
  const priorDocument = globalThis.document;
  const metaElement = {
    attrs: {},
    setAttribute(name, value) {
      this.attrs[name] = value;
    },
  };
  globalThis.window = {
    dispatchEvent: (event) => {
      events.push(event);
      return true;
    },
  };
  globalThis.document = {
    documentElement: { dataset: {} },
    querySelector: () => metaElement,
  };
  t.after(() => {
    globalThis.window = priorWindow;
    if (priorDocument === undefined) delete globalThis.document;
    else globalThis.document = priorDocument;
  });

  applyTheme("light");
  assert.equal(globalThis.document.documentElement.dataset.theme, "light");
  assert.equal(metaElement.attrs.content, "#f5f4f1");
  assert.equal(events.length, 1);
  assert.equal(events[0].type, "understack-theme");
  assert.equal(events[0].detail, "light");

  applyTheme("dark");
  assert.equal(globalThis.document.documentElement.dataset.theme, "dark");
  assert.equal(events.length, 2);
  assert.equal(events[1].detail, "dark");
});

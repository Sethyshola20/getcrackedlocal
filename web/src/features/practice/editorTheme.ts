import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { EditorView } from "@codemirror/view";
import { tags } from "@lezer/highlight";
import { useEffect, useState } from "react";
import { THEME_EVENT, type Theme } from "../../shared/storage/browser.ts";

/**
 * One record per theme holding every color the editor may render. The dark
 * values are the original hardcoded palette; the light values are the light
 * counterpart designed against the app's [data-theme="light"] tokens.
 * Every key differs between the two palettes — no half-dark-half-light hybrid.
 */
export interface EditorPalette {
  background: string;
  ink: string;
  caret: string;
  gutterBackground: string;
  gutterInk: string;
  gutterBorder: string;
  activeLine: string;
  selection: string;
  cursor: string;
  focusOutline: string;
  keyword: string;
  string: string;
  number: string;
  comment: string;
  typeName: string;
  func: string;
  meta: string;
}

export const EDITOR_PALETTES: Record<Theme, EditorPalette> = {
  dark: {
    background: "#191919",
    ink: "#dedede",
    caret: "#e8e8e8",
    gutterBackground: "#191919",
    gutterInk: "#777",
    gutterBorder: "#303030",
    activeLine: "#ffffff06",
    selection: "#55555588",
    cursor: "#eee",
    focusOutline: "#999",
    keyword: "#c8a8e9",
    string: "#b7ce9d",
    number: "#e7b88a",
    comment: "#999f9a",
    typeName: "#e3cf9b",
    func: "#a5c8eb",
    meta: "#b1bbc8",
  },
  light: {
    background: "#ffffff",
    ink: "#1c1c1c",
    caret: "#1c1c1c",
    gutterBackground: "#fafaf8",
    gutterInk: "#8b8881",
    gutterBorder: "#d8d5cf",
    activeLine: "#1c1c1c08",
    selection: "#55555533",
    cursor: "#1c1c1c",
    focusOutline: "#8b8881",
    keyword: "#7d3fa8",
    string: "#4e7a2e",
    number: "#a86524",
    comment: "#7d837d",
    typeName: "#8a6d1f",
    func: "#2f6ba8",
    meta: "#5c6673",
  },
};

/** Pure palette lookup so tests can assert concrete color values per theme. */
export function buildEditorPalette(theme: Theme): EditorPalette {
  return EDITOR_PALETTES[theme];
}

/** CodeMirror chrome theme: gutters, selection, active line, cursor, focus ring. */
export function buildEditorTheme(theme: Theme) {
  const palette = EDITOR_PALETTES[theme];
  return EditorView.theme(
    {
      "&": {
        backgroundColor: palette.background,
        color: palette.ink,
        fontSize: "13px",
      },
      ".cm-content": {
        fontFamily: "var(--mono)",
        padding: "16px 0",
        minHeight: "340px",
        caretColor: palette.caret,
      },
      ".cm-scroller": {
        overflow: "auto",
        maxHeight: "560px",
        lineHeight: "1.7",
      },
      ".cm-gutters": {
        backgroundColor: palette.gutterBackground,
        color: palette.gutterInk,
        borderRight: `1px solid ${palette.gutterBorder}`,
      },
      ".cm-activeLine, .cm-activeLineGutter": {
        backgroundColor: palette.activeLine,
      },
      "&.cm-focused .cm-selectionBackground, .cm-selectionBackground": {
        backgroundColor: `${palette.selection} !important`,
      },
      ".cm-cursor": { borderLeftColor: palette.cursor },
      "&.cm-focused": {
        outline: `2px solid ${palette.focusOutline}`,
        outlineOffset: "-2px",
      },
    },
    { dark: theme === "dark" },
  );
}

/** Syntax token colors for the given theme, same tag mapping for both. */
export function buildSyntaxHighlight(theme: Theme) {
  const palette = EDITOR_PALETTES[theme];
  return syntaxHighlighting(
    HighlightStyle.define([
      { tag: tags.keyword, color: palette.keyword },
      { tag: [tags.string, tags.character], color: palette.string },
      { tag: [tags.number, tags.bool, tags.null], color: palette.number },
      { tag: tags.comment, color: palette.comment, fontStyle: "italic" },
      { tag: [tags.typeName, tags.className], color: palette.typeName },
      { tag: tags.function(tags.variableName), color: palette.func },
      { tag: tags.meta, color: palette.meta },
    ]),
  );
}

/** Read the applied theme straight from the document root. */
export function readDocumentTheme(
  root: { dataset: { theme?: string } } = document.documentElement,
): Theme {
  return root.dataset.theme === "light" ? "light" : "dark";
}

/**
 * Track the document theme: initial value from the attribute at mount, then
 * re-read whenever applyTheme dispatches the "understack-theme" event.
 */
export function useDocumentTheme(): Theme {
  const [theme, setTheme] = useState<Theme>(readDocumentTheme);
  useEffect(() => {
    const sync = () => setTheme(readDocumentTheme());
    window.addEventListener(THEME_EVENT, sync);
    return () => window.removeEventListener(THEME_EVENT, sync);
  }, []);
  return theme;
}

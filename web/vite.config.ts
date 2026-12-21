import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

/**
 * Stable vendor libraries are pinned to their own named chunks so they cache
 * independently of app code. Matchers compare the *package* name extracted
 * from the module id, segment-exact, so e.g. "react" never matches
 * "react-markdown".
 *
 * Deliberately NOT split out:
 * - lucide-react: ESM, tree-shakes well (entry chunk is ~40 kB of app code
 *   plus only the imported icons), so a dedicated chunk would add a request
 *   without removing meaningful bytes.
 * - @codemirror/lang-* and their @lezer/{cpp,go,rust} grammars: they have a
 *   single consumer (the already-lazy CodeWorkspace chunk), so leaving them
 *   in that chunk costs no extra request and keeps the editor vendor chunk
 *   below the 500 kB warning threshold.
 */
const REACT_VENDOR = new Set([
  "react",
  "react-dom",
  "scheduler",
  "react-router",
  "react-router-dom",
]);

// react-markdown plus the heavy unified/micromark/mdast/hast pipeline it
// pulls in (small helpers like dequal or style-to-object keep Rollup's
// default placement; revisit only if the entry chunk grows).
const MARKDOWN_PREFIXES = [
  "react-markdown",
  "micromark",
  "mdast-",
  "remark-",
  "rehype-",
  "unified",
  "hast-",
  "vfile",
  "unist-",
  "bail",
  "trough",
  "zwitch",
  "devlop",
  "ccount",
  "longest-streak",
  "stringify-entities",
  "trim-lines",
  "is-plain-obj",
  "decode-named-character-reference",
  "parse-entities",
  "property-information",
  "space-separated-tokens",
  "comma-separated-tokens",
  "character-entities",
  "character-reference-invalid",
  "html-url-attributes",
  "estree-util-is-identifier-name",
];

// CodeMirror core: everything @codemirror/@lezer except the language packs.
function isEditorCore(name: string): boolean {
  return (
    (name.startsWith("@codemirror/") && !name.startsWith("@codemirror/lang-")) ||
    (name.startsWith("@lezer/") && !/^@lezer\/(cpp|go|rust)$/.test(name))
  );
}

/** Package name of the module id, e.g. "…/node_modules/@lezer/lr/dist/x.js" → "@lezer/lr". */
function vendorPackage(id: string): string | undefined {
  const scoped = id.match(/[\\/]node_modules[\\/](@[^\\/]+)[\\/]([^\\/]+)/);
  if (scoped) return `${scoped[1]}/${scoped[2]}`;
  const plain = id.match(/[\\/]node_modules[\\/]([^@\\/][^\\/]+)[\\/]/);
  return plain?.[1];
}

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: true,
    proxy: { "/api": { target: "http://127.0.0.1:8080" } },
  },
  build: {
    outDir: "dist",
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks(id: string): string | undefined {
          if (!id.includes("node_modules")) return undefined;
          const name = vendorPackage(id);
          if (!name) return undefined;
          if (REACT_VENDOR.has(name)) return "react-vendor";
          if (MARKDOWN_PREFIXES.some((p) => name === p || name.startsWith(p))) {
            return "markdown";
          }
          if (isEditorCore(name)) return "editor";
          return undefined; // everything else keeps Rollup's default placement
        },
      },
    },
  },
});

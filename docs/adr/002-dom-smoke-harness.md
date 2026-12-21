# ADR 002: DOM smoke tests ride happy-dom, not server rendering

Date: 2026-12-21 · Status: accepted

## Context

Nine waves of reviews kept flagging the same blind spot: UI *composition* (what
renders when, in what order, with which attributes) has no test surface. The
repo's test philosophy — pure functions in `web/tests/*.mjs` via
`node --experimental-strip-types --test` — proves logic, never wiring.
The gate command may not gain extra flags, so any harness must load `.tsx`
programmatically.

## Decision

A minimal smoke harness, not a framework:

- **happy-dom + createRoot** (devDependency), not `react-dom/server`.
  Server rendering is disqualified by three render-time facts in the real
  components: `editorTheme.ts` reads `document.documentElement` during
  render, the workspace provider bootstraps in `useEffect` (never runs
  server-side), and the search modal's query is internal `useState` — the
  entire notes feature requires typing into a real input.
- **esbuild registered via `module.registerHooks`** transforms `.tsx`
  (strip-types covers `.ts` only), with a resolve hook retrying
  vite-style extensionless imports. esbuild is an explicit devDependency
  (0.25.x), not a phantom hoist from vite.
- **One transport seam, zero component mocks**: real providers
  (workspace, overlays, router) mount with a stubbed `fetch` returning a
  valid `Bootstrap` for `/api/bootstrap`. Real CodeMirror constructs inside
  happy-dom.
- Assertions stay **structural** (roles, aria wiring, order, coexistence);
  happy-dom has no layout, so anything paint-sensitive is out of scope.

## Consequences

- The wave-8 tab a11y invariants and wave-9 search composition are now
  regression-guarded on rendered output, not source regexes.
- Keep the source-regex tests until they duplicate a smoke assertion, then
  retire them consciously.
- Real-browser behavior (pixels, focus traversal across the whole page,
  CodeMirror editing semantics) still needs a browser — Playwright is the
  honest follow-up if that class of bug ever surfaces.
- The harness requires node ≥ 22 (`module.registerHooks`).

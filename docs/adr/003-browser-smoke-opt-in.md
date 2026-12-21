# ADR 003: The rendered smoke check is opt-in, structural, and never a default gate

Date: 2026-12-21 · Status: accepted

## Context

Wave 10's finish check proved that a real browser catches what nothing else in
this repo can: driven through Chromium against the built server, it exposed
four defects that 173 happy-dom tests, the Go suite, and every source-regex
check had already blessed —

1. the overview rendered the mastered count as `00` (`padStart(2, "0")`),
2. the settings file input painted a visible **Choose File** control: a
   stylesheet rule had beaten the `hidden` attribute,
3. a history band hardcoded `#2121214d`, ignoring the theme tokens,
4. pending attempts (rubric reflection outstanding) rendered as **-1%** chips.

That rig lived in `/tmp` and died with it. The question was not _whether_ to
keep a rendered check — ADR 002 already names a real browser as the honest
follow-up for paint-sensitive invariants — but under what contract it lives in
the repo.

The cost side is real: a Chromium binary is a ~100 MB download, driver
tooling drifts, and a browser run is seconds-slow where the suite is
milliseconds-fast. The repo's test philosophy is that the default battery
(`npm test`, CI) must stay cheap, hermetic, and flag-free.

## Decision

Keep the rig as `web/scripts/ui-smoke.mjs`, under three rules:

- **Opt-in, twice over.** It is not in `npm test` and not in CI, and its two
  needs are not repo dependencies: `playwright-core` is an optional peer the
  script checks for at run time (absent → printed setup instructions, never a
  stack trace) and the Chromium binary comes from `PLAYWRIGHT_BROWSERS_PATH`
  or `CHROME_PATH`, wherever the developer keeps it (`web/.browsers` is the
  suggested, gitignored location). Nothing is downloaded unless the developer
  asks. `npm run ui:smoke` is the entry point.
- **A gate for rendered correctness, not a screenshot differ.** All
  assertions are structural: DOM roles, aria wiring, computed styles, and
  text. No pixel diffs, no baselines, no golden images — a screenshot tool
  rots into chore noise; a gate that states _laws_ stays maintainable.
- **Self-contained per run.** The script builds the Go server, boots it on an
  ephemeral port with a throwaway SQLite database, registers a scratch
  account, seeds graded and pending attempts read from `/api/bootstrap`,
  tours every primary route in dark and light, and asserts: zero console
  errors, zero page errors, and the honest-render invariants (unpadded stat
  counts, `pending` chips and never `-N%`, the `[hidden]` file input computed
  to `display:none`, aria-labelled library rows and controls, a
  token-driven band whose computed background differs between themes).
  Every failure names theme, page, and assertion.

## What a real browser proves that happy-dom cannot

- **CSS resolution.** happy-dom applies no stylesheets, so it cannot see that
  a rule overrode `[hidden]` — the `display:none` of the file input is only
  observable through a real cascade. The same is true of the token-vs-literal
  band check (computed `backgroundColor` per theme).
- **Rendered text as painted.** `padStart` and `-1%` are defects of the
  _rendered_ string; a happy-dom test guards them only if someone writes one
  against the component, per case. The rendered gate asserts the laws once,
  against the built bundle, on every route and theme.
- **The real module graph.** Console errors and uncaught exceptions from the
  built bundle (lazy chunks, CodeMirror, effects) have no equivalent in the
  harness's programmatic mounting.
- **The server contract end-to-end.** Register → session cookie → bootstrap →
  attempts through the actual HTTP stack, not a stubbed `fetch`.

The two harnesses are complementary by design: ADR 002's happy-dom suite stays
the fast default and proves composition; this script proves the built product
renders honestly. Neither subsumes the other.

## Consequences

- The rendered invariants from wave 10 are regression-guarded in-repo instead
  of living in one person's `/tmp`.
- CI stays fast and hermetic; a developer who never installs a browser never
  pays for it. The check must not creep into default gates without a new ADR.
- The gate's upkeep is its assertion list: when a route's structure changes
  intentionally, the fix is updating that route's invariants — consciously,
  in one file.
- The script depends on Go and Node being installed (as the repo already
  requires) and on a writable `GOCACHE`/`GOMODCACHE` per the normal build
  environment; caches are inherited, not overridden.

The same run also carries a narrow pass: after the wide tour, the viewport
drops to 390×844 and a reduced matrix — overview, library, review, history,
both themes (8 renders, 20 total) — re-uses the same page objects with
subset-appropriate assertions, since `responsive.css` legitimately hides and
reflows parts of each route at phone width. The narrow pass adds one
invariant the wide viewport can never see:
`document.scrollingElement.scrollWidth <= window.innerWidth + 1` on every
narrow page — the signature check for real mobile breakage (a stray fixed
width, an unshrinkable flex item, an element escaping its card). If it fails,
the fix belongs in the CSS, not in a weakened assertion; the failure output
names the widest offenders to make that fix direct.

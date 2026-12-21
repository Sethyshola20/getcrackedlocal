# Changelog

All notable changes to Understack are documented in this file. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/); there are no releases yet, so everything to date lives under [Unreleased]. Bullets are marked **Added** / **Changed** / **Fixed**; a final **Engineering** bullet appears only where a gate or harness changes what contributors can rely on. Entries cover the platform work, one per wave, newest first — the whole campaign below landed on 2026-12-21, so dates group rather than order. Question-bank and course repairs predate this log and are described in the [README](../README.md).

## [Unreleased]

### Wave 15 — The learn-first loop, and decks that fit (2026-12-21)

- **Added** Every question now says where it is taught: a "Taught in" line on the question page links straight to its lesson (360/360 questions have one; 12 live in two lessons and link the first). A failed assessment adds a quiet "Revisit the lesson" action next to the follow-up (`web/src/features/practice/lessonFor.ts`).
- **Added** Anki decks can be scoped to one topic: `GET /api/export/anki.csv?topic=…` (unknown topic → 400; no param → the same full deck as before, byte for byte), with a "Deck scope" select on the settings page (`internal/adapters/httpapi/anki.go`).

### Wave 14 — Search reaches the curriculum (2026-12-21)

- **Added** Lessons are now a search tier: the modal searches lesson titles and summaries (bodies are deliberately not in the bootstrap payload) and deep-links straight into the lesson. The count label says "N QUESTION MATCHES" because it still counts only questions (`web/src/features/search/model.ts`).
- **Added** Every course is one ⌘K action away — per-course jumps join the topics in the command palette, with the URL shapes for courses and lessons now shared in one module (`web/src/features/courses/links.ts`).

### Wave 13 — The returning learner's loop, closed (2026-12-21)

- **Added** The overview greets a returning learner with a "Continue where you left off" bar: the question you last practiced, linked plain or back into your live session — and never a dead link if the question has left the bank (`web/src/features/overview/continue.ts`).
- **Added** Mastery milestones that only speak when the data backs them: a rung surfaces while it is fresh (less than 20% of the gap to the next rung traveled) and a fully cleared topic is marked in the knowledge map. A fresh learner with scattered practice sees no celebration at all rather than a thin-data one (`web/src/features/overview/milestones.ts`).
- **Fixed** Restoring an exported file no longer inverts your history: imports re-insert attempts in chronological order, so the fresh ids keep matching attempt time and "continue where you left off" really continues where you left off (`internal/learning/application/import.go`).
- **Engineering** This changelog — one curated entry per platform wave, with the architecture decisions linked where they matter.

### Wave 12 — Your practice rhythm, proven at phone width (2026-12-21)

- **Added** The history page gains a "Your practice rhythm" card: the hour you get the most out of, your strongest format, and your median answer time. An hour bucket needs at least 5 graded attempts before the card will speak about it — scattered practice renders no card at all rather than a thin-data guess (`web/src/features/history/rhythm.ts`).
- **Engineering** The opt-in rendered smoke gate now covers a phone viewport: 8 narrow renders at 390×844 (20 total) with a hard no-horizontal-overflow invariant. Still opt-in — `npm run ui:smoke`, not part of `npm test` or CI.

### Wave 11 — Keyboard-first browsing, and an accessibility audit taken to zero (2026-12-21)

- **Added** Keyboard-first library browsing: `j`/`k` move a cursor, `Enter` or `o` opens, `s` bookmarks, `/` jumps to search. The cursor is a highlight, never stolen focus; changing filters drops it instead of leaving a highlight on a row you can no longer see, and `Enter` on a focused row opens that row — never the cursor (`web/src/features/library/useLibraryKeyboard.ts`).
- **Fixed** The first automated accessibility audit (axe) reported 363 violations; they are all fixed, at the root: catalog text no longer painted in accent colors (1.31:1 contrast in light theme), the dim text tone is readable, the heatmap has its own intensity ladder, and icon-only controls have honest accessible names.
- **Engineering** The rendered smoke check becomes a repo asset: `npm run ui:smoke` boots the real server and drives Chromium through the primary routes in both themes with structural assertions, mutation-proven. Opt-in by design, because it needs a browser ([ADR 003](adr/003-browser-smoke-opt-in.md)).

### Wave 10 — Search reads your notes; the UI stops lying about unscored work (2026-12-21)

- **Added** Library search covers note bodies, and a hit found only through your note says so ("Matched via your note") — the "Search the full library" escape hatch now keeps its promise (`web/src/features/search/model.ts`).
- **Fixed** Unscored practice no longer renders as "-1%": pending attempts show a `pending` chip and are excluded from averages, best scores, and the passed/struggled bands, while still counting toward volume and topics.
- **Fixed** A settings file input that a CSS rule had resurrected stays hidden, an off-token callout band no longer breaks the light theme, and a padded "00" stat reads "0".
- **Engineering** The repo gains a DOM smoke harness (happy-dom: real providers, real events, one transport stub) and the decision record for why server-side rendering was rejected ([ADR 002](adr/002-dom-smoke-harness.md)).

### Wave 9 — Notes as search results, and a content gate that bites (2026-12-21)

- **Added** Search results include your own notes: questions first, then up to 5 note hits with an excerpt windowed around the match; an empty query lists questions only (`web/src/features/search/model.ts`).
- **Changed** The search modal's escape hatch was relabeled "Search the questions" — the honest name while the destination page searched only questions.
- **Engineering** `TestContentIntegrity` turns content auditing into a permanent gate: hint leakage, duplicate options, numeric sanity, and structure, checked across all 360 questions with every check mutation-proven and zero tolerated false positives (`internal/adapters/catalog/contentlint_test.go`).

### Wave 8 — A faster history, plans pinned by tests, and PWA settled (2026-12-21)

- **Changed** History pagination stops paying for a temporary sort: a new `attempts_cursor` index (`user_id, id`) serves the keyset walk (`internal/adapters/sqlite/schema.sql`).
- **Fixed** Screen-reader tab references always resolve, and the getting-started card is a named region again.
- **Added** A decision, not a feature: no PWA or offline mode until the app has a deployment surface — reasons and a revisit trigger recorded, question closed ([ADR 001](adr/001-no-pwa-until-deployed.md)).
- **Engineering** A query-plan gate runs `EXPLAIN QUERY PLAN` against the exact SQL the repositories issue and fails the suite if an access path degrades to a full scan (`internal/adapters/sqlite/queryplan_test.go`).

### Wave 7 — Find your level; an import receipt you can audit (2026-12-21)

- **Added** "Find your level" on the library: the lowest difficulty you have not cleared yet, the evidence behind the pick, and a one-click session at that level (`web/src/features/library/placement.ts`).
- **Changed** The import receipt splits skipped rows into duplicates, invalid, and unknown — the old aggregate remains, documented as their sum — so a restore states exactly what it declined and why (`internal/adapters/httpapi/import.go`).
- **Changed** The README is rewritten along the learner journey, with check commands copied from CI so the docs cannot drift from the checks.
- **Engineering** CI pins every GitHub Action to a full commit SHA, and a rollback test proves a failed import commits nothing: a trigger fires mid-transaction and direct counts must come back zero, with a positive control (`internal/adapters/httpapi/import_test.go`).

### Wave 6 — Restore your data; the API gets a spec with an enforcer (2026-12-21)

- **Added** `POST /api/import` restores an exported workspace additively: it adds what is missing and deletes nothing — best scores take the max, bookmarks union, notes land only when strictly newer — and the receipt itemizes what was restored and what was skipped. Settings gains the matching restore flow.
- **Added** `docs/openapi.json` documents the HTTP API (OpenAPI 3.1), and a two-way drift gate parses the real route table out of `server.go`, failing the suite the moment spec and server disagree in either direction (`internal/adapters/httpapi/openapi_test.go`).
- **Fixed** The code workspace follows the ARIA tabs pattern (roving tabindex, wrapping arrow keys), unattempted answers are announced as "Not attempted", and the review queue's forecast bars render at their real height.
- **Changed** The review queue explains a non-standard pace in place — and stays silent at standard pace; already-scheduled due dates are never rewritten (`web/src/features/library/model.ts`).

### Wave 5 — Anki decks, a real command palette, discoverable shortcuts (2026-12-21)

- **Added** An Anki-compatible CSV deck of the whole question bank: `GET /api/export/anki.csv`, one row per question, RFC 4180 quoting, catalog content only — no learner data. It sits next to the JSON export in settings (`internal/adapters/httpapi/anki.go`).
- **Changed** ⌘K opens a command palette — actions, navigation, topic jumps, theme toggle for guests — with plain search demoted to a palette action, still one keystroke away (`web/src/features/palette/`).
- **Added** `?` opens a shortcuts reference built from the real bindings, with page-local shortcuts labeled as page-local (`web/src/app/layout/shortcuts.ts`).
- **Added** A first-run "Getting started" checklist on the overview, each step derived from real workspace state and gone once done; its review step is named "Answer two questions" because that is what the data can prove (`web/src/features/overview/onboarding.ts`).

### Wave 4 — CI, deep history, dialogs that behave (2026-12-21)

- **Added** GitHub Actions CI runs the exact local battery: gofmt, golangci-lint, go test, web tests, and build (`.github/workflows/ci.yml`).
- **Changed** The history page pages older attempts in from the server: `GET /api/attempts` gains keyset pagination (cursor + limit, 1–200), pages merge locally, and the bootstrap declares `attemptsHasMore` instead of the client inferring it.
- **Fixed** Scores are announced to screen readers as they land, bare fields show focus indicators, the modal focus trap is hardened, and when dialogs stack only the topmost answers Escape.
- **Changed** Vendor chunks are split below Vite's size warning; the entry bundle drops to roughly 40 kB.

### Wave 3 — Your data in every export; the theme in every corner (2026-12-21)

- **Changed** The JSON export includes private notes, with a privacy test proving another account's export contains none of yours.
- **Added** `k`/`p` navigate backward through question queues — backward is not progress, so it works while feedback is on screen (`web/src/features/practice/keyboard.ts`).
- **Fixed** The code editor and the stack illustration follow the theme live instead of staying dark in light mode.
- **Changed** The theme toggle is reachable signed-out, and the app follows the OS preference live until you pin a theme (`web/src/shared/storage/browser.ts`).
- **Engineering** golangci-lint is pinned in-repo (`.golangci.yml`, zero excludes) and joins the standard battery at 0 findings.

### Wave 2 — Session history, the knowledge map, and a review pace you choose (2026-12-21)

- **Added** `/history`: attempts grouped by day, with topic and score-band filters (`web/src/features/history/`).
- **Added** A knowledge map on the overview: a mastery bar per topic and one deterministic focus suggestion (`web/src/features/overview/knowledge.ts`).
- **Added** Keyboard practice: `1-9` selects an option, `Enter` submits, `j` moves on — and the shortcuts stay out of text fields and editors (`web/src/features/practice/keyboard.ts`).
- **Changed** A review pace preference — gentle, standard, aggressive — scales scheduled intervals to 50/100/150%, applies from the next question, and never rewrites dates already scheduled (`web/src/features/settings/pace.ts`).

### Wave 1 — Private notes, timed exams, a review forecast, and a light theme (2026-12-21)

- **Added** Private notes per question, saved to your account (`PUT/DELETE /api/questions/{id}/note`) with an editor panel on the question page.
- **Added** A mistake-drill session source (best score under 60) and timed exam mode: 5/10/20 questions in 10/20/40 minutes, counting down in the tab title, settling the score when time expires (`web/src/features/sessions/model.ts`).
- **Added** The review queue shows due-now, overdue, and due-today counts plus a 7-day forecast (`web/src/features/library/model.ts`).
- **Added** A light theme with a settings toggle; the app follows the OS color scheme until you choose (`web/src/app/styles/foundation.css`).

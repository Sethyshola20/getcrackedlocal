# Understack

A local-first learning platform for engineers who want to understand what happens beneath the abstraction. A Go + SQLite backend serves a React + TypeScript frontend with an embedded question bank, structured curricula, spaced-repetition review, practice questions with rubric feedback, timed exams, notes, and progress tracking — everything on your machine. No API keys, no external database, no AI service. Inspired by the depth and topic-driven practice of [getcracked.io](https://getcracked.io/questions), with an original question bank and an independent interface. ![Understack overview](docs/screenshots/overview-dark.png)

Notable changes are documented in [docs/CHANGELOG.md](docs/CHANGELOG.md) — all [Unreleased] so far, one entry per platform wave, newest first.

[![CI](https://github.com/Sethyshola20/getcrackedlocal/actions/workflows/ci.yml/badge.svg)](https://github.com/Sethyshola20/getcrackedlocal/actions/workflows/ci.yml)

## What this is

One binary serves the API and the built frontend from a single origin; state is one SQLite file under `data/`, created on first run. Accounts are local (email/password, bcrypt, server-side sessions). Guests can answer questions without an account; signing in starts saving attempts from that point — earlier guest work is not silently imported. You own the data: the full workspace exports as JSON, restores into any account as an additive merge (adds what is missing, never deletes), and the whole question bank exports as an Anki-compatible CSV deck.

## Features

| | |
|---|---|
| ![Question library](docs/screenshots/library-light.png) | ![Course reader](docs/screenshots/course-dark.png) |

### Practice

- **360 original questions, 12 topics × 30** — Rust, Go, C++, high-frequency trading, operating systems, networking, computer architecture, Kubernetes, LLMs, ML inference, distributed systems, database internals. Four levels (Foundation → Expert), and every topic spans all four.
- **Seven formats.** Multiple choice, multiple select, and numeric are machine-graded (exact answer-set comparison; small relative numeric tolerance). Explanation, debugging, implementation, and system design are written and self-assessed against an explicit 3–4 point rubric — never presented as AI-graded. Criterion selections are stored with each assessment, once.
- **Every question** carries two progressive hints, a worked solution, a rubric, a follow-up challenge, and primary-source further reading (`internal/curriculum/domain/question.go`).
- **Sessions**: pick topic, difficulty, and source — new, due, saved, or previous mistakes (best score under 60) — and get a shuffled set. Exam mode runs 5/10/20 questions in 10/20/40 minutes, counts down in the tab title, and settles the score when time expires (`web/src/features/sessions/model.ts`).
- **Find your level**: once you have attempts, the library recommends the lowest difficulty you have not cleared yet, with the evidence behind it, and starts a session at that level in one click (`web/src/features/library/placement.ts`).
- **Code questions in Go, Rust, and C++** compile and run in disposable Docker containers: no network, read-only root filesystem, dropped capabilities, unprivileged user, CPU, memory, process, and output limits, a 20-second cap, two executions at a time (`internal/adapters/coderunner/docker.go`). A run never reveals the solution or records an attempt; rubric reflection still decides saved progress.
- **Private notes and bookmarks** per question, stored on your account (`PUT/DELETE /api/questions/{id}/note`, `PUT /api/questions/{id}/bookmark`).
- **Keyboard practice**: `1-9` selects an option, `Enter` submits, `j`/`k` navigate; shortcuts stay out of text fields and editors (`web/src/features/practice/keyboard.ts`).
- **Study beside the bank**: 12 structured curricula (192 lessons, 48 modules — four progressive modules per course, with prerequisites, outcomes, worked examples, exercises, reading, linked practice, and a capstone), four guided paths, a searchable library, global search across questions, your notes, and lesson titles/summaries with deep lesson links, a "Taught in" cross-link from every question to its teaching lesson (with a revisit action after failed assessments), and shareable lesson URLs with per-course completion. Completion is self-reported, reversible, and does not award XP or mastery (`internal/adapters/catalog/courses/`, `internal/adapters/catalog/paths.json`, `docs/curriculum.md`).

### Review

- The queue shows due-now, overdue, and today counts plus a 7-day forecast (`web/src/features/library/model.ts`).
- Scheduling: a first scored attempt is due in one day; passes advance 1 → 3 → ×2.2 days, capped at 180; a score below 60 resets to one day; early re-attempts never postpone a pending review (`internal/learning/domain/progress.go`).
- A review pace setting — gentle, standard, aggressive — scales scheduled intervals to 50/100/150% (`web/src/features/settings/pace.ts`).
- Written answers stay pending until you save the rubric reflection; pending reflections are resumable from My progress (`POST /api/attempts/{id}/assess`).

### Progress

- Mastery is per question: a best score of 80 or higher marks it mastered; a later miss keeps the best score but schedules an earlier review (`internal/learning/domain/progress.go`).
- XP weights depth: 20/35/50/75 per difficulty at a 100% best score; repeats do not re-award (`internal/curriculum/domain/question.go`, `internal/learning/domain/activity.go`).
- A 90-day activity map, streaks in your IANA time zone (active if you practiced today or yesterday), a daily question goal, and per-topic mastery (`internal/learning/domain/activity.go`).
- Knowledge map on the overview: a mastery bar per topic, the weakest question, and one deterministic focus suggestion (`web/src/features/overview/knowledge.ts`).
- Session history groups attempts by day with topic and score-band filters and pages older attempts in from the server by cursor (`web/src/features/history/`).
- **Continue where you left off**: the overview keeps a bar for your last question — linked plain, or back into your live session queue, never a dead link if the question left the bank (`web/src/features/overview/continue.ts`).
- **Honest milestones**: rung celebrations surface only while fresh (less than 20% of the gap traveled to the next rung), a fully cleared topic is marked in the knowledge map, and a fresh learner with scattered practice sees no celebration at all (`web/src/features/overview/milestones.ts`).
- **Practice rhythm**: best hour, strongest format, and median answer time computed over the last 90 days — the card stays silent under 5 samples rather than inventing a pattern (`web/src/features/history/rhythm.ts`).
- A getting-started checklist derives each step from real workspace state — first answer, first note, second answer, two-day streak — and disappears once complete (`web/src/features/overview/onboarding.ts`).

### Data

- **JSON export** of your account, progress, attempts, lesson progress, and notes (`GET /api/export`).
- **Anki CSV deck** of the whole question bank, or scoped to one topic with `GET /api/export/anki.csv?topic=…` — practice material only, no learner state (`internal/adapters/httpapi/anki.go`).
- **Additive import** of an exported file into the signed-in account, with a receipt naming exactly what was restored and what was skipped (`POST /api/import`).
- **Workspace**: a command palette (⌘K) for sessions, navigation, search, and theme; a shortcuts overlay (Shift+/); answer drafts in session storage and a browser-local scratchpad; light and dark themes that follow the OS until pinned (`web/src/features/palette/`, `web/src/app/layout/shortcuts.ts`, `web/src/shared/storage/browser.ts`). Scratchpad notes stay in that browser and are not part of the server export.

## Getting started

Prerequisites: **Go 1.24+** (`go.mod`) and **Node 22+** (CI pins Node 22; the web toolchain is Vite 6 and TypeScript 5.7).

```sh
npm run setup        # root and web npm installs, go mod download
npm run dev          # builds bin/understack, starts Go on :8080 + Vite on :5173
```

Open http://127.0.0.1:5173. The Vite dev server proxies `/api` to the Go server (`web/vite.config.ts`).

For a single binary serving the built frontend:

```sh
npm run build        # web build (tsc + vite) and go build
npm start            # serves the API and the frontend from one origin
```

The database is created at `data/understack.db`. Accounts start empty; there are no default credentials or fabricated learning statistics.

### Checks

CI (`.github/workflows/ci.yml`) runs exactly this battery; the same commands work locally:

```sh
# Go
gofmt -l cmd internal                  # must print nothing
golangci-lint run ./...                # v2.13.2, config in .golangci.yml
go test -count=1 ./internal/... ./cmd/...

# Web
npm --prefix web ci
npm --prefix web test                  # node --experimental-strip-types --test tests/*.test.mjs
npm --prefix web run build             # tsc -b && vite build

# Opt-in: needs Docker and the runtime images installed
npm run setup:runtimes                 # pulls golang:1.24, rust:1.85, gcc:14 once
UNDERSTACK_RUNTIME_TESTS=1 go test -v ./internal/adapters/coderunner
```

### Rendered smoke check

`npm run ui:smoke` builds the server, boots it on an ephemeral port against a
throwaway database, seeds a scratch account with graded and pending attempts,
then drives real Chromium through every primary route in dark and light themes
at desktop width (1280×900, 12 renders), followed by a narrow pass at phone
width (390×844) over a reduced matrix — overview, library, review, history,
both themes (8 renders, 20 total) — asserting the rendered page: zero console
errors, zero page errors, and the honest-render invariants — unpadded stat
counts, `pending` chips and never `-N%`, the settings file input computed to
`display:none` (the `[hidden]` law), aria-labelled library rows, token-driven
theming, and on every narrow page zero horizontal overflow
(`scrollWidth <= innerWidth + 1`). Assertions are structural;
there are no screenshot diffs (see
[docs/adr/003-browser-smoke-opt-in.md](docs/adr/003-browser-smoke-opt-in.md)).

It is opt-in and not part of `npm test` or CI, because it needs a browser:

```sh
npm --prefix web install playwright-core                              # driver library
cd web && PLAYWRIGHT_BROWSERS_PATH="$PWD/.browsers" npx playwright-core install chromium   # ~100 MB, once
PLAYWRIGHT_BROWSERS_PATH=web/.browsers npm run ui:smoke
```

`PLAYWRIGHT_BROWSERS_PATH` may point anywhere (`web/.browsers` is gitignored);
an existing Chrome for Testing works too via `CHROME_PATH=/path/to/... npm run
ui:smoke`. Add `-- --shots out/ui-shots` for per-page screenshots.

## Architecture

The composition root is `cmd/server/main.go`: it wires concrete adapters into use cases, with no global registry. Bounded contexts (`identity`, `curriculum`, `learning`, `workspace`) sit behind ports; SQLite, security, HTTP, catalog, and code-runner adapters surround them, and an attempt with its progress update commits in one transaction. [docs/architecture.md](docs/architecture.md) details the boundaries and transaction semantics. [docs/openapi.json](docs/openapi.json) describes the HTTP API — and `internal/adapters/httpapi/openapi_test.go` parses the real route table out of `server.go`, failing the suite if routes and spec drift apart, so the contract is enforced by tests rather than kept up by hand. `internal/architecture/dependencies_test.go` additionally rejects HTTP, SQL, and hashing dependencies in domain and application layers.

## Configuration

| Variable            | Default               | Purpose                                             |
| ------------------- | --------------------- | --------------------------------------------------- |
| `ADDR`              | `127.0.0.1:8080`      | Server listen address                               |
| `DATABASE_PATH`     | `data/understack.db`  | SQLite file location                                |
| `WEB_DIR`           | `web/dist`            | Built frontend directory                            |
| `APP_ORIGIN`        | Vite dev origins      | Comma-separated additional trusted frontend origins |
| `APP_SECURE_COOKIE` | `false` on local HTTP | Set to `true` behind an HTTPS reverse proxy         |

A built deployment is one binary serving the frontend and API from the same origin: run it with `web/dist`, keep SQLite on persistent local storage, terminate TLS at your reverse proxy, and back up with a WAL-aware mechanism. Run a single instance against the local database; a shared network filesystem is not the intended model. Passwords are bcrypt-hashed, session tokens are random and stored hashed, cookies are HTTP-only with SameSite=Lax (30 days), sign-in attempts are rate-limited (429 with Retry-After after 25 attempts per 15 minutes per client IP), mutation origins are checked, and private history is scoped by the authenticated user. The rate limiter is in-process and resets on restart. Email verification and password recovery are not implemented — the included sign-in is for your personal workspace.

## Project map

```text
cmd/server/                 Composition root and graceful shutdown
internal/identity/          Accounts, sessions, preferences
internal/curriculum/        Questions, grading, courses, paths
internal/learning/          Attempts, reflections, review policy, statistics
internal/workspace/         Dashboard and export read-models
internal/execution/         Code-execution policy (fault/ and platform/ are shared kernels)
internal/adapters/          httpapi, sqlite, security, catalog, coderunner
internal/architecture/      Dependency-direction tests
web/src/                    React app: app/, entities/, features/, shared/
docs/                       architecture.md, curriculum.md, frontend-architecture.md, openapi.json
scripts/dev.mjs             Local development process manager
```

To add questions, edit `internal/adapters/catalog/questions/<topic>.json` and rebuild — content is embedded in the binary. Use stable IDs so saved progress keeps referring to the same concept. For `choice`/`multi_select`, `correct` holds zero-based option indexes; `numeric` uses a unit-free `expected` string; other formats use `rubric` for self-assessment. Catalog and content tests check completeness and topic coverage on every run.

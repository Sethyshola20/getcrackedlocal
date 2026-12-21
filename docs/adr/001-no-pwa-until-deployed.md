# ADR 001 — No PWA / offline shell until the app has a deployment surface

Status: accepted (2026-12-21, autopilot wave 8)

## Context

A service worker + web manifest were proposed twice (waves 1 and 5) as "top tier"
checkboxes. The app is local-first: one Go binary serving one origin, one SQLite
file, data that lives on the machine running the server.

## Decision

Do not build a PWA now. Revisit only when the app gains a deployment surface
reachable outside localhost (a hosted instance, a LAN server, or a packaged
desktop shell).

## Reasons

- A service worker caching the SPA adds offline value only when the network is
  the thing that goes away. On localhost it is a second cache layer to invalidate,
  not a feature.
- The practice data model assumes a live server (sessions, grading, review
  scheduling all round-trip through `/api/*`). An offline shell without an
  offline backend produces a broken half-experience, which is worse than no
  promise at all.
- The existing data-ownership path (JSON export → additive import) already
  covers the real user need: moving practice between machines.

## Consequences

- No manifest, no service worker, no install prompt in the codebase.
- The question stays closed until a deployment ADR exists; a future PWA effort
  then starts from that ADR's constraints (origin, cookie scope, sync policy).

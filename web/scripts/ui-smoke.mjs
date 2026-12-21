#!/usr/bin/env node
// Opt-in rendered smoke check. See docs/adr/003-browser-smoke-opt-in.md.
//
// Builds the Go server, boots it on an ephemeral port against a throwaway
// SQLite database, seeds a scratch account with graded AND pending attempts,
// then drives real Chromium through the primary routes in dark AND light
// themes, asserting the RENDERED page is correct: zero console errors, zero
// page errors, and the honest-render invariants happy-dom cannot see (the
// [hidden] law, honest score chips, token-driven theming). A wide matrix
// (1280×900) tours every route; a narrow pass (390×844) re-tours a reduced
// matrix and adds the horizontal-overflow invariant, because real mobile
// breakage is a layout question only a real viewport can answer.
//
// The wide matrix includes every teaching surface the wave-18 axe audit
// caught unwatched (/questions/:id, /paths, /paths/:id, /courses,
// /courses/:id and a lesson deep link): each new route carries the same
// ready-selector + zero-error discipline as the original six, plus at least
// one honest structural assertion computed from the bootstrap's catalog —
// the rendered DOM must agree with the wire data, never with a hardcoded
// count that can drift.
//
// Opt-in by design: the repo ships no browser. Not part of `npm test`, not
// part of CI. Structural assertions only — never pixel diffs.

import { spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const webDir = path.resolve(here, "..");
const repoRoot = path.resolve(webDir, "..");

const USAGE = `Usage: node web/scripts/ui-smoke.mjs [--shots <dir>]

Boots a throwaway server and asserts real rendered output in Chromium, dark
and light, at desktop (1280×900) and phone (390×844) width. One-time setup
(docs/adr/003-browser-smoke-opt-in.md):
  npm --prefix web install playwright-core
  cd web && PLAYWRIGHT_BROWSERS_PATH="$PWD/.browsers" npx playwright-core install chromium`;

// The routes under test, in order. `ready` is the selector whose appearance
// means this route has actually rendered: every page is lazy-loaded, so
// "the boot splash hid" alone can race the route chunk painting. Names are
// used in logs and screenshot names.
const STATIC_ROUTES = [
  { name: "overview", path: "/", ready: ".stats-grid .stat" },
  {
    name: "library",
    path: "/questions",
    ready: ".question-table .question-row",
  },
  {
    name: "review",
    path: "/review",
    ready: '[role="group"][aria-label="Review queue"]',
  },
  { name: "history", path: "/history", ready: ".stats-grid .stat" },
  { name: "progress", path: "/progress", ready: ".heatmap [aria-label]" },
  { name: "settings", path: "/settings", ready: ".settings-panel" },
];

/** The teaching surfaces, resolved against the seeded bootstrap's catalog.
 * Every id comes from the wire data (stable bank ids, no hardcoded fixture
 * that rots when the catalog grows); `ready` is the selector whose
 * appearance means this specific route really painted — never the boot
 * splash, never a generic shell element. */
function catalogRoutes(picks) {
  const enc = encodeURIComponent;
  return [
    {
      name: "question",
      path: `/questions/${enc(picks.question.id)}`,
      // Only the loaded question paints this: the not-found branch renders
      // an .empty-state, the fetch-in-progress state a .question-loading.
      ready: ".question-content h1",
    },
    {
      name: "paths",
      path: "/paths",
      ready: ".path-grid.paths-full .path-card",
    },
    {
      name: "pathDetail",
      path: `/paths/${enc(picks.path.id)}`,
      // A wrong id renders the not-found .empty-state instead of the hero.
      ready: ".path-detail-hero h1",
    },
    {
      name: "courses",
      path: "/courses",
      ready: ".all-topic-grid .curriculum-card",
    },
    {
      name: "courseDetail",
      path: `/courses/${enc(picks.course.id)}`,
      // The load/error state renders .course-load-state; the syllabus only
      // exists once the course has genuinely arrived.
      ready: ".course-syllabus",
    },
    {
      name: "lesson",
      path: `/courses/${enc(picks.course.id)}?lesson=${enc(picks.lesson.id)}`,
      // The reading body exists only in the lesson-reader branch of the
      // route; the overview and load states never paint it.
      ready: ".course-article .course-reading",
    },
  ];
}
const THEMES = ["dark", "light"];

// The narrow pass re-tours a REDUCED matrix at phone width, both themes:
// the surfaces a phone actually opens. /review rides along because the
// review queue's forecast strip is the most overflow-prone surface in the
// app. The question page and the lesson reader ride along for the same
// reason: they are the two teaching surfaces a learner actually opens on a
// phone, and the wave-18 audit proved neither was ever watched. /progress,
// /settings and the catalog browses stay wide-only: the heatmap, settings
// form and listing grids are covered by the wide matrix, and the narrow
// pass guards the overflow contract on the routes that actually reflow
// (responsive.css hides/reflows different parts per route — see the
// per-page assertions).
const NARROW_ROUTES = [
  "overview",
  "library",
  "review",
  "history",
  "question",
  "lesson",
];
const NARROW_VIEWPORT = { width: 390, height: 844 };

// ---------------------------------------------------------------------------
// Failure reporting: theme + page + assertion, always. Exit 1, no raw throw.
// ---------------------------------------------------------------------------

function fail(theme, page, assertion, detail = "") {
  console.error(`\nSMOKE FAIL [theme=${theme} page=${page}] ${assertion}`);
  if (detail) console.error(detail);
  process.exit(1);
}

const current = { theme: "setup", page: "startup" };
let base = "";
let consoleErrors = [];
let pageErrors = [];

/** Runs `body` with the failure context set to a page in a theme. */
function inContext(theme, page, body) {
  current.theme = theme;
  current.page = page;
  return body();
}

/** Collects what only a real page load can produce: console output and
 * uncaught exceptions from the real module graph. */
function attachDiagnostics(browserPage) {
  browserPage.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });
  browserPage.on("pageerror", (error) =>
    pageErrors.push(String(error?.stack || error)),
  );
}

// ---------------------------------------------------------------------------
// Step 0: CLI and the optional peer. A missing playwright-core must produce
// setup instructions, never an import stack trace.
// ---------------------------------------------------------------------------

function parseArgs(argv) {
  const args = { shots: "" };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--shots") {
      const value = argv[i + 1];
      if (!value || value.startsWith("--")) {
        fail(
          "setup",
          "arguments",
          "--shots needs a directory, e.g. --shots out/ui-shots",
          USAGE,
        );
      }
      args.shots = path.resolve(value);
      i++;
    } else if (argv[i] === "--help" || argv[i] === "-h") {
      console.log(USAGE);
      process.exit(0);
    } else {
      fail("setup", "arguments", `unknown argument "${argv[i]}"`, USAGE);
    }
  }
  return args;
}

async function loadPlaywright() {
  try {
    return await import("playwright-core");
  } catch {
    console.error(`ui-smoke: playwright-core is not installed in web/node_modules.

It is an optional peer: the rendered smoke check needs it, the test suite and
the build never do, so it is deliberately not in package.json. One-time setup
(docs/adr/003-browser-smoke-opt-in.md):

  # 1. the driver library (npm, small)
  npm --prefix web install playwright-core

  # 2. a Chromium binary (~100 MB, downloaded once, stored wherever you like)
  cd web && PLAYWRIGHT_BROWSERS_PATH="$PWD/.browsers" npx playwright-core install chromium

  # 3. run the check
  PLAYWRIGHT_BROWSERS_PATH=web/.browsers npm run ui:smoke

PLAYWRIGHT_BROWSERS_PATH may point anywhere on disk (web/.browsers is only a
suggestion and is gitignored). An existing Chrome for Testing also works:

  CHROME_PATH="/path/to/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing" \\
    npm run ui:smoke`);
    process.exit(1);
  }
}

// ---------------------------------------------------------------------------
// Step 1: preconditions — go toolchain, built frontend, Chromium executable.
// ---------------------------------------------------------------------------

function requireFile(p, what, hint) {
  if (fs.existsSync(p)) return p;
  fail("setup", "environment", `${what} not found: ${p}`, hint ?? "");
}

function resolveChromiumExecutable(chromium) {
  // 1. An explicit override wins and must exist.
  if (process.env.CHROME_PATH) {
    const p = requireFile(path.resolve(process.env.CHROME_PATH), "CHROME_PATH");
    return requireFile(p, "CHROME_PATH executable");
  }
  // 2. What this playwright-core version expects (honours PLAYWRIGHT_BROWSERS_PATH).
  try {
    const p = chromium.executablePath();
    if (fs.existsSync(p)) return p;
  } catch {
    // Registry not populated — fall through to manual discovery.
  }
  // 3. Scan known browsers locations for a Chrome for Testing binary.
  const roots = [
    process.env.PLAYWRIGHT_BROWSERS_PATH,
    path.join(os.homedir(), "Library", "Caches", "ms-playwright"),
    path.join(os.homedir(), ".cache", "ms-playwright"),
  ].filter(Boolean);
  for (const root of roots) {
    if (!fs.existsSync(root)) continue;
    for (const entry of fs.readdirSync(root)) {
      if (!/^chromium(-\d+)?$/.test(entry)) continue;
      const candidates =
        process.platform === "darwin"
          ? [
              path.join(
                root,
                entry,
                "chrome-mac-arm64",
                "Google Chrome for Testing.app",
                "Contents",
                "MacOS",
                "Google Chrome for Testing",
              ),
              path.join(
                root,
                entry,
                "chrome-mac",
                "Google Chrome for Testing.app",
                "Contents",
                "MacOS",
                "Google Chrome for Testing",
              ),
            ]
          : process.platform === "win32"
            ? [path.join(root, entry, "chrome-win", "chrome.exe")]
            : [path.join(root, entry, "chrome-linux", "chrome")];
      for (const candidate of candidates) {
        if (fs.existsSync(candidate)) return candidate;
      }
    }
  }
  fail(
    "setup",
    "environment",
    "no Chromium binary found",
    `Looked in: ${roots.join(", ") || "(nothing)"} — set one of:
  PLAYWRIGHT_BROWSERS_PATH=<dir containing chromium-*> node web/scripts/ui-smoke.mjs
  CHROME_PATH=/path/to/"Google Chrome for Testing" node web/scripts/ui-smoke.mjs
One-time install:
  cd web && PLAYWRIGHT_BROWSERS_PATH="$PWD/.browsers" npx playwright-core install chromium`,
  );
}

// ---------------------------------------------------------------------------
// Step 2: build and boot a throwaway server.
// ---------------------------------------------------------------------------

/** Scratch home for the smoke binary and its throwaway SQLite database. */
function makeTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "understack-ui-smoke-"));
}

function buildServer(tmpDir) {
  const binary = path.join(tmpDir, "understack-smoke");
  const started = Date.now();
  // The build behaves like any other go build: GOCACHE/GOMODCACHE come from
  // the environment (warm caches are honoured, GOFLAGS respected). Only the
  // run product is throwaway.
  const proc = spawn("go", ["build", "-o", binary, "./cmd/server"], {
    cwd: repoRoot,
    stdio: ["ignore", "pipe", "pipe"],
  });
  let stderr = "";
  proc.stderr.on("data", (chunk) => {
    stderr += chunk;
  });
  return new Promise((resolve) => {
    proc.on("close", (exit) => {
      if (exit !== 0)
        fail(
          "setup",
          "build",
          `go build ./cmd/server failed (exit ${exit})`,
          stderr.trim(),
        );
      resolve({ binary, seconds: ((Date.now() - started) / 1000).toFixed(1) });
    });
  });
}

/** Grabs a free port from the kernel. The release/re-bind window is small;
 * bootServer retries on a fresh port if the bind loses the race. */
function reserveEphemeralPort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.unref();
    probe.on("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });
}

async function bootServer(binary, tmpDir) {
  const attempts = [];
  for (let attempt = 1; attempt <= 5; attempt++) {
    const port = await reserveEphemeralPort();
    const base = `http://127.0.0.1:${port}`;
    const proc = spawn(binary, [], {
      cwd: tmpDir, // any relative writes land in the throwaway dir
      env: {
        ...process.env,
        ADDR: `127.0.0.1:${port}`,
        DATABASE_PATH: path.join(tmpDir, "smoke.db"),
        WEB_DIR: path.join(repoRoot, "web", "dist"),
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    proc.stdout.on("data", (chunk) => (stdout += chunk));
    proc.stderr.on("data", (chunk) => (stderr += chunk));
    const deadline = Date.now() + 15_000;
    while (Date.now() < deadline) {
      if (proc.exitCode !== null || proc.signalCode !== null) break;
      try {
        const response = await fetch(`${base}/api/health`);
        if (response.ok) return { proc, base, attempts };
      } catch {
        // not up yet
      }
      await sleep(200);
    }
    attempts.push(
      `attempt ${attempt} on ${base}: exited with ${proc.exitCode ?? `signal ${proc.signalCode}`}\n${(stdout + stderr).trim()}`,
    );
    proc.kill("SIGKILL");
    await sleep(300);
  }
  fail(
    "setup",
    "boot",
    "server did not become healthy within 15s on any ephemeral port",
    attempts.join("\n"),
  );
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// ---------------------------------------------------------------------------
// Step 3: seed a scratch account with graded AND pending attempts.
// ---------------------------------------------------------------------------

async function seedWorkspace(request, base) {
  const email = `smoke-${Date.now()}-${process.pid}@understack.test`;
  const registered = await request.post(`${base}/api/auth/register`, {
    data: {
      name: "Smoke Pilot",
      email,
      password: "correct-horse-42",
      timezone: "UTC",
    },
  });
  if (registered.status() !== 201) {
    fail(
      "setup",
      "seed",
      `register failed with HTTP ${registered.status()}`,
      await registered.text(),
    );
  }
  const snapshot = await request.get(`${base}/api/bootstrap`);
  if (snapshot.status() !== 200) {
    fail("setup", "seed", `bootstrap failed with HTTP ${snapshot.status()}`);
  }
  const data = await snapshot.json();
  if (!data.questions?.length)
    fail(
      "setup",
      "seed",
      "bootstrap returned no questions — the catalog is empty",
    );
  const choices = data.questions
    .filter((q) => q.format === "choice")
    .slice(0, 4);
  const written = data.questions
    .filter((q) => q.format === "explanation")
    .slice(0, 2);
  let graded = 0;
  let pending = 0;
  for (const [index, question] of choices.entries()) {
    const result = await request.post(
      `${base}/api/questions/${question.id}/attempt`,
      {
        data: { answer: "", choices: [0], elapsedSeconds: 20 + index },
      },
    );
    if (result.status() !== 200) {
      fail(
        "setup",
        "seed",
        `grading ${question.id} failed with HTTP ${result.status()}`,
        await result.text(),
      );
    }
    const feedback = await result.json();
    if (feedback.autoGraded && feedback.score >= 0) graded++;
  }
  for (const [index, question] of written.entries()) {
    const result = await request.post(
      `${base}/api/questions/${question.id}/attempt`,
      {
        data: {
          answer:
            "A written answer waiting for its rubric reflection — history must show it as pending.",
          choices: [],
          elapsedSeconds: 30 + index,
        },
      },
    );
    if (result.status() !== 200) {
      fail(
        "setup",
        "seed",
        `submitting ${question.id} failed with HTTP ${result.status()}`,
        await result.text(),
      );
    }
    const feedback = await result.json();
    if (feedback.score < 0) pending++;
  }
  if (graded < 1 || pending < 1) {
    fail(
      "setup",
      "seed",
      "seed must include at least one graded and one pending attempt",
      `graded=${graded} pending=${pending}`,
    );
  }
  return { graded, pending, email, catalog: data };
}

// ---------------------------------------------------------------------------
// Step 4: the rendered gate.
// ---------------------------------------------------------------------------

/** Throws a page+theme-labelled failure. */
function check(condition, assertion, detail = "") {
  if (!condition) fail(current.theme, current.page, assertion, detail);
}

async function openPage(browserPage, route) {
  consoleErrors = [];
  pageErrors = [];
  await browserPage.goto(`${base}${route.path}`, { waitUntil: "networkidle" });
  // The workspace boots async behind a splash; every assertion below runs
  // against the real hydrated app, never a half-loaded shell. The ready
  // selector then guarantees the lazy route itself has rendered.
  try {
    await browserPage.waitForSelector(".boot", {
      state: "hidden",
      timeout: 15_000,
    });
    await browserPage.waitForSelector(route.ready, { timeout: 15_000 });
  } catch {
    fail(
      current.theme,
      current.page,
      `page did not reach its ready state (${route.ready})`,
      `Console errors:\n${consoleErrors.join("\n") || "(none)"}\nPage errors:\n${pageErrors.join("\n") || "(none)"}`,
    );
  }
}

/** The app applies the stored theme itself at startup (initTheme). */
async function checkThemeApplied(browserPage, theme) {
  const applied = await browserPage.evaluate(
    () => document.documentElement.dataset.theme,
  );
  check(
    applied === theme,
    `theme applied to <html data-theme>`,
    `expected "${theme}", rendered "${applied}" (localStorage understack_theme drives it)`,
  );
}

/** The honest-render law that started this rig: no negative score may ever
 * be rendered as a percentage chip. Checked on every page, both themes. */
async function checkNoNegativeScoreChip(browserPage) {
  const negatives = browserPage.getByText(/-\d+\s*%/);
  const count = await negatives.count();
  check(
    count === 0,
    `no "-N%" score chip rendered`,
    count
      ? `found ${count}: ${(await negatives.first().textContent())?.trim()}`
      : "",
  );
}

async function checkCleanConsole() {
  check(
    consoleErrors.length === 0,
    "zero console errors",
    consoleErrors.join("\n"),
  );
  check(
    pageErrors.length === 0,
    "zero page errors (uncaught exceptions)",
    pageErrors.join("\n"),
  );
}

/** The narrow-pass invariant: nothing may push the page wider than the
 * viewport. scrollWidth > innerWidth is the classic signature of real mobile
 * breakage — a stray fixed width, an unshrinkable flex item, an absolutely
 * positioned element escaping its card. When it fails, the widest offenders
 * are reported so the fix lands in the CSS, not in this assertion. */
async function checkNoHorizontalOverflow(browserPage) {
  const measured = await browserPage.evaluate(() => {
    const se = document.scrollingElement;
    const offenders = [];
    if (se.scrollWidth > window.innerWidth + 1) {
      for (const el of document.querySelectorAll("body *")) {
        const r = el.getBoundingClientRect();
        if (r.right > window.innerWidth + 1 && r.width > 0) {
          const cls =
            typeof el.className === "string" && el.className.trim()
              ? `.${el.className.trim().split(/\s+/).join(".")}`
              : "";
          offenders.push(
            `${el.tagName.toLowerCase()}${cls} right=${Math.round(r.right)}px w=${Math.round(r.width)}px`,
          );
          if (offenders.length >= 5) break;
        }
      }
    }
    return {
      scrollWidth: se.scrollWidth,
      innerWidth: window.innerWidth,
      offenders,
    };
  });
  check(
    measured.scrollWidth <= measured.innerWidth + 1,
    "no horizontal overflow (scrollWidth <= innerWidth + 1)",
    `scrollWidth=${measured.scrollWidth} innerWidth=${measured.innerWidth}` +
      (measured.offenders.length
        ? `\nwidest offenders:\n  ${measured.offenders.join("\n  ")}`
        : ""),
  );
}

// --- per-page invariants -----------------------------------------------------

async function assertOverview(browserPage) {
  const stats = browserPage.locator(".stats-grid .stat");
  check(
    (await stats.count()) === 4,
    "overview stats row renders 4 stats",
    `rendered ${await stats.count()}`,
  );
  const mastered = browserPage.locator(".stat", {
    has: browserPage.locator(".stat-label", { hasText: "Questions mastered" }),
  });
  check(
    (await mastered.count()) === 1,
    "overview renders the 'Questions mastered' stat",
  );
  const value = (await mastered.locator(".stat-value").innerText()).trim();
  // The wave-10 defect: String(completed).padStart(2, "0") rendered "00".
  // An honest count never begins with a padded zero: text === String(Number(text)).
  check(
    /^\d+$/.test(value) && value === String(Number(value)),
    "'Questions mastered' renders an unpadded count",
    `rendered "${value}" — expected "0"… no leading zeros`,
  );
}

async function assertHistory(browserPage, seeded) {
  const pending = browserPage.getByText("pending", { exact: true });
  const pendingCount = await pending.count();
  check(
    pendingCount >= 1,
    `pending attempts render a "pending" chip`,
    `seeded ${seeded.pending} pending attempts, rendered ${pendingCount} chips`,
  );
  const scores = browserPage.getByText(/\d+\s*%/);
  check((await scores.count()) >= 1, "graded attempts render N% chips");
  const average = browserPage.locator(".stat", {
    has: browserPage.locator(".stat-label", { hasText: "Average score" }),
  });
  check(
    (await average.count()) === 1,
    "history renders the 'Average score' stat",
  );
  const averageValue = (
    await average.locator(".stat-value").innerText()
  ).trim();
  check(
    /^\d+%$/.test(averageValue),
    "average score stays a 0–100 percentage (pending attempts excluded)",
    `rendered "${averageValue}"`,
  );
}

async function assertSettings(browserPage) {
  const fileInputs = browserPage.locator('input[type="file"]');
  check(
    (await fileInputs.count()) === 1,
    "settings has exactly one restore file input",
  );
  const input = fileInputs.first();
  check(
    (await input.getAttribute("hidden")) !== null,
    "the restore file input carries the [hidden] attribute — the hidden law",
  );
  // happy-dom applies no CSS: only a real browser resolves that a stylesheet
  // rule cannot beat [hidden] here (foundation.css: [hidden]{display:none!important}).
  const display = await input.evaluate((el) => getComputedStyle(el).display);
  check(
    display === "none",
    "the [hidden] file input computes to display:none",
    `computed display: "${display}"`,
  );
  const bodyText = await browserPage.locator("body").innerText();
  check(
    !bodyText.includes("Choose File"),
    "no visible 'Choose File' element (a visible file input renders one)",
  );
  const themeGroup = browserPage.locator(
    '[role="group"][aria-label="Color theme"]',
  );
  check(
    (await themeGroup.count()) === 1,
    "theme toggle group renders with its aria label",
  );
  check(
    (await browserPage
      .locator('[role="group"][aria-label="Color theme"] button[aria-pressed]')
      .count()) === 2,
    "light/dark options expose aria-pressed",
  );
}

async function assertLibrary(browserPage, bandColors, theme) {
  const rows = browserPage.locator("a.question-row");
  const rowCount = await rows.count();
  check(
    rowCount >= 10,
    "library renders question rows as labelled links",
    `rendered ${rowCount}`,
  );
  const first = rows.first();
  check(
    (await first.getAttribute("href"))?.startsWith("/questions/"),
    "row links point at /questions/{id}",
  );
  for (const label of [
    "Search the question library",
    "Topic",
    "Difficulty",
    "Question format",
    "Previous page",
    "Next page",
  ]) {
    const labelled = await browserPage
      .locator(`[aria-label="${label}"]`)
      .count();
    check(
      labelled >= 1,
      `library control "${label}" exposes its aria label`,
      `rendered ${labelled}`,
    );
  }
  // Off-token band guard: the info band must take its background from a
  // theme token, not a literal. The wave-10 defect (#2121214d) renders the
  // SAME color in both themes; a token-driven band differs. Collected here,
  // asserted once both themes have run.
  bandColors[theme] = await browserPage
    .locator(".library-info")
    .evaluate((el) => getComputedStyle(el).backgroundColor);
}

/** The off-token guard: the info band must take its background from a theme
 * token, not a literal — identical computed colors across themes mean a
 * hardcoded band. Needs both themes' samples, collected by assertLibrary. */
function checkBandIsTokenDriven(bandColors, matrix) {
  check(
    bandColors.dark !== undefined &&
      bandColors.light !== undefined &&
      bandColors.dark !== bandColors.light,
    "library info band is token-driven (background differs between themes)",
    `dark=${bandColors.dark ?? "?"} light=${bandColors.light ?? "?"} — identical colors mean a hardcoded, off-token band (${matrix})`,
  );
}

async function assertReview(browserPage) {
  // /review is the library in review mode: the queue group and its forecast
  // carry the aria wiring. Whether rows render depends on what is due —
  // seeded attempts land due tomorrow, so "All caught up" is the honest
  // empty state here and is not an error.
  const queue = browserPage.locator(
    '[role="group"][aria-label="Review queue"]',
  );
  check(
    (await queue.count()) === 1,
    "review renders the review queue with its aria label",
  );
  // The forecast wrapper is layout-only (axe fix): each column is identified
  // by its own title tooltip ("N due in X day(s)"), 7 columns always render.
  check(
    (await queue.locator("div[title*='due in']").count()) === 7,
    "review queue renders the 7 titled forecast columns",
  );
}

async function assertProgress(browserPage) {
  const cells = browserPage.locator(".heatmap [aria-label]");
  const cellCount = await cells.count();
  check(
    cellCount >= 50,
    "progress heatmap renders labelled day cells",
    `rendered ${cellCount}`,
  );
  const sample = (await cells.first().getAttribute("aria-label")) || "";
  check(
    /\d{4}-\d{2}-\d{2}: \d+ attempts?/.test(sample),
    "heatmap cells label date and attempts",
    `sample label: "${sample}"`,
  );
  check(
    (await browserPage.locator("a.mastery-row").count()) >= 12,
    "progress renders one mastery row per topic",
  );
}

// --- teaching-surface invariants (the wave-18 unwatched routes) --------------

/** Independent oracle over the wire data: every lesson that teaches a
 * question, in catalog order — the same rule the client's lessonAllFor
 * applies, recomputed here from the bootstrap the server actually sent.
 * The DOM must agree with THIS, never with a hardcoded expectation. */
function taughtInLessons(courses, questionId) {
  const found = [];
  for (const course of courses ?? []) {
    for (const lesson of course.lessons ?? []) {
      if (new Set(lesson.questionIds ?? []).has(questionId))
        found.push({
          courseId: course.id,
          lessonId: lesson.id,
          courseTitle: course.title,
        });
    }
  }
  return found;
}

/** Deterministic fixtures from the seeded bootstrap: the first choice-format
 * question taught by exactly one lesson (the original single-link TAUGHT IN
 * shape), the first path, the first course and its first lesson. Setup
 * fails loudly if the catalog ever loses these — the gate guards surfaces,
 * and a missing fixture means the assertion could not be honest. */
function pickCatalogFixtures(catalog) {
  const taught = (q) => taughtInLessons(catalog.courses, q.id).length;
  const choices = catalog.questions.filter((q) => q.format === "choice");
  const question =
    choices.find((q) => taught(q) === 1) ||
    choices.find((q) => taught(q) > 0) ||
    choices[0];
  const path = catalog.paths[0];
  const course = catalog.courses.find((c) => c.lessons.length > 0);
  if (!question || !path || !course)
    fail(
      "setup",
      "seed",
      "bootstrap catalog lacks the fixtures the teaching-surface gate needs",
      `questions=${catalog.questions.length} paths=${catalog.paths?.length ?? 0} courses=${catalog.courses?.length ?? 0}`,
    );
  return { question, path, course, lesson: course.lessons[0] };
}

/** /questions/:id — the page wave-18 proved was never smoke-watched. The
 * TAUGHT IN meta line must agree with the wire data: every lesson teaching
 * the question renders a link, exactly one label row, and a question with
 * NO teaching lesson renders no row at all (the absence rule — never an
 * empty shell). */
async function assertQuestion(browserPage, catalog, picks) {
  const expected = taughtInLessons(catalog.courses, picks.question.id);
  const labelCount = await browserPage
    .getByText("TAUGHT IN", { exact: true })
    .count();
  if (expected.length === 0) {
    check(
      labelCount === 0,
      "a question no lesson teaches renders NO TAUGHT IN row (absence rule)",
      `rendered ${labelCount} label(s) for an untaught question`,
    );
    return;
  }
  check(
    labelCount === 1,
    "the taught question renders exactly one TAUGHT IN meta row",
    `rendered ${labelCount}`,
  );
  const href = (l) =>
    `/courses/${encodeURIComponent(l.courseId)}?lesson=${encodeURIComponent(l.lessonId)}`;
  const links = browserPage.locator('.question-content a[href^="/courses/"]');
  const linkCount = await links.count();
  check(
    linkCount === expected.length,
    "every lesson teaching this question gets its own TAUGHT IN link",
    `expected ${expected.length}, rendered ${linkCount}`,
  );
  for (const lesson of expected) {
    check(
      (await browserPage
        .locator(`.question-content a[href="${href(lesson)}"]`)
        .count()) === 1,
      `TAUGHT IN link points at ${href(lesson)}`,
    );
  }
  const h1 = (await browserPage.locator(".question-content h1").innerText())
    .trim();
  check(
    h1 === picks.question.title,
    "question page renders the bank question's title",
    `rendered "${h1}", expected "${picks.question.title}"`,
  );
}

/** /paths — the path card grid must render the whole catalog, in order. */
async function assertPaths(browserPage, catalog) {
  const cards = browserPage.locator(".path-grid.paths-full .path-card");
  check(
    (await cards.count()) === catalog.paths.length,
    "path card grid renders one card per catalog path",
    `catalog ${catalog.paths.length}, rendered ${await cards.count()}`,
  );
  const titles = (
    await browserPage
      .locator(".path-grid.paths-full .path-card h2")
      .allInnerTexts()
  ).map((t) => t.trim());
  check(
    JSON.stringify(titles) ===
      JSON.stringify(catalog.paths.map((p) => p.name)),
    "path card h2 titles match the catalog, in order",
    `rendered [${titles.join(" | ")}]`,
  );
}

/** /paths/:id — the hero names the path, one stage per difficulty level
 * lists exactly the path's questions, each opening inside the path. */
async function assertPathDetail(browserPage, picks) {
  const hero = (
    await browserPage.locator(".path-detail-hero h1").innerText()
  ).trim();
  check(
    hero === picks.path.name,
    "path detail hero renders the path's name",
    `rendered "${hero}", expected "${picks.path.name}"`,
  );
  check(
    (await browserPage.locator(".path-stage").count()) === 4,
    "path detail renders one stage section per difficulty level",
    `rendered ${await browserPage.locator(".path-stage").count()}`,
  );
  const links = browserPage.locator(".path-stage-question");
  const linkCount = await links.count();
  check(
    linkCount === picks.path.questionIds.length,
    "path stages list every question of the path",
    `path carries ${picks.path.questionIds.length}, stages render ${linkCount}`,
  );
  const listed = (
    await links.evaluateAll((els) =>
      els.map((el) => new URL(el.getAttribute("href"), "http://x")),
    )
  ).map((u) => ({
    question: decodeURIComponent(u.pathname.slice("/questions/".length)),
    path: u.searchParams.get("path"),
  }));
  check(
    JSON.stringify(listed.map((l) => l.question).sort()) ===
      JSON.stringify([...picks.path.questionIds].sort()),
    "the staged questions are exactly the path's questions",
  );
  check(
    listed.every((l) => l.path === picks.path.id),
    "every stage link opens the question inside the path (?path=)",
  );
}

/** /courses — the curriculum card grid must carry an h2 per catalog course. */
async function assertCourses(browserPage, catalog) {
  const cards = browserPage.locator(".all-topic-grid .curriculum-card");
  check(
    (await cards.count()) === catalog.courses.length,
    "curriculum grid renders one card per catalog course",
    `catalog ${catalog.courses.length}, rendered ${await cards.count()}`,
  );
  const titles = (
    await browserPage
      .locator(".all-topic-grid .curriculum-card h2")
      .allInnerTexts()
  ).map((t) => t.trim());
  check(
    JSON.stringify(titles) ===
      JSON.stringify(catalog.courses.map((c) => c.title)),
    "curriculum card h2 titles match the course catalog, in order",
    `rendered [${titles.join(" | ")}]`,
  );
}

/** /courses/:id — the overview's curriculum syllabus lists every module and
 * lesson of the course, and the CTA deep-links the first unfinished lesson
 * (computed from the same wire state the component reads). */
async function assertCourseDetail(browserPage, catalog, picks) {
  const syllabus = (await browserPage.locator(".course-syllabus > h2")
    .innerText()).trim();
  check(
    syllabus === "Your curriculum",
    "course overview renders the curriculum syllabus",
    `rendered "${syllabus}"`,
  );
  check(
    (await browserPage.locator(".course-syllabus .course-module").count()) ===
      picks.course.modules.length,
    "one curriculum module section per course stage",
    `course has ${picks.course.modules.length} modules`,
  );
  const lessonLinks = browserPage.locator(
    ".course-syllabus .course-lesson-list a",
  );
  check(
    (await lessonLinks.count()) === picks.course.lessons.length,
    "the curriculum lists every lesson of the course",
    `course has ${picks.course.lessons.length} lessons`,
  );
  const h1 = (
    await browserPage.locator(".page-heading.course-heading h1").innerText()
  ).trim();
  check(
    h1 === picks.course.title,
    "course overview renders the course title",
    `rendered "${h1}", expected "${picks.course.title}"`,
  );
  const next =
    picks.course.lessons.find(
      (l) => !catalog.lessonProgress[l.id]?.completed,
    ) ?? picks.course.lessons[0];
  const startHref = await browserPage
    .locator(".course-start .button")
    .getAttribute("href");
  check(
    startHref ===
      `/courses/${encodeURIComponent(picks.course.id)}?lesson=${encodeURIComponent(next.id)}`,
    "the course CTA deep-links the first incomplete lesson",
    `rendered "${startHref}", expected lesson ${next.id}`,
  );
}

/** /courses/:id?lesson=… — the reader: the requested lesson's title, the
 * curriculum chapter nav marking it aria-current, a non-empty body, and a
 * practice section for every question the lesson teaches. */
async function assertLesson(browserPage, picks) {
  const h1 = (
    await browserPage.locator(".page-heading.course-heading h1").innerText()
  ).trim();
  check(
    h1 === picks.lesson.title,
    "lesson reader renders the deep-linked lesson's title",
    `rendered "${h1}", expected "${picks.lesson.title}"`,
  );
  const nav = browserPage.locator(
    'nav.course-chapters[aria-label="Course curriculum"]',
  );
  check(
    (await nav.count()) === 1,
    "lesson reader renders the curriculum chapter nav",
    `rendered ${await nav.count()}`,
  );
  const current = nav.locator('a[aria-current="page"]');
  check(
    (await current.count()) === 1,
    "chapter nav marks exactly one lesson aria-current=page",
    `rendered ${await current.count()}`,
  );
  const currentHref = await current.getAttribute("href");
  check(
    currentHref ===
      `/courses/${encodeURIComponent(picks.course.id)}?lesson=${encodeURIComponent(picks.lesson.id)}`,
    "aria-current points at the deep-linked lesson",
    `rendered "${currentHref}"`,
  );
  const reading = browserPage.locator(".course-article .course-reading");
  check(
    (await reading.count()) === 1 &&
      (await reading.innerText()).trim().length > 0,
    "the lesson body section renders non-empty reading content",
  );
  const practice = browserPage.locator(".course-practice .text-link");
  check(
    (await practice.count()) === picks.lesson.questionIds.length,
    "the practice section links every question the lesson teaches",
    `lesson teaches ${picks.lesson.questionIds.length}, rendered ${await practice.count()}`,
  );
}

// ---------------------------------------------------------------------------
// Orchestration
// ---------------------------------------------------------------------------

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const log = [];
  let serverProcess = null;
  let tmpDir = makeTempDir();
  let latePhase = false; // once the browser is up, the dir aids debugging
  let browserProcess = null;

  const cleanup = (keep = false) => {
    if (browserProcess) browserProcess.close().catch(() => {});
    if (serverProcess && serverProcess.exitCode === null)
      serverProcess.kill("SIGTERM");
    if (!keep && tmpDir) {
      try {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      } catch {
        /* best effort */
      }
    }
  };
  process.on("SIGINT", () => process.exit(130));
  process.on("SIGTERM", () => process.exit(143));
  process.on("exit", () => {
    if (serverProcess && serverProcess.exitCode === null)
      serverProcess.kill("SIGKILL");
  });

  try {
    const { chromium } = await loadPlaywright();
    requireFile(
      path.join(repoRoot, "go.mod"),
      "go.mod (run the script from a repo checkout)",
    );
    const webDist = path.join(repoRoot, "web", "dist");
    requireFile(
      path.join(webDist, "index.html"),
      "web/dist/index.html",
      "the rendered smoke check serves the built frontend — run: npm --prefix web run build",
    );
    const executable = resolveChromiumExecutable(chromium);

    const build = await buildServer(tmpDir);
    log.push(
      `built server in ${build.seconds}s (${path.basename(build.binary)})`,
    );
    const booted = await bootServer(build.binary, tmpDir);
    serverProcess = booted.proc;
    base = booted.base;
    log.push(
      `server up on ${base} (database ${path.join(tmpDir, "smoke.db")})`,
    );

    latePhase = true;
    browserProcess = await chromium
      .launch({ executablePath: executable, headless: true })
      .catch((error) => {
        fail(
          "setup",
          "launch",
          "Chromium failed to launch",
          String(error?.message || error),
        );
      });
    const browserPage = await browserProcess.newPage({
      viewport: { width: 1280, height: 900 },
    });
    attachDiagnostics(browserPage);

    const seeded = await seedWorkspace(browserPage.context().request, base);
    // Fixtures and routes come from the seeded catalog itself: the bank ids
    // are stable, and a missing fixture is a loud setup failure, not a
    // silently weaker gate.
    const picks = pickCatalogFixtures(seeded.catalog);
    const routes = [...STATIC_ROUTES, ...catalogRoutes(picks)];
    log.push(
      `teaching fixtures: question ${picks.question.id}, path ${picks.path.id}, course ${picks.course.id}, lesson ${picks.lesson.id}`,
    );
    if (args.shots) fs.mkdirSync(args.shots, { recursive: true });

    const bandColors = {};
    for (const theme of THEMES) {
      // Land on the origin once (localStorage is inaccessible on about:blank),
      // store the theme, then tour the routes: every navigation boots the app
      // fresh and initTheme applies the stored theme itself — the real path,
      // not a document attribute forced from the test.
      await browserPage.goto(`${base}/`, { waitUntil: "networkidle" });
      await browserPage.evaluate(
        (t) => localStorage.setItem("understack_theme", t),
        theme,
      );
      for (const route of routes) {
        await inContext(theme, route.path, () => openPage(browserPage, route));
        await checkThemeApplied(browserPage, theme);
        await checkNoNegativeScoreChip(browserPage);
        if (route.name === "overview") await assertOverview(browserPage);
        if (route.name === "library")
          await assertLibrary(browserPage, bandColors, theme);
        if (route.name === "review") await assertReview(browserPage);
        if (route.name === "history") await assertHistory(browserPage, seeded);
        if (route.name === "progress") await assertProgress(browserPage);
        if (route.name === "settings") await assertSettings(browserPage);
        if (route.name === "question")
          await assertQuestion(browserPage, seeded.catalog, picks);
        if (route.name === "paths") await assertPaths(browserPage, seeded.catalog);
        if (route.name === "pathDetail") await assertPathDetail(browserPage, picks);
        if (route.name === "courses")
          await assertCourses(browserPage, seeded.catalog);
        if (route.name === "courseDetail")
          await assertCourseDetail(browserPage, seeded.catalog, picks);
        if (route.name === "lesson") await assertLesson(browserPage, picks);
        await checkCleanConsole();
        if (args.shots) {
          await browserPage.screenshot({
            path: path.join(args.shots, `${route.name}-${theme}.png`),
            fullPage: true,
          });
        }
        log.push(`pass ${theme.padEnd(5)} ${route.path}`);
      }
    }

    // The off-token verdict needs both themes; collected per matrix so the
    // wide and narrow layouts are each proven token-driven on their own.
    checkBandIsTokenDriven(bandColors, "wide");

    // ---- the narrow pass: same server, same page objects, phone viewport ----
    await browserPage.setViewportSize(NARROW_VIEWPORT);
    const narrowBandColors = {};
    for (const theme of THEMES) {
      // Same theme path as the wide tour: store the preference at the origin,
      // let every navigation boot fresh and apply it via initTheme.
      await browserPage.goto(`${base}/`, { waitUntil: "networkidle" });
      await browserPage.evaluate(
        (t) => localStorage.setItem("understack_theme", t),
        theme,
      );
      for (const route of routes.filter((r) =>
        NARROW_ROUTES.includes(r.name),
      )) {
        await inContext(theme, route.path, () => openPage(browserPage, route));
        await checkThemeApplied(browserPage, theme);
        await checkNoNegativeScoreChip(browserPage);
        if (route.name === "overview") await assertOverview(browserPage);
        if (route.name === "library")
          await assertLibrary(browserPage, narrowBandColors, theme);
        if (route.name === "review") await assertReview(browserPage);
        if (route.name === "history") await assertHistory(browserPage, seeded);
        if (route.name === "question")
          await assertQuestion(browserPage, seeded.catalog, picks);
        if (route.name === "lesson") await assertLesson(browserPage, picks);
        await checkNoHorizontalOverflow(browserPage);
        await checkCleanConsole();
        if (args.shots) {
          await browserPage.screenshot({
            path: path.join(args.shots, `${route.name}-narrow-${theme}.png`),
            fullPage: true,
          });
        }
        log.push(`narrow ${theme.padEnd(5)} ${route.path}`);
      }
    }
    checkBandIsTokenDriven(narrowBandColors, "narrow");

    await browserProcess.close();
    cleanup();
    console.log(
      `\nUI smoke PASSED — ${
        THEMES.length * routes.length + THEMES.length * NARROW_ROUTES.length
      } page/theme renders (${
        THEMES.length * routes.length
      } wide @ 1280×900 + ${
        THEMES.length * NARROW_ROUTES.length
      } narrow @ 390×844)`,
    );
    for (const line of log) console.log(`  ${line}`);
    if (args.shots) console.log(`screenshots: ${args.shots}`);
  } catch (error) {
    // Assertions exit directly; anything reaching here is an unexpected tool
    // failure — report it with context, keep the scratch dir for debugging
    // (setup-phase failures cleaned their own useless dir).
    cleanup(latePhase);
    fail(
      current.theme,
      current.page,
      "unexpected failure",
      String(error?.stack || error),
    );
  }
}

main();

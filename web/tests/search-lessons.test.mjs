// Lessons as a search tier (wave-14).
//
// Two layers, mirroring how the notes tier is covered:
//   1. PURE MODEL tests of searchLessons + the extended mergeResults: which
//      field matched (title > summary), case-insensitivity, the cap,
//      snippet windowing, and tolerance of null/missing course fields.
//   2. One COMPOSITION render of SearchModal inside the real WorkspaceProvider
//      (stubbed /api/bootstrap transport, real MemoryRouter, real input event)
//      proving what the model tests cannot: the LESSONS group renders BETWEEN
//      the question rows and YOUR NOTES, rows are native buttons, and a click
//      lands on the /courses/<id>?lesson=<id> deep link.
// Not claimed here: pixel layout, real scrolling, or the HTTP server itself.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import {
  click,
  fakeBootstrap,
  renderInRouter,
  serveBootstrap,
  typeInto,
} from "./helpers/dom-harness.mjs";
import {
  mergeResults,
  searchLessons,
  MAX_LESSON_RESULTS,
} from "../src/features/search/model.ts";

const { useLocation } = await import("react-router-dom");
const { SearchModal } = await import("../src/features/search/SearchModal.tsx");
const { WorkspaceProvider } = await import(
  "../src/features/workspace/WorkspaceProvider.tsx"
);

// --- fixtures (shapes per entities/curriculum/model.ts) ----------------------

const lesson = (over = {}) => ({
  id: "l-1",
  title: "A quiet lesson",
  summary: "plain summary",
  moduleId: "m-1",
  kind: "concept",
  objectives: [],
  minutes: 10,
  questionIds: [],
  ...over,
});

const module = (over = {}) => ({
  id: "m-1",
  title: "Module one",
  description: "",
  level: "core",
  ...over,
});

const course = (over = {}) => ({
  id: "c-os",
  topic: "t-os",
  title: "Operating systems",
  description: "",
  prerequisites: [],
  outcomes: [],
  modules: [module()],
  lessons: [],
  ...over,
});

// --- pure model: searchLessons ------------------------------------------------

test("empty query matches no lessons", () => {
  assert.deepEqual(searchLessons([course()], ""), []);
});

test("whitespace-only query matches no lessons", () => {
  assert.deepEqual(searchLessons([course()], "   "), []);
});

test("no match returns an empty list", () => {
  assert.deepEqual(searchLessons([course()], "quantum"), []);
});

test("a title match returns courseId, lessonId and title", () => {
  const [hit] = searchLessons(
    [course({ lessons: [lesson({ title: "Context switching" })] })],
    "context switching",
  );
  assert.equal(hit.courseId, "c-os");
  assert.equal(hit.lessonId, "l-1");
  assert.equal(hit.title, "Context switching");
});

test("a summary-only match still finds the lesson", () => {
  const [hit] = searchLessons(
    [course({ lessons: [lesson({ summary: "Thrashing is death by paging." })] })],
    "thrashing",
  );
  assert.equal(hit.lessonId, "l-1");
  // The summary is the matching field, so it donates the snippet.
  assert.ok(hit.snippet.includes("Thrashing"));
  assert.ok(!hit.snippet.includes("A quiet lesson"));
});

test("a summary-only match finds the lesson", () => {
  // Summaries, not bodies: the bootstrap omits reading bodies
  // (courseView(course, false)), so the tier searches what the wire carries.
  const [hit] = searchLessons(
    [
      course({
        lessons: [
          lesson({
            summary: "A context switch saves the register file, then restores it.",
          }),
        ],
      }),
    ],
    "register file",
  );
  assert.equal(hit.lessonId, "l-1");
  assert.ok(hit.snippet.includes("register file"));
});

test("a body-only phrase matches nothing — bodies are not on the wire", () => {
  const hits = searchLessons(
    [
      course({
        lessons: [
          lesson({
            title: "Context switching",
            summary: "Threads share memory; the kernel schedules them.",
            body: "A context switch saves the register file, then restores it.",
          }),
        ],
      }),
    ],
    "register file",
  );
  assert.equal(hits.length, 0, "body is deliberately absent from bootstrap");
});

test("matching is case-insensitive and the snippet keeps the original casing", () => {
  const [hit] = searchLessons(
    [course({ lessons: [lesson({ title: "Context Switching" })] })],
    "cOnTeXt",
  );
  assert.equal(hit.lessonId, "l-1");
  assert.ok(hit.snippet.includes("Context Switching"));
});

test("title outranks summary for the snippet", () => {
  const [hit] = searchLessons(
    [
      course({
        lessons: [
          lesson({
            title: "Paging deep dive",
            summary: "Paging is the core mechanism.",
          }),
        ],
      }),
    ],
    "paging",
  );
  assert.ok(hit.snippet.startsWith("Paging deep dive"));
});

test("results are capped at MAX_LESSON_RESULTS in catalog order", () => {
  assert.equal(MAX_LESSON_RESULTS, 3);
  const many = [1, 2, 3, 4].map((i) =>
    course({ id: "c-" + i, lessons: [lesson({ id: "l-" + i, title: "context " + i })] }),
  );
  const hits = searchLessons(many, "context");
  assert.equal(hits.length, 3);
  assert.deepEqual(
    hits.map((h) => h.lessonId),
    ["l-1", "l-2", "l-3"],
  );
});

test("the snippet window contains the match in a long summary", () => {
  // 90 chars of prefix, the match, 204 chars of tail = 300 chars total.
  const summary = "x".repeat(90) + "NEEDLE" + "y".repeat(204);
  const [hit] = searchLessons(
    [course({ lessons: [lesson({ summary })] })],
    "needle",
  );
  // Same windowing contract as notes: "…" + 120 windowed chars + "…".
  assert.equal(hit.snippet.length, 122);
  assert.ok(hit.snippet.startsWith("…") && hit.snippet.endsWith("…"));
  assert.ok(hit.snippet.includes("NEEDLE"));
});

test("a short matching summary is shown whole", () => {
  const summary = "Registers are fast.";
  const [hit] = searchLessons(
    [course({ lessons: [lesson({ summary })] })],
    "registers",
  );
  assert.equal(hit.snippet, summary);
});

test("a match longer than the window survives windowing whole", () => {
  const match = "Z".repeat(100);
  const summary = "x".repeat(200) + match + "tail";
  const [hit] = searchLessons(
    [course({ lessons: [lesson({ summary })] })],
    match.toLowerCase(),
  );
  assert.ok(hit.snippet.includes(match));
});

test("null and undefined course/lesson fields are tolerated", () => {
  const lessons = [
    null,
    undefined,
    lesson({ id: "l-real", title: "Scheduling", summary: "The scheduler picks the next thread." }),
    lesson({ id: "l-null-summary", title: "Interrupts", summary: null }),
  ];
  const [hit] = searchLessons([null, undefined, course({ lessons })], "scheduling");
  assert.equal(hit.lessonId, "l-real");
  assert.ok(hit.snippet.includes("Scheduling"));
  // A missing module id degrades the module name to "" without throwing.
  const [orphan] = searchLessons(
    [course({ lessons: [lesson({ title: "Pipes", moduleId: "m-ghost" })] })],
    "pipes",
  );
  assert.equal(orphan.module, "");
  assert.equal(orphan.lessonId, "l-1");
});

test("a lesson whose title is null matches on summary and returns an empty title", () => {
  const [hit] = searchLessons(
    [course({ lessons: [lesson({ title: null, summary: "Deadlock in four acts." })] })],
    "deadlock",
  );
  assert.equal(hit.title, "");
  assert.ok(hit.snippet.includes("Deadlock"));
});

// --- pure model: the extended merge -------------------------------------------

test("mergeResults caps each tier and passes questions through unchanged", () => {
  const questions = ["a", "b", "c"].map((id) => ({ id }));
  const notes = Array.from({ length: 7 }, (_, i) => ({
    questionId: "q-" + i,
    snippet: "s" + i,
  }));
  const lessons = Array.from({ length: 5 }, (_, i) => ({
    courseId: "c-" + i,
    lessonId: "l-" + i,
    title: "t" + i,
    module: "m" + i,
    snippet: "s" + i,
  }));
  const merged = mergeResults(questions, notes, lessons);
  assert.deepEqual(merged.questions, questions);
  assert.equal(merged.notes.length, 5); // the notes cap stays MAX_NOTE_RESULTS
  assert.equal(merged.lessons.length, 3);
  assert.deepEqual(merged.lessons, lessons.slice(0, 3));
});

test("mergeResults defaults lessons to an empty tier for two-argument callers", () => {
  const merged = mergeResults([{ id: "q-1" }], []);
  assert.deepEqual(merged.lessons, []);
});

// --- composition: the modal ---------------------------------------------------

const USER = {
  id: 1,
  name: "S",
  email: "s@x.io",
  goal: 3,
  timezone: "UTC",
  reviewPace: 10,
};

function bootstrap() {
  return fakeBootstrap({
    user: USER,
    topics: [
      { id: "t-go", name: "Go", short: "Go", description: "", color: "#000", category: "languages" },
    ],
    questions: [
      {
        id: "q-switch",
        topic: "t-go",
        title: "Context switch cost",
        difficulty: "Intermediate",
        format: "code",
        minutes: 10,
        tags: ["scheduling"],
        language: "go",
      },
    ],
    notes: {
      "q-switch": {
        body: "my private note about context switch overhead",
        updatedAt: "2026-01-01T00:00:00Z",
      },
    },
    courses: [
      course({
        id: "c-os",
        lessons: [
          lesson({
            id: "l-context",
            title: "Context switching",
            summary: "From timers to registers.",
            moduleId: "m-1",
            body: "What the kernel saves during a context switch.",
          }),
        ],
      }),
    ],
  });
}

let closeCalls = 0;

async function openSearchModal() {
  // A sibling probe under the same MemoryRouter observes where the modal's
  // rows navigate; close() only counts calls (the modal stays mounted).
  const probe = createElement(function LocationProbe() {
    const loc = useLocation();
    return createElement("div", { "data-path": loc.pathname + loc.search });
  });
  const view = await renderInRouter(
    createElement(
      WorkspaceProvider,
      null,
      createElement(SearchModal, { close: () => closeCalls++ }),
      probe,
    ),
  );
  const input = view.container.querySelector("input");
  assert.ok(input, "the search input rendered");
  return { ...view, input };
}

test("LESSONS render between question rows and YOUR NOTES, rows are native buttons", async () => {
  serveBootstrap(bootstrap());
  const { container, unmount } = await openSearchModal();
  try {
    await typeInto(container.querySelector("input"), "context");
    const results = container.querySelector(".global-results");
    const children = [...results.children];
    const questionRow = children.findIndex((el) =>
      el.textContent.includes("Context switch cost"),
    );
    const lessonsLabel = children.findIndex((el) => el.textContent === "LESSONS");
    const lessonRow = children.findIndex(
      (el) =>
        el.tagName === "BUTTON" && el.textContent.includes("Context switching"),
    );
    const notesLabel = children.findIndex((el) => el.textContent === "YOUR NOTES");
    assert.ok(questionRow >= 0, "a question row rendered");
    assert.ok(lessonsLabel > questionRow, "LESSONS label comes after the question rows");
    assert.ok(lessonRow > lessonsLabel, "the lesson row renders under the LESSONS label");
    assert.ok(notesLabel > lessonRow, "YOUR NOTES comes after the lesson row");
    // Row anatomy: title, muted module name, snippet — all in one native
    // button. The query "context" matches the lesson title, and title
    // outranks body for the snippet, so the excerpt shown is the title.
    assert.match(children[lessonRow].textContent, /Module one · Context switching/);
  } finally {
    await unmount();
  }
});

test("clicking a lesson row closes the modal and navigates to the lesson deep link", async () => {
  serveBootstrap(bootstrap());
  const { container, unmount } = await openSearchModal();
  try {
    await typeInto(container.querySelector("input"), "context");
    const lessonRow = [...container.querySelector(".global-results").children].find(
      (el) => el.tagName === "BUTTON" && el.textContent.includes("Context switching"),
    );
    assert.ok(lessonRow, "the lesson row rendered as a native button");
    const before = closeCalls;
    await click(lessonRow);
    assert.ok(closeCalls > before, "close() was called on click");
    const probe = container.querySelector("[data-path]");
    assert.ok(probe, "the location probe rendered");
    assert.equal(
      probe.getAttribute("data-path"),
      "/courses/c-os?lesson=l-context",
      "the deep link matches the CoursesPage lesson URL shape",
    );
  } finally {
    await unmount();
  }
});

test("an empty query shows no LESSONS group", async () => {
  serveBootstrap(bootstrap());
  const { container, unmount } = await openSearchModal();
  try {
    await typeInto(container.querySelector("input"), "   ");
    const labels = [...container.querySelectorAll(".search-section-label")].map(
      (el) => el.textContent,
    );
    assert.ok(
      !labels.includes("LESSONS"),
      `no LESSONS group for a whitespace query (labels: ${JSON.stringify(labels)})`,
    );
    // A whitespace query is truthy in the component's logic, so the header
    // shows the (zero) question count under the relabeled, unambiguous name.
    assert.equal(labels[0], "0 QUESTION MATCHES");
    assert.equal(container.querySelectorAll(".lucide-book-open").length, 0);
  } finally {
    await unmount();
  }
});

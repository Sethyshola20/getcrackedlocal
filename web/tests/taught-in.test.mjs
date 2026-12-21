// "Taught in" cross-link: a failed question points back at the lesson that
// teaches it. Three layers, weakest to strongest:
//   1. the pure model (features/practice/lessonFor.ts) over synthetic
//      courses — index shape, 1-based lesson position, the first-in-catalog
//      dedupe rule, and the miss case;
//   2. the deep-link contract: hrefs are built with the REAL lessonUrl from
//      features/courses/links.ts, asserted both in isolation and on the
//      rendered DOM (the URL shape lives in one place — links.ts is
//      read-only, these tests only read it);
//   3. a DOM smoke render of the REAL QuestionPage under the REAL
//      WorkspaceProvider + OverlayProvider: the TAUGHT IN meta row (present,
//      single, same-tab) and the failed-assessment revisit action. Only the
//      fetch transport is stubbed — same seam as dom-harness — and the
//      failed state is reached through a real click on the submit button.
//
// NOT proven here: painting/layout (happy-dom has no pixels), CodeMirror
// (the fixtures use a choice-format question so the lazy code workspace
// never mounts), and router navigation beyond the href attribute.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
// Importing the harness first installs the esbuild/tsx load hook and the
// happy-dom globals the React render below depends on.
import { click, fakeBootstrap } from "./helpers/dom-harness.mjs";

const { lessonFor, lessonIndex } = await import(
  "../src/features/practice/lessonFor"
);
const { lessonUrl } = await import("../src/features/courses/links");
const { QuestionPage } = await import("../src/features/practice/QuestionPage.tsx");
const { WorkspaceProvider } = await import(
  "../src/features/workspace/WorkspaceProvider.tsx"
);
const { OverlayProvider } = await import("../src/shared/state/OverlayProvider.tsx");
const { MemoryRouter, Route, Routes } = await import("react-router-dom");
const { act } = await import("react");
const { createRoot } = await import("react-dom/client");

// --- fixtures ---------------------------------------------------------------

const TOPIC = {
  id: "t-go",
  name: "Go",
  short: "Go",
  description: "",
  color: "#000",
  category: "languages",
};

const QUESTION = {
  id: "q-chan",
  topic: "t-go",
  title: "Why does this goroutine leak?",
  difficulty: "Intermediate",
  format: "choice",
  minutes: 4,
  tags: ["channels"],
  prompt: "Pick the root cause.",
  options: ["Unbuffered channel, no reader", "Nothing — it exits"],
};

const LESSON_GO_1 = {
  id: "lesson-go-1",
  title: "Channels from scratch",
  summary: "",
  moduleId: "m-go-1",
  kind: "concept",
  objectives: [],
  minutes: 12,
  questionIds: ["q-other"],
};
const LESSON_GO_2 = {
  id: "lesson-go-2",
  title: "Cancellation and close",
  summary: "",
  moduleId: "m-go-1",
  kind: "workshop",
  objectives: [],
  minutes: 15,
  questionIds: ["q-chan"],
};
const COURSES = [
  {
    id: "go",
    topic: "t-go",
    title: "Go: concurrency with backpressure",
    description: "",
    prerequisites: [],
    outcomes: [],
    modules: [{ id: "m-go-1", title: "Channels", description: "", level: "Foundation" }],
    lessons: [LESSON_GO_1, LESSON_GO_2],
  },
  {
    id: "cpp",
    topic: "t-cpp",
    title: "C++: memory you can reason about",
    description: "",
    prerequisites: [],
    outcomes: [],
    modules: [{ id: "m-cpp-1", title: "Ownership", description: "", level: "Foundation" }],
    lessons: [
      {
        id: "lesson-cpp-1",
        title: "RAII, later in the catalog",
        summary: "",
        moduleId: "m-cpp-1",
        kind: "concept",
        objectives: [],
        minutes: 20,
        questionIds: ["q-chan"], // same question, a LATER course
      },
    ],
  },
];

const FAILED = {
  attemptId: 7,
  score: 65,
  autoGraded: true,
  solution: "The channel is unbuffered and nobody receives.",
  rubric: [],
  correct: [0],
  expected: "Unbuffered channel, no reader",
  followUp: "Re-read the blocking-send section, then retry.",
  references: [],
};
const PASSED = { ...FAILED, score: 95 };

// --- harness glue -----------------------------------------------------------

// URL-dispatching transport seam (dom-harness's fetch stub is bootstrap-only,
// and each test file is its own node process, so reassigning fetch here is
// contained). Every unstubbed URL throws: the page must never silently
// render against a wrong payload.
function serveRoutes(routes) {
  globalThis.fetch = async (input) => {
    const path = String(input).replace(/^https?:\/\/[^/]+/, "").split("?")[0];
    if (!(path in routes)) throw new Error("unstubbed fetch: " + path);
    return new Response(JSON.stringify(routes[path]), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  };
}

// Same discipline as dom-harness's renderInRouter (createRoot + act, crash on
// uncaught error) with one difference: MemoryRouter is mounted HERE with
// initialEntries so the page's useParams("id") resolves — the shared helper
// pins the router at "/" and QuestionPage is routed at /questions/:id.
async function renderQuestionPage(routes, questionId) {
  serveRoutes(routes);
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container, {
    onUncaughtError(error) {
      throw error;
    },
  });
  await act(async () => {
    root.render(
      createElement(
        MemoryRouter,
        { initialEntries: ["/questions/" + questionId] },
        createElement(
          WorkspaceProvider,
          null,
          createElement(
            OverlayProvider,
            null,
            createElement(
              Routes,
              null,
              createElement(Route, {
                path: "/questions/:id",
                element: createElement(QuestionPage),
              }),
            ),
          ),
        ),
      ),
    );
  });
  return {
    container,
    unmount: async () => {
      await act(async () => root.unmount());
      container.remove();
    },
  };
}

// Poll until `selector` matches, letting effects and fetch promises flush
// between attempts; the last seen error is rethrown on timeout.
async function waitFor(container, selector, label) {
  let last = new Error("timed out waiting for " + label);
  for (let i = 0; i < 200; i++) {
    const el = container.querySelector(selector);
    if (el) return el;
    last = new Error("timed out waiting for " + label);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
    });
  }
  throw last;
}

const bootstrapFor = (overrides = {}) =>
  fakeBootstrap({
    topics: [TOPIC],
    questions: [QUESTION],
    courses: COURSES,
    ...overrides,
  });

// --- 1. the pure model -------------------------------------------------------

test("lessonIndex maps every question of every lesson, with a 1-based lesson position", () => {
  const index = lessonIndex(COURSES);
  assert.deepEqual(index["q-chan"], {
    courseId: "go",
    lessonId: "lesson-go-2",
    lessonTitle: "Cancellation and close",
    courseTitle: "Go: concurrency with backpressure",
    lessonIndex: 2, // second lesson of its course, not 0-based
  });
  // A question taught only by the second course's FIRST lesson:
  const laterOnly = lessonIndex([
    {
      ...COURSES[1],
      lessons: [
        { ...COURSES[1].lessons[0], questionIds: ["q-solo"] },
      ],
    },
  ]);
  assert.equal(laterOnly["q-solo"].courseId, "cpp");
  assert.equal(laterOnly["q-solo"].lessonIndex, 1);
  assert.equal(laterOnly["q-solo"].courseTitle, "C++: memory you can reason about");
});

test("a question taught by several lessons keeps only the first in catalog order", () => {
  // Across courses: q-chan lives in go/lesson-2 AND cpp/lesson-1 — go wins.
  const index = lessonIndex(COURSES);
  assert.equal(index["q-chan"].courseId, "go");
  assert.deepEqual(
    Object.keys(index).sort(),
    ["q-chan", "q-other"],
    "one entry per distinct question — q-chan appears in two lessons, indexed once",
  );

  // Within one course: two lessons of the SAME course list the question —
  // the earlier lesson wins.
  const sameCourse = lessonIndex([
    {
      ...COURSES[0],
      lessons: [
        { ...LESSON_GO_1, questionIds: ["q-chan"] },
        LESSON_GO_2, // also lists q-chan
      ],
    },
  ]);
  assert.equal(sameCourse["q-chan"].lessonId, "lesson-go-1");
  assert.equal(sameCourse["q-chan"].lessonIndex, 1);
});

test("a question referenced by no lesson is absent from the index", () => {
  const index = lessonIndex([
    { ...COURSES[0], lessons: [LESSON_GO_1] }, // only references q-other
  ]);
  assert.ok(!("q-chan" in index));
  assert.equal(lessonFor(index, "q-chan"), undefined);
});

test("lessonFor resolves the exact index entry on hit and undefined on miss", () => {
  const index = lessonIndex(COURSES);
  assert.deepEqual(lessonFor(index, "q-chan"), index["q-chan"]);
  assert.equal(lessonFor(index, "q-ghost"), undefined);
});

// --- 2. the deep-link contract ----------------------------------------------

test("hrefs match the shared lessonUrl shape, escaping ids like the one home does", () => {
  assert.equal(
    lessonUrl("go", "lesson-go-2"),
    "/courses/go?lesson=lesson-go-2",
  );
  assert.equal(
    lessonUrl("a course", "a/lesson?id=1"),
    "/courses/a%20course?lesson=a%2Flesson%3Fid%3D1",
  );
});

// --- 3. DOM smoke of the real page -------------------------------------------

test("the meta area shows exactly one same-tab TAUGHT IN link for a taught question", async () => {
  const { container, unmount } = await renderQuestionPage(
    {
      "/api/bootstrap": bootstrapFor(),
      "/api/questions/q-chan": QUESTION,
    },
    "q-chan",
  );
  try {
    await waitFor(container, ".question-meta", "the question meta row");
    const href = lessonUrl("go", "lesson-go-2"); // real builder, not a literal
    const taught = [...container.querySelectorAll("a")].filter(
      (a) => a.getAttribute("href") === href,
    );
    assert.equal(taught.length, 1, "dedupe: one pointer, not a bibliography");
    assert.match(taught[0].textContent, /TAUGHT IN/);
    assert.match(taught[0].textContent, /Go: concurrency with backpressure/);
    assert.match(taught[0].textContent, /Cancellation and close/);
    assert.equal(taught[0].getAttribute("target"), null, "same-tab navigation");
    // The eyebrow sits in the meta area, before the title it describes.
    const meta = container.querySelector(".question-meta");
    assert.ok(
      meta.compareDocumentPosition(taught[0]) &
        Node.DOCUMENT_POSITION_FOLLOWING,
      "the TAUGHT IN row renders inside/after the meta row, before the h1",
    );
  } finally {
    await unmount();
  }
});

test("a question no lesson teaches renders no TAUGHT IN row at all", async () => {
  const { container, unmount } = await renderQuestionPage(
    {
      "/api/bootstrap": bootstrapFor({ courses: [] }),
      "/api/questions/q-chan": QUESTION,
    },
    "q-chan",
  );
  try {
    await waitFor(container, ".question-meta", "the question meta row");
    assert.ok(container.querySelector("h1"), "the page still renders");
    assert.equal(
      [...container.querySelectorAll("a")].filter((a) =>
        a.getAttribute("href")?.startsWith("/courses/"),
      ).length,
      0,
      "no lesson deep link anywhere on the page",
    );
    assert.doesNotMatch(container.textContent, /TAUGHT IN/);
  } finally {
    await unmount();
  }
});

test("after a FAILED assessment the feedback panel offers the lesson revisit", async () => {
  const { container, unmount } = await renderQuestionPage(
    {
      "/api/bootstrap": bootstrapFor(),
      "/api/questions/q-chan": QUESTION,
      "/api/questions/q-chan/attempt": FAILED,
    },
    "q-chan",
  );
  try {
    await waitFor(container, ".question-meta", "the question meta row");
    const submit = [...container.querySelectorAll("button")].find((b) =>
      /Check my answer/.test(b.textContent),
    );
    assert.ok(submit, "the choice-format submit button is rendered");
    await click(submit);
    const panel = await waitFor(container, ".feedback-panel", "the feedback panel");
    assert.match(panel.textContent, /A good place to go deeper/, "failed heading");
    // The existing follow-up block is untouched and still first.
    assert.match(panel.textContent, /One layer deeper/);
    assert.match(panel.textContent, /Re-read the blocking-send section, then retry\./);
    const revisit = [...container.querySelectorAll("a")].find((a) =>
      /Revisit the lesson/.test(a.textContent),
    );
    assert.ok(revisit, "the quiet revisit action is present");
    assert.equal(revisit.getAttribute("href"), lessonUrl("go", "lesson-go-2"));
    assert.match(revisit.textContent, /Cancellation and close/);
  } finally {
    await unmount();
  }
});

test("a PASSING assessment (score ≥ 80) shows no revisit action", async () => {
  const { container, unmount } = await renderQuestionPage(
    {
      "/api/bootstrap": bootstrapFor(),
      "/api/questions/q-chan": QUESTION,
      "/api/questions/q-chan/attempt": PASSED,
    },
    "q-chan",
  );
  try {
    await waitFor(container, ".question-meta", "the question meta row");
    const submit = [...container.querySelectorAll("button")].find((b) =>
      /Check my answer/.test(b.textContent),
    );
    await click(submit);
    await waitFor(container, ".feedback-panel", "the feedback panel");
    assert.match(container.textContent, /That’s a solid understanding/);
    assert.equal(
      [...container.querySelectorAll("a")].filter((a) =>
        /Revisit the lesson/.test(a.textContent),
      ).length,
      0,
      "no revisit action after a passed assessment",
    );
  } finally {
    await unmount();
  }
});

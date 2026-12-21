import { test } from "node:test";
import assert from "node:assert/strict";
import {
  noteOnlyExcerpts,
  selectQuestions,
} from "../src/features/library/model.ts";

const now = Date.parse("2026-11-08T12:00:00Z");
const question = (id, title, tags, topic) => ({
  id,
  topic,
  title,
  tags,
  difficulty: "Foundation",
  format: "choice",
});
const note = (body) => ({ body, updatedAt: "2026-01-01T00:00:00Z" });

const questions = [
  question("borrow", "Borrowed time", ["Ownership"], "rust"),
  question("queue", "Queue cancellation", ["Concurrency"], "go"),
  question("raft", "A stale leader", ["Consensus"], "distributed"),
];
const topics = [
  { id: "rust", name: "Rust" },
  { id: "go", name: "Go" },
  { id: "distributed", name: "Distributed systems" },
];
const notes = {
  // Only place "lifetimes" appears: a note-only match for "borrow".
  borrow: note("Revisit how lifetimes outlive the borrowed slice."),
  // Note exists but its body never matches "quantum" anywhere.
  queue: note("Cancellation semantics differ across runtimes."),
};
const ids = (qs) => qs.map((q) => q.id);

test("search matches via note body when notes are provided", () => {
  assert.deepEqual(
    ids(
      selectQuestions(
        questions,
        topics,
        {},
        { search: "lifetimes" },
        now,
        notes,
      ),
    ),
    ["borrow"],
  );
});

test("a note that does not contain the term excludes its question", () => {
  assert.deepEqual(
    ids(selectQuestions(questions, topics, {}, { search: "quantum" }, now, notes)),
    [],
  );
});

test("a question with no note at all behaves exactly as before", () => {
  // "raft" has no note entry: a term that only its note could carry must
  // still exclude it, and it must never throw on the missing entry.
  assert.deepEqual(
    ids(
      selectQuestions(
        questions,
        topics,
        {},
        { search: "Consensus" },
        now,
        notes,
      ),
    ),
    ["raft"],
  );
  assert.deepEqual(
    ids(selectQuestions(questions, topics, {}, { search: "quorum" }, now, notes)),
    [],
  );
});

test("without the notes param a note-only match returns nothing", () => {
  // "lifetimes" lives only in borrow's note body: the legacy five-arg call
  // must behave byte-identically and exclude it.
  assert.deepEqual(
    ids(selectQuestions(questions, topics, {}, { search: "lifetimes" }, now)),
    [],
  );
});

test("note matching is case-insensitive in the query and the body", () => {
  assert.deepEqual(
    ids(
      selectQuestions(questions, topics, {}, { search: "LIFETIMES" }, now, notes),
    ),
    ["borrow"],
  );
  assert.deepEqual(
    ids(
      selectQuestions(
        questions,
        topics,
        {},
        { search: "ReViSiT" },
        now,
        { raft: note("Revisit quorum leases after a leader change.") },
      ),
    ),
    ["raft"],
  );
});

test("an empty search never matches through notes", () => {
  // No notes param: same result set.
  const legacy = selectQuestions(questions, topics, {}, {}, now);
  // Notes provided: empty search adds nothing the empty haystack would not.
  const withNotes = selectQuestions(questions, topics, {}, {}, now, notes);
  assert.deepEqual(ids(legacy), ids(withNotes));
  assert.deepEqual(noteOnlyExcerpts(questions, topics, "", notes), {});
});

test("noteOnlyExcerpts marks only note-only matches, with a windowed excerpt", () => {
  // "borrow" matches its note, "raft" matches its title: only "borrow" gets
  // an excerpt — a title hit needs no chip to explain itself.
  const excerpts = noteOnlyExcerpts(questions, topics, "lifetimes", notes);
  assert.deepEqual(Object.keys(excerpts), ["borrow"]);
  assert.ok(excerpts.borrow.includes("lifetimes"));
  const titleHit = noteOnlyExcerpts(questions, topics, "raft", notes);
  assert.deepEqual(titleHit, {});
});

test("a short note body is shown whole, a long one windowed on the match", () => {
  const [short] = Object.values(
    noteOnlyExcerpts(questions, topics, "Revisit", {
      raft: note("Revisit quorum leases."),
    }),
  );
  assert.equal(short, "Revisit quorum leases.");
  const body = "x".repeat(70) + "NEEDLE" + "y".repeat(150);
  const [windowed] = Object.values(
    noteOnlyExcerpts(questions, topics, "needle", { raft: note(body) }),
  );
  // "…" + 100 windowed chars + "…" — centered on the match, match kept whole.
  assert.equal(windowed.length, 102);
  assert.ok(windowed.startsWith("…") && windowed.endsWith("…"));
  assert.ok(windowed.includes("NEEDLE"));
});

test("a malformed note entry never breaks the library search", () => {
  // A null entry is no note at all: it must neither throw nor fabricate a
  // match, while a real note beside it still matches normally.
  assert.deepEqual(
    ids(
      selectQuestions(
        questions,
        topics,
        {},
        { search: "lifetimes" },
        now,
        {
          borrow: note("Revisit how lifetimes outlive the borrowed slice."),
          ghost: null,
        },
      ),
    ),
    ["borrow"],
  );
  // The same null entry under a note-only query excludes its question.
  assert.deepEqual(
    ids(
      selectQuestions(questions, topics, {}, { search: "quorum" }, now, {
        raft: null,
      }),
    ),
    [],
  );
  assert.deepEqual(
    noteOnlyExcerpts(questions, topics, "lifetimes", { raft: null }),
    {},
  );
});

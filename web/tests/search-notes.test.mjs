import { test } from "node:test";
import assert from "node:assert/strict";
import {
  filterNotes,
  mergeResults,
  MAX_NOTE_RESULTS,
} from "../src/features/search/model.ts";

const note = (body) => ({ body, updatedAt: "2026-01-01T00:00:00Z" });

const notes = {
  "q-borrow": note("The borrow checker rejects moves out of a borrowed slice."),
  "q-cache": note("Cache misses dominate: measure before optimizing."),
  "q-other": note("Unrelated: revisit the memory model another day."),
};

test("empty query matches no notes", () => {
  assert.deepEqual(filterNotes(notes, ""), []);
});

test("whitespace-only query matches no notes", () => {
  assert.deepEqual(filterNotes(notes, "   "), []);
});

test("no match returns an empty list", () => {
  assert.deepEqual(filterNotes(notes, "quantum"), []);
});

test("matching is case-insensitive in both the query and the body", () => {
  assert.deepEqual(
    filterNotes(notes, "BORROW").map((n) => n.questionId),
    ["q-borrow"],
  );
  assert.deepEqual(
    filterNotes(notes, "cAcHe MiSSES").map((n) => n.questionId),
    ["q-cache"],
  );
});

test("the snippet contains the matched substring as written in the body", () => {
  const [hit] = filterNotes(notes, "borrow checker");
  assert.equal(hit.questionId, "q-borrow");
  assert.ok(hit.snippet.includes("borrow checker"));
});

test("a short body is shown whole, verbatim", () => {
  const body = "Short and sweet.";
  const [hit] = filterNotes({ "q-short": note(body) }, "sweet");
  assert.equal(hit.snippet, body);
});

test("a long body is windowed around the first match (~120 chars)", () => {
  // 90 chars of prefix, the match, 204 chars of tail = 300 chars total.
  const body = "x".repeat(90) + "NEEDLE" + "y".repeat(204);
  const [hit] = filterNotes({ "q-long": note(body) }, "needle");
  // "…" + 120 windowed chars + "…"
  assert.equal(hit.snippet.length, 122);
  assert.ok(hit.snippet.startsWith("…") && hit.snippet.endsWith("…"));
  assert.ok(hit.snippet.includes("NEEDLE"));
});

test("a match longer than the window survives windowing whole", () => {
  const match = "Z".repeat(100);
  const body = "x".repeat(200) + match + "tail";
  const [hit] = filterNotes({ "q-wide": note(body) }, match.toLowerCase());
  assert.ok(hit.snippet.includes(match)); // the whole match is kept
  assert.ok(hit.snippet.length <= body.length);
});

test("a note whose questionId is absent from the catalog is still returned", () => {
  // filterNotes is catalog-blind: unknown ids pass through without throwing
  // so the caller (SearchModal) can resolve titles and skip them silently.
  const [hit] = filterNotes({ "ghost-id": note("phantom memory") }, "phantom");
  assert.equal(hit.questionId, "ghost-id");
  assert.ok(hit.snippet.includes("phantom"));
});

test("a null note entry does not throw", () => {
  const results = filterNotes({ "q-null": null }, "memory");
  assert.deepEqual(results, []);
});

test("mergeResults keeps questions first and caps notes at MAX_NOTE_RESULTS", () => {
  assert.equal(MAX_NOTE_RESULTS, 5);
  const questions = ["a", "b", "c"].map((id) => ({ id }));
  const notes = Array.from({ length: 9 }, (_, i) => ({
    questionId: "q-" + i,
    snippet: "s" + i,
  }));
  const merged = mergeResults(questions, notes);
  // Questions pass through unchanged — notes never displace them...
  assert.deepEqual(merged.questions, questions);
  // ...and notes are capped, in match order.
  assert.deepEqual(merged.notes, notes.slice(0, 5));
  // The render order is questions tier, then notes tier: the merge preserves
  // both arrays so SearchModal can render them in that order.
  assert.ok(merged.questions.length + merged.notes.length > 0);
});

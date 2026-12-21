// Bundle budget gate — run AFTER `npm run build` (reads web/dist).
// Every chunk's gzipped size must stay under its budget; the total too.
// A regression ships fatter chunks; this test names the offender and the
// budget it blew. Budgets are set at ~1.3× today's measured sizes, so
// ordinary growth passes and real bloat fails. Raise a budget only with a
// reason in the commit message.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const dist = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "dist");

// Total budget: the whole first-load + chunks, gzipped.
const TOTAL_BUDGET_BYTES = 420_000;

// Per-chunk budgets for the known-heavy chunks, gzipped bytes.
const CHUNK_BUDGETS = {
  "editor": 140_000, // CodeMirror assembly, lazy-loaded with the code workspace
  "react-vendor": 110_000, // react + react-dom + router
  "CodeWorkspace": 105_000, // the code question surface + language basics
  "markdown": 50_000, // react-markdown + remark stack
  "index": 25_000, // the entry chunk
};

function gzipSize(file) {
  return zlib.gzipSync(fs.readFileSync(file)).length;
}

test("every built chunk respects its gzip budget", () => {
  const assets = path.join(dist, "assets");
  assert.ok(fs.existsSync(assets), "web/dist/assets missing — run the build first");
  const chunks = fs.readdirSync(assets).filter((f) => f.endsWith(".js"));
  assert.ok(chunks.length > 10, "suspiciously few chunks — did the build run?");
  const failures = [];
  for (const chunk of chunks) {
    const stem = chunk.replace(/-[A-Za-z0-9_-]{8}\.js$/, "");
    const budget = CHUNK_BUDGETS[stem];
    if (!budget) continue;
    const size = gzipSize(path.join(assets, chunk));
    if (size > budget) {
      failures.push(`${chunk}: ${size} gz > budget ${budget}`);
    }
  }
  assert.deepEqual(failures, [], `bundle budget blown:\n  ${failures.join("\n  ")}`);
});

test("total gzipped JS stays under the first-load budget", () => {
  const assets = path.join(dist, "assets");
  const total = fs
    .readdirSync(assets)
    .filter((f) => f.endsWith(".js"))
    .reduce((sum, f) => sum + gzipSize(path.join(assets, f)), 0);
  assert.ok(
    total <= TOTAL_BUDGET_BYTES,
    `total gzipped JS ${total} exceeds budget ${TOTAL_BUDGET_BYTES} — a chunk grew without a decision`,
  );
});

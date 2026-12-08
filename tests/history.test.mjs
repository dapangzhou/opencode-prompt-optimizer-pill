import test from "node:test";
import assert from "node:assert/strict";
import {
  MAX_HISTORY,
  deleteHistoryAt,
  mergeHistory,
  normalizeHistoryItem,
} from "../lib/history.mjs";

function item(at, original = "original", optimized = "optimized") {
  return { at, quality: "balanced", extra: "", original, optimized, sessionID: "ses_test" };
}

test("normalizeHistoryItem fills missing optional fields", () => {
  assert.deepEqual(normalizeHistoryItem({ at: 5, original: "a", optimized: "b" }), {
    at: 5,
    quality: "balanced",
    extra: "",
    original: "a",
    optimized: "b",
    sessionID: "",
  });
  assert.equal(
    normalizeHistoryItem({ at: 5, quality: "weird", extra: 3, original: "a", optimized: "b" })
      .quality,
    "balanced"
  );
});

test("normalizeHistoryItem rejects malformed entries", () => {
  for (const value of [
    null,
    undefined,
    [],
    "text",
    {},
    { at: 1, original: "a" },
    { at: 1, optimized: "b" },
    { at: "1", original: "a", optimized: "b" },
    { at: Number.NaN, original: "a", optimized: "b" },
  ]) {
    assert.equal(normalizeHistoryItem(value), null, `expected invalid: ${JSON.stringify(value)}`);
  }
});

test("mergeHistory deduplicates by at, sorts descending, and prefers imported items", () => {
  const existing = [
    item(100, "existing old", "existing optimized"),
    item(300, "existing 300", "existing 300 optimized"),
  ];
  const incoming = [
    item(100, "incoming new", "incoming optimized"),
    item(200, "incoming 200", "incoming 200 optimized"),
    item(400, "incoming 400", "incoming 400 optimized"),
  ];
  const merged = mergeHistory(existing, incoming);
  assert.deepEqual(
    merged.map((entry) => entry.at),
    [400, 300, 200, 100]
  );
  assert.equal(merged.find((entry) => entry.at === 100).original, "incoming new");
  assert.equal(merged.length, 4);
});

test("mergeHistory enforces the history limit and ignores invalid entries", () => {
  assert.equal(MAX_HISTORY, 30);
  const incoming = [];
  for (let i = 0; i < 35; i += 1) incoming.push(item(1_000 + i));
  incoming.push({ at: 9_999, original: "missing optimized" });
  incoming.push(null);
  const merged = mergeHistory([], incoming);
  assert.equal(merged.length, MAX_HISTORY);
  assert.equal(merged[0].at, 1_034);
  assert.equal(merged[merged.length - 1].at, 1_005);
});

test("deleteHistoryAt removes every entry matching at and keeps the rest", () => {
  const entries = [item(1), item(2), item(1)];
  const remaining = deleteHistoryAt(entries, 1);
  assert.deepEqual(
    remaining.map((entry) => entry.at),
    [2]
  );
  assert.equal(deleteHistoryAt(entries, "1").length, 3);
  assert.equal(deleteHistoryAt(entries, Number.NaN).length, 3);
  assert.deepEqual(deleteHistoryAt(undefined, 1), []);
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { batchReceiptResults, canApplyEditorBatch, canRebaseTextCommand, isCurrentDraft, readBatchCheckpoint, unchangedDraftFields } from "../src/v2/ai/chat/safety";

test("late commands require the same canvas snapshot and active document", () => {
  const original = [{ id: "one", text: "sent" }];
  assert.ok(isCurrentDraft(original, original, "root", "root"));
  assert.equal(isCurrentDraft(original, [{ id: "one", text: "typed" }], "root", "root"), false);
  assert.equal(isCurrentDraft(original, original, "root", "header"), false);
});

test("a current reversible batch can run immediately", () => {
  const controller = new AbortController();
  assert.equal(canApplyEditorBatch(controller.signal, Date.now() + 1000), true);
  assert.equal(canApplyEditorBatch(controller.signal, Date.now() - 1), false);
  controller.abort();
  assert.equal(canApplyEditorBatch(controller.signal, Date.now() + 1000), false);
});

test("an interrupted batch retains the checkpoint and only retries the receipt", () => {
  const before = { content: ["original"], fields: { title: "", excerpt: "", slug: "", meta: {} } };
  const checkpoint = { before, expires: Date.now() + 60_000,
    receipt: { id: "batch", session: "tab", revision: "draft", results: [{ index: 0, ok: true }], outline: "" } };
  assert.deepEqual(readBatchCheckpoint({ getItem: () => JSON.stringify(checkpoint) }, "batch"), checkpoint);
  assert.equal(readBatchCheckpoint({ getItem: () => JSON.stringify({ ...checkpoint, expires: 0 }) }, "batch"), null);
});

test("late field edits preserve changes per field and SEO key", () => {
  const before = { title: "old", excerpt: "", slug: "old", meta: { seo: "old", description: "old" } };
  const current = { ...before, title: "typed", slug: "typed", meta: { ...before.meta, seo: "typed" } };
  const result = unchangedDraftFields({ title: "AI", excerpt: "AI", slug: "ai", meta: { seo: "AI", description: "AI" } }, before, current);
  assert.ok(result.conflict);
  assert.deepEqual({ ...result.fields, meta: { ...result.fields.meta } }, { excerpt: "AI", meta: { description: "AI" } });
});


test("adjacent identical scalar block edits share a compact receipt and preserve counts", () => {
  const command = { op: "block.set", label: "Style", control: "fontSize", value: 20 };
  const rows = batchReceiptResults(["a", "b", "c", "d"].map((id, i) => ({ ...command, id, value: i === 3 ? 22 : 20 })),
    [{ index: 0, ok: true, ids: ["a"], appliedCount: 1 }, { index: 1, ok: true, ids: ["b"], appliedCount: 1 },
      { index: 2, ok: false, ids: ["c"], appliedCount: 2 }, { index: 3, ok: true, ids: ["d"] }]);
  assert.deepEqual(rows.map(r => [r.index, r.repeat, r.ok, r.appliedCount]), [[0, 2, true, 1], [2, undefined, false, 2], [3, undefined, true, undefined]]);
  assert.ok(rows.every(r => !("ids" in r)));
});

test("receipt preserves an explicit unchanged result", () => {
  const [row] = batchReceiptResults([{ op: "block.set", label: "" }], [{ index: 0, ok: false, changed: false }]);
  assert.equal(row.changed, false);
});

test("only an anchored edit of the originally highlighted text can follow a stale draft", () => {
  const selection = [{ id: "p", from: 5, to: 8, text: "tea" }];
  const op = { op: "mark.apply", label: "Color", id: "p", range: { from: 5, to: 8 }, find: "tea" };
  assert.equal(canRebaseTextCommand(op, selection), true);
  assert.equal(canRebaseTextCommand({ ...op, op: "block.set" }, selection), false);
  assert.equal(canRebaseTextCommand({ ...op, find: "other" }, selection), false);
  assert.equal(canRebaseTextCommand({ ...op, range: { from: 0, to: 3 } }, selection), false);
});

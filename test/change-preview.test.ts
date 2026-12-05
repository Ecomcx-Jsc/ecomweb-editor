import { test } from "node:test";
import assert from "node:assert/strict";
import { mergeDecisions, type ChangeMarks } from "../src/v2/canvas/change-decisions";
import { EditorStore } from "../src/v2/core/store";
import { makeBlock } from "../src/v2/core/model";

const block = (id: string, text = id) => ({ ...makeBlock("paragraph", {}, text), id });
const base = ["a", "b", "c", "d"].map((id) => block(id));
const proposed = [base[2], block("a", "đã sửa"), block("e"), base[3]];
const marks: ChangeMarks = { a: "edit", b: "removed", c: "edit", d: "keep", e: "new" };

test("duyệt hết dùng thứ tự mới và bỏ section bị xoá", () => {
  assert.deepEqual(mergeDecisions(base, proposed, marks, {}), proposed);
});

test("bỏ hết trả đúng tham chiếu bản gốc", () => {
  assert.equal(mergeDecisions(base, proposed, marks, { a: "reject", b: "reject", c: "reject", e: "reject" }), base);
});

test("duyệt một phần và giữ lại section sắp bị xoá", () => {
  const result = mergeDecisions(base, proposed, marks, { a: "reject", b: "reject", c: "reject" });
  assert.deepEqual(result.map((node) => node.id), ["e", "a", "b", "c", "d"]);
  assert.equal(result[1], base[0]);
  assert.equal(result[2], base[1]);
});

test("đổi thứ tự khi tài liệu chỉ gồm các section giữ nguyên", () => {
  const proposed = [base[2], base[0], base[1], base[3]];
  assert.deepEqual(mergeDecisions(base, proposed, { a: "keep", b: "keep", c: "keep", d: "keep" }, {}), proposed);
});


test("ghép đề xuất không làm bẩn store và commit chỉ tạo một bước hoàn tác", () => {
  const store = new EditorStore({ blocks: base });
  const original = store.getState().docs.root.blocks;
  const merged = mergeDecisions(original, proposed, marks, { a: "reject" });
  assert.equal(store.getState().docs.root.blocks, original);
  assert.equal(store.isDirty(), false);
  assert.equal(store.canUndo, false);
  store.commit("root", merged);
  assert.equal(store.isDirty(), true);
  store.undo();
  assert.equal(store.getState().docs.root.blocks, original);
  assert.equal(store.isDirty(), false);
  assert.equal(store.canUndo, false);
});

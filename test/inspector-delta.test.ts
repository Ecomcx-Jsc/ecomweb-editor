import { strict as assert } from "node:assert";
import { test } from "node:test";
import { applyDelta } from "../src/v2/core/delta";

test("nhiều khối: chỉ phần vừa đổi được ghi, kiểu riêng của từng khối còn nguyên", () => {
  const first = { color: { text: "red" }, border: { width: "1px" } };
  assert.deepEqual(applyDelta({ color: { text: "blue" } }, first, { ...first, color: { text: "red", background: "yellow" } }), { color: { text: "blue", background: "yellow" } });
  assert.deepEqual(applyDelta({ color: { text: "blue" }, border: { width: "9px" } }, first, { color: { text: "red" } }), { color: { text: "blue" } });
  assert.equal(applyDelta({ color: { text: "blue" } }, { color: { text: "red" } }, undefined), undefined);
});

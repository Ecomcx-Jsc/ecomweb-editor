import assert from "node:assert/strict";
import { test } from "node:test";
import { inlineText, makeBlock, type BNode } from "../src/v2/core/model";
import { moveText } from "../src/v2/core/move-text";
import { EditorStore } from "../src/v2/core/store";
import { linkQuery } from "../src/v2/text/link-trigger";

const make = (...blocks: BNode[]) => {
  const store = new EditorStore({ kind: "post", title: "", blocks });
  const ids = blocks.map((b) => b.id);
  return { store, ids, text: () => store.getState().docs.root.blocks.map((b) => (b.inline ? inlineText(b.inline) : b.type)) };
};
const p = (t: string) => makeBlock("paragraph", {}, t);

test("moveText: trong một đoạn, sang đoạn khác, nhân bản; mỗi lần một bước hoàn tác; giữ định dạng", () => {
  const { store, ids, text } = make(makeBlock("paragraph", {}, [{ type: "text", text: "một " }, { type: "text", text: "hai", marks: [{ type: "bold" }] }, { type: "text", text: " ba" }]), p("bốn"));
  const [a, b] = ids;
  const pick = (from: number, to: number) => store.selectText({ id: a, offset: from }, { id: a, offset: to });
  pick(4, 7);
  for (const offset of [4, 5, 7]) assert.equal(moveText(store, { id: a, offset }), false, "thả trong phần đang chọn");
  assert.equal(moveText(store, { id: a, offset: 10 }), true);
  assert.deepEqual(text(), ["một  bahai", "bốn"]);
  store.undo();
  pick(4, 7); moveText(store, { id: b, offset: 0 });
  assert.deepEqual(text(), ["một  ba", "haibốn"]);
  assert.deepEqual(store.block(b)!.inline![0], { type: "text", text: "hai", marks: [{ type: "bold" }] });
  store.undo();
  assert.deepEqual(text(), ["một hai ba", "bốn"]);
  pick(4, 7); moveText(store, { id: b, offset: 3 }, true);
  assert.deepEqual(text(), ["một hai ba", "bốnhai"]);
});

test("moveText: bôi đen qua nhiều khối, thả sau / trước / vào phần còn lại của khối cuối", () => {
  const run = (to: [number, number], copy = false) => {
    const { store, ids, text } = make(p("aaBB"), p("CC"), p("DDee"), p("ff"));
    store.selectText({ id: ids[0], offset: 2 }, { id: ids[2], offset: 2 });
    const ok = moveText(store, { id: ids[to[0]], offset: to[1] }, copy);
    const out = text();
    if (ok) { store.undo(); assert.deepEqual(text(), ["aaBB", "CC", "DDee", "ff"], "hoàn tác một lần"); }
    return ok ? out : null;
  };
  assert.deepEqual(run([3, 1]), ["aaee", "f", "BB", "CC", "DD", "f"]);
  assert.deepEqual(run([0, 0]), ["BB", "CC", "DD", "aaee", "ff"]);
  assert.deepEqual(run([2, 4]), ["aaee", "BB", "CC", "DD", "ff"]);
  assert.deepEqual(run([3, 2], true), ["aaBB", "CC", "DDee", "ff", "BB", "CC", "DD"]);
  assert.equal(run([1, 1]), null);
});

test("moveText: khối bị khoá thì không mất chữ; thả vào mã nguồn chỉ còn chữ thuần", () => {
  const { store, ids, text } = make(p("aaBB"), makeBlock("paragraph", { lock: { remove: true } }, "CC"), p("DD"), makeBlock("codeBlock", {}, "x"));
  store.selectText({ id: ids[0], offset: 2 }, { id: ids[2], offset: 1 });
  assert.equal(moveText(store, { id: ids[3], offset: 1 }), false);
  assert.deepEqual(text(), ["aaBB", "CC", "DD", "x"]);
  assert.equal(moveText(store, { id: ids[3], offset: 1 }, true), true);
  assert.equal(text()[3], "xBB\nCC\nD");
});

test("linkQuery: chỉ khi đứng riêng, không dính email và địa chỉ", () => {
  assert.deepEqual(linkQuery("@"), { from: 0, query: "" });
  assert.deepEqual(linkQuery("xem @giới thiệu"), { from: 4, query: "giới thiệu" });
  assert.deepEqual(linkQuery("xem [[giá"), { from: 4, query: "giá" });
  for (const s of ["a@b", "xem [", "@ b", "[[a]]", "không có"]) assert.equal(linkQuery(s), null, s);
});

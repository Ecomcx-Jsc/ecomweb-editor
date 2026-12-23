import assert from "node:assert/strict";
import { test } from "node:test";
import { inlineText, makeBlock, type BNode } from "../src/v2/core/model";
import { EditorStore } from "../src/v2/core/store";
import { BlockTypeRegistry } from "../src/v2/core/registry";
import { registerCoreBlocks } from "../src/v2/blocks";
import { labelsV2 } from "../src/v2/labels";
import { runAiOps } from "../src/v2/ai/run-ops";
import { patternOutline, registerPattern, unregisterPattern } from "../src/shared/patterns";

const P = (id: string, text: string): BNode => ({ ...makeBlock("paragraph", {}, text), id });
function setup() {
  const registry = new BlockTypeRegistry();
  const labels = labelsV2("vi");
  registerCoreBlocks(registry, labels);
  const store = new EditorStore({ blocks: [P("p1", "Một"), P("p2", "Hai"), P("p3", "Ba")] });
  return { store, ctx: { store, registry, labels, colors: {} } };
}
const texts = (s: EditorStore) => s.getState().docs.root.blocks.map((b) => inlineText(b.inline));
const pricing = { name: "test/gia", title: "Bảng giá ba gói", category: "pricing", content: [
  { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Chọn gói phù hợp" }] },
  { type: "columns", content: ["Cơ bản", "Nâng cao", "Cao cấp"].map((name) => ({ type: "column", content: [
    { type: "heading", attrs: { level: 3 }, content: [{ type: "text", text: name }] }, { type: "paragraph", content: [{ type: "text", text: "Mô tả gói" }] }] })) },
] };

test("mẫu tự nói bên trong có gì, để AI chọn được khi chủ shop không nêu tên mẫu", () => {
  const outline = patternOutline(pricing);
  assert.match(outline, /Chọn gói phù hợp/);
  assert.match(outline, /columns/);
  assert.match(outline, /Cơ bản.*Nâng cao.*Cao cấp/);
  assert.ok(patternOutline({ ...pricing, content: Array.from({ length: 200 }, () => pricing.content).flat() }).length <= 400);
  assert.equal(patternOutline({ ...pricing, content: null }), "");
});

test("chỗ chèn viết gộp trong position được hiểu, không âm thầm rơi xuống cuối", async () => {
  registerPattern(pricing);
  try {
    for (const position of [{ to: "start" }, { before: "p1" }, { index: 0 }, "start", "top"]) {
      const { store, ctx } = setup();
      const r = await runAiOps(ctx, [{ op: "pattern.insert", name: "test/gia", position }]);
      assert.equal(r.results?.[0]?.ok, true, `${JSON.stringify(position)}: ${r.results?.[0]?.reason}`);
      assert.equal(texts(store)[0], "Chọn gói phù hợp", JSON.stringify(position));
    }
    for (const op of ["pattern.insert", "block.insert"]) for (const where of [{ position: "giữa bài" }, { position: { beside: "p1" } }, { to: "somewhere" }]) {
      const { store, ctx } = setup();
      const r = await runAiOps(ctx, [{ op, name: "test/gia", ...(op === "block.insert" ? { name: undefined, type: "paragraph", text: "x" } : {}), ...where }]);
      assert.equal(r.results?.[0]?.ok, false, `${op} ${JSON.stringify(where)}`);
      assert.deepEqual(texts(store), ["Một", "Hai", "Ba"]);
    }
  } finally { unregisterPattern("test/gia"); }
});

test("gửi nhiều khối trong children mà không nêu khối bọc = chèn lần lượt từng khối", async () => {
  const { store, ctx } = setup();
  const r = await runAiOps(ctx, [{ op: "block.insert", after: "p1", children: [{ type: "paragraph", text: "A" }, { type: "heading", level: 2, text: "B" }, { type: "paragraph", text: "C" }] }]);
  assert.equal(r.results?.[0]?.ok, true, r.results?.[0]?.reason);
  assert.deepEqual(texts(store), ["Một", "A", "B", "C", "Hai", "Ba"]);
});

test("khối đang có được nêu bằng id kèm loại thì được dời vào, không dựng khối trống", async () => {
  const { store, ctx } = setup();
  const r = await runAiOps(ctx, [{ op: "block.insert", type: "columns", before: "p2", children: [
    { type: "column", children: [{ id: "p2", type: "paragraph" }] }, { type: "column", children: [{ id: "p3", type: "paragraph" }] }] }]);
  assert.equal(r.results?.[0]?.ok, true, r.results?.[0]?.reason);
  const root = store.getState().docs.root.blocks;
  assert.deepEqual(root.map((b) => b.type), ["paragraph", "columns"]);
  assert.deepEqual(root[1].content!.map((c) => inlineText(c.content?.[0]?.inline)), ["Hai", "Ba"]);
});

test("giá trị chung đặt sau giá trị riêng của điện thoại trong cùng lượt không xoá giá trị riêng", async () => {
  const { store, ctx } = setup();
  await runAiOps(ctx, [
    { op: "block.set", id: "p1", control: "fontSize", value: "18px", device: "mobile" },
    { op: "block.set", id: "p1", control: "fontSize", value: "16px" },
  ]);
  const size = (store.block("p1")!.attrs.style as any).typography?.fontSize ?? (store.block("p1")!.attrs.style as any).fontSize;
  assert.equal(size.mobile, "18px", JSON.stringify(store.block("p1")!.attrs.style));
  assert.equal(size.base, "16px");
  // Lượt sau: "cả bài 20px" là ý mới, áp cho mọi khổ
  await runAiOps(ctx, [{ op: "block.set", id: "p1", control: "fontSize", value: "20px" }]);
  assert.match(JSON.stringify(store.block("p1")!.attrs.style), /"20px"/);
  assert.doesNotMatch(JSON.stringify(store.block("p1")!.attrs.style), /"18px"/);
});

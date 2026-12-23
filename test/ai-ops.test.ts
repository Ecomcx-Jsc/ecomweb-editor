import assert from "node:assert/strict";
import { test } from "node:test";
import { inlineText, makeBlock, type BNode } from "../src/v2/core/model";
import { flatten } from "../src/v2/core/ops";
import { EditorStore } from "../src/v2/core/store";
import { BlockTypeRegistry } from "../src/v2/core/registry";
import { registerCoreBlocks } from "../src/v2/blocks";
import { labelsV2 } from "../src/v2/labels";
import { registerCoreBindingSources } from "../src/v2/core/bindings";
import { revertChange, runAiOps } from "../src/v2/ai/run-ops";

const P = (text: string, id?: string) => { const b = makeBlock("paragraph", {}, text); return id ? { ...b, id } : b; };
const setup = () => {
  const registry = new BlockTypeRegistry();
  registerCoreBlocks(registry, labelsV2("vi"));
  registerCoreBindingSources("vi");
  const store = new EditorStore({ blocks: [{ ...makeBlock("heading", { level: 1 }, "Tiêu đề"), id: "h" }, P("Một", "p1"), P("Hai", "p2"), { ...makeBlock("image", { src: "/a.png", alt: "a" }), id: "img" }] });
  return { store, registry, ctx: { store, registry } };
};
const ids = (s: EditorStore) => s.getState().docs.root.blocks.map((b) => b.id);
const blk = (s: EditorStore, id: string) => s.block(id)!;

test("insert: chèn đoạn có chữ markdown ở đúng chỗ", async () => {
  const { store, ctx } = setup();
  const r = await runAiOps(ctx, [{ op: "insert", index: 2, block: { type: "paragraph", text: "Xin **chào**" } }]);
  assert.equal(r.applied, 1);
  const b = store.getState().docs.root.blocks[2];
  assert.equal(b.type, "paragraph");
  assert.equal(inlineText(b.inline!), "Xin chào");
  assert.equal(r.changes[0].kind, "insert");
});

test("move: đưa ảnh lên dưới tiêu đề; remove; duplicate", async () => {
  const { store, ctx } = setup();
  await runAiOps(ctx, [{ op: "move", ids: ["img"], index: 1 }]);
  assert.deepEqual(ids(store), ["h", "img", "p1", "p2"]);
  await runAiOps(ctx, [{ op: "remove", ids: ["p2"] }]);
  assert.deepEqual(ids(store), ["h", "img", "p1"]);
  const r = await runAiOps(ctx, [{ op: "duplicate", id: "p1" }]);
  assert.equal(store.getState().docs.root.blocks.length, 4);
  assert.equal(r.changes[0].kind, "insert");
});

test("set: thuộc tính theo lược đồ; sai kiểu / enum / khoá lạ bị bỏ + báo", async () => {
  const { store, ctx } = setup();
  const r = await runAiOps(ctx, [
    { op: "set", id: "h", attrs: { level: 3 } },
    { op: "set", id: "h", attrs: { level: "abc" } },
    { op: "set", id: "h", attrs: { textAlign: "diagonal" } },
    { op: "set", id: "h", attrs: { khongCo: 1 } },
    { op: "set", id: "nope", attrs: { level: 2 } },
  ]);
  assert.equal(r.applied, 1);
  assert.equal(r.skipped.length, 4);
  assert.equal(blk(store, "h").attrs.level, 3);
  const r2 = await runAiOps(ctx, [{ op: "set", id: "h", attrs: { level: 99 } }]);
  assert.equal(blk(store, "h").attrs.level, 6, "kẹp trong min/max");
  assert.equal(r2.applied, 1);
});

test("style: theo thiết bị, rê chuột, customCss lọc như người gõ", async () => {
  const { store, ctx } = setup();
  const r = await runAiOps(ctx, [
    { op: "style", id: "p1", parts: { "color.background": "#f6efe6", padding: "24px" } },
    { op: "style", id: "p1", device: "mobile", parts: { padding: "8px" } },
    { op: "style", id: "p1", state: "hover", parts: { "color.text": "#ff0000" } },
    { op: "style", id: "p1", parts: { customCss: "selector{ letter-spacing: .05em } selector{ position: fixed }" } },
    { op: "style", id: "p1", parts: { padding: "<b>" } },
    { op: "style", id: "p1", device: "tablet", parts: { customCss: "x{}" } },
  ]);
  const st = blk(store, "p1").attrs.style as any;
  assert.equal(st.color.background, "#f6efe6");
  assert.deepEqual(st.padding, { base: "24px", mobile: "8px" });
  assert.equal(st.hover.color.text, "#ff0000");
  assert.ok(String(st.customCss).includes("letter-spacing"));
  assert.ok(r.warnings.some((w) => w.includes("customCss")), "phần bị lọc báo lại");
  assert.equal(r.skipped.length, 2);
});

test("text: thay chữ khối chữ; khối không phải chữ bị bỏ", async () => {
  const { store, ctx } = setup();
  const r = await runAiOps(ctx, [{ op: "text", id: "p1", markdown: "Mới *nghiêng*" }, { op: "text", id: "img", markdown: "x" }]);
  assert.equal(inlineText(blk(store, "p1").inline!), "Mới nghiêng");
  assert.equal(r.applied, 1);
  assert.equal(r.skipped.length, 1);
});

test("wrap: bọc vào nhóm / cột; khối sai cha bị bỏ", async () => {
  const { store, ctx } = setup();
  await runAiOps(ctx, [{ op: "wrap", ids: ["p1", "p2"], block: "columns" }]);
  const cols = store.getState().docs.root.blocks[1];
  assert.equal(cols.type, "columns");
  assert.equal(cols.content!.length, 2);
  assert.equal(cols.content![0].type, "column");
  const r = await runAiOps(ctx, [{ op: "insert", parent: cols.id, index: 0, block: { type: "paragraph", text: "sai" } }, { op: "wrap", ids: ["h"], block: "table" as never }]);
  assert.equal(r.applied, 0, "đoạn không phải con trực tiếp của columns; wrap table không có");
});

test("transform / variation / blockStyle / layout / bind", async () => {
  const { store, ctx } = setup();
  const r = await runAiOps(ctx, [
    { op: "transform", id: "p1", to: "heading" },
    { op: "variation", id: "h", name: "h3" },
    { op: "blockStyle", id: "p2", name: "lead" },
    { op: "bind", id: "h", attr: "content", source: "core/post" , args: { field: "title" } },
    { op: "bind", id: "h", attr: "khongCo", source: "core/post" },
    { op: "layout", id: "h", name: "khong-co" },
  ]);
  assert.equal(store.getState().docs.root.blocks[1].type, "heading");
  assert.equal(blk(store, "h").attrs.level, 3);
  assert.equal(blk(store, "p2").attrs.blockStyle, "lead");
  assert.deepEqual((blk(store, "h").attrs.bindings as any).content, { source: "core/post", args: { field: "title" } });
  assert.equal(r.skipped.length, 2);
});

test("khoá: khối khoá di chuyển / xoá và vùng chỉ-nội-dung bị từ chối", async () => {
  const { store, ctx } = setup();
  store.commit("root", store.getState().docs.root.blocks.map((b) => (b.id === "p1" ? { ...b, attrs: { ...b.attrs, lock: { move: true, remove: true } } } : b)));
  const r = await runAiOps(ctx, [{ op: "move", ids: ["p1"], index: 0 }, { op: "remove", ids: ["p1"] }]);
  assert.equal(r.applied, 0);
  assert.equal(r.skipped.length, 2);
});

test("cả đợt là MỘT bước hoàn tác; quá 30 op chỉ chạy 30", async () => {
  const { store, ctx } = setup();
  const before = store.getState().docs.root.blocks;
  const ops = Array.from({ length: 35 }, (_, i) => ({ op: "insert", index: i, block: { type: "paragraph", text: `n${i}` } }));
  const r = await runAiOps(ctx, ops);
  assert.equal(r.applied, 30);
  assert.equal(store.getState().docs.root.blocks.length, 34);
  store.undo();
  assert.equal(store.getState().docs.root.blocks, before, "một lần Ctrl+Z bỏ cả đợt");
  store.redo();
  assert.equal(store.getState().docs.root.blocks.length, 34);
});

test("giữ / bỏ từng chỗ: mỗi loại thay đổi quay về đúng như cũ", async () => {
  const { store, ctx } = setup();
  const before = store.getState().docs.root.blocks;
  const r = await runAiOps(ctx, [
    { op: "move", ids: ["img"], index: 1 },
    { op: "insert", index: 3, block: { type: "paragraph", text: "mới" } },
    { op: "set", id: "h", attrs: { level: 4 } },
    { op: "remove", ids: ["p2"] },
  ]);
  assert.deepEqual(r.changes.map((c) => c.kind).sort(), ["attrs", "insert", "move", "remove"]);
  // Bỏ riêng chỗ chèn: các chỗ khác còn
  const ins = r.changes.find((c) => c.kind === "insert")!;
  assert.ok(revertChange(ctx, ins));
  assert.equal(flatten(store.getState().docs.root.blocks).some((b) => b.id === ins.blockId), false);
  assert.equal(blk(store, "h").attrs.level, 4);
  // Bỏ hết (ngược thứ tự) → đúng bản gốc
  for (const c of [...r.changes].reverse()) if (c !== ins) assert.ok(revertChange(ctx, c), c.kind);
  assert.deepEqual(JSON.stringify(store.getState().docs.root.blocks), JSON.stringify(before));
});

test("tín hiệu dừng + khối người vừa sửa bị bỏ op", async () => {
  const { store, ctx } = setup();
  const ac = new AbortController();
  const seen: string[] = [];
  const r = await runAiOps(ctx, [{ op: "set", id: "h", attrs: { level: 2 } }, { op: "set", id: "h", attrs: { level: 3 } }, { op: "set", id: "h", attrs: { level: 4 } }], {
    signal: ac.signal, onStep: (e) => { seen.push(e.status); if (e.status === "done") ac.abort(); },
  });
  assert.equal(r.aborted, true);
  assert.equal(r.applied, 1);
  const r2 = await runAiOps(ctx, [{ op: "set", id: "p1", attrs: { anchor: "a" } }, { op: "set", id: "p2", attrs: { anchor: "b" } }], {
    fx: { perform: async (_o, _i, _t, apply) => apply(), touched: () => new Set(["p1"]) },
  });
  assert.equal(r2.applied, 1);
  assert.equal(r2.skipped[0].reason, "bạn vừa sửa khối này");
  assert.equal(blk(store, "p1").attrs.anchor, undefined);
});

// Khối plugin: đăng ký qua registerBlock (đường plugin thật) → syncPluginBlocks → registry; AI làm y như khối lõi
test("khối plugin: insert / set / style / variation / bind / move / wrap / remove + danh mục có khối", async () => {
  const { registerBlock, unregisterBlock } = await import("../src/shared/block-defs");
  const { defineBlock } = await import("@ecomcx/ecomweb-content");
  const { syncPluginBlocks } = await import("../src/v2/blocks/compat");
  const { registerBlockPanel, unregisterBlockPanel } = await import("../src/shared/panel-store");
  registerBlock(defineBlock({ name: "acme/callout", title: "Callout", content: "blocks", attributes: { tone: { type: "string", enum: ["info", "warn"], default: "info" }, size: { type: "number", min: 1, max: 5, default: 2 }, label: { type: "string" } } } as never), {
    variations: [{ name: "warn", title: "Cảnh báo", attrs: { tone: "warn" } }], bindable: ["label"], styleGroups: ["color", "spacing"],
  });
  registerBlockPanel({ id: "acme/callout-p", title: "Callout", blocks: ["acme/callout"], attributes: { size: { type: "number", min: 1, max: 5 } } });
  const { store, registry, ctx } = setup();
  const off = syncPluginBlocks(registry);
  try {
    const t = registry.get("acme/callout")!;
    assert.ok(t && t.source === "plugin" && t.attributes?.tone && t.variations?.length, "danh mục có khối plugin");
    const r = await runAiOps(ctx, [
      { op: "insert", index: 1, block: { type: "acme/callout", attrs: { label: "Hi" }, children: [{ type: "paragraph", text: "bên trong" }] } },
    ]);
    assert.equal(r.applied, 1, JSON.stringify(r.skipped));
    const id = store.getState().docs.root.blocks[1].id;
    assert.equal(blk(store, id).content?.length, 1);
    const r2 = await runAiOps(ctx, [
      { op: "set", id, attrs: { size: 4, tone: "warn" } },
      { op: "set", id, attrs: { tone: "loud" } },
      { op: "style", id, parts: { "color.background": "#fee", padding: "12px" } },
      { op: "variation", id, name: "warn" },
      { op: "bind", id, attr: "label", source: "core/post", args: { field: "title" } },
      { op: "move", ids: [id], index: 3 },
      { op: "wrap", ids: [id], block: "group" },
    ]);
    // biến thể "warn" đặt đúng giá trị vừa đặt ở lệnh đầu: không đổi gì → không tính là đã làm (plan 81 A3)
    assert.equal(r2.applied, 5, JSON.stringify(r2.skipped));
    assert.deepEqual(r2.skipped.map((x) => x.index), [1, 3]);
    assert.equal(r2.results?.[3]?.code, "no_change");
    assert.equal(blk(store, id).attrs.size, 4);
    assert.equal((blk(store, id).attrs.style as any)["color"]?.background ?? (blk(store, id).attrs.style as any)["color.background"], "#fee");
    assert.equal((blk(store, id).attrs.bindings as any).label.source, "core/post");
    const r3 = await runAiOps(ctx, [{ op: "remove", ids: [id] }]);
    assert.equal(r3.applied, 1);
    assert.ok(!store.block(id));
  } finally { off(); unregisterBlock("acme/callout"); unregisterBlockPanel("acme/callout-p"); }
});

test("bind: hoàn tác trả về như cũ; Inspector nhận nguồn qua bindings", async () => {
  const { store, ctx } = setup();
  const r = await runAiOps(ctx, [{ op: "bind", id: "h", attr: "content", source: "core/post", args: { field: "title" } }]);
  assert.equal(r.applied, 1);
  assert.equal((blk(store, "h").attrs.bindings as any).content.source, "core/post");
  store.undo();
  assert.equal(blk(store, "h").attrs.bindings, undefined);
});

test("set: ô theo khổ của khối (resp) nhận { mobile } — không làm mất khổ khác, khổ sai bị bỏ + báo", async () => {
  const { store, ctx } = setup();
  const table = { ...makeBlock("table", { tableHeaderColor: "#111111" }), id: "tb" };
  store.commit("root", [table, ...store.getState().docs.root.blocks]);
  const r = await runAiOps(ctx, [{ op: "set", id: "tb", attrs: { tableHeaderColor: { base: "#111111", mobile: "#ff0000" } } }]);
  assert.equal(r.applied, 1);
  assert.deepEqual(blk(store, "tb").attrs.tableHeaderColor, { base: "#111111", mobile: "#ff0000" });
  const one = await runAiOps(ctx, [{ op: "set", id: "tb", attrs: { tableHeaderColor: { base: "#222222" } } }]);
  assert.equal(one.applied, 1);
  assert.equal(blk(store, "tb").attrs.tableHeaderColor, "#222222");
  const bad = await runAiOps(ctx, [{ op: "set", id: "tb", attrs: { tableHeaderColor: { watch: "#ff0000" } } }]);
  assert.equal(bad.applied, 0);
});

test("mọi khối × mọi ô Kiểu dáng lõi: giá trị mẫu theo kiểu/enum nhận được; ô theo khổ nhận { base, tablet, mobile } — lệch với coreControlsFor là đỏ", async () => {
  const { coreControlsFor } = await import("@ecomcx/ecomweb-content");
  const { registry } = setup();
  let checked = 0, perDevice = 0;
  for (const type of registry.all().map((t) => t.name)) {
    for (const [key, c] of Object.entries(coreControlsFor(type)) as Array<[string, any]>) {
      const first = Array.isArray(c.options) ? (typeof c.options[0] === "string" ? c.options[0] : c.options[0]?.value) : undefined;
      const sample: unknown = c.type === "enum" ? first : c.type === "boolean" ? true : c.type === "number" ? (c.min ?? 1) : c.type === "color" ? "#123456" : c.type === "length" ? "10px" : undefined;
      if (sample === undefined) continue;
      const s = setup();
      const node = { ...makeBlock(type, {}), id: "x" };
      s.store.commit("root", [node, ...s.store.getState().docs.root.blocks]);
      if (!s.store.block("x")) continue; // khối chỉ đặt được trong khối cha (vd mục danh sách)
      const forms: unknown[] = [sample];
      if (c.responsive) { forms.push({ base: sample, tablet: sample, mobile: sample }); perDevice++; }
      for (const value of forms) {
        const r = await runAiOps(s.ctx, [{ op: "set", id: "x", attrs: { [key]: value } }]);
        assert.equal(r.applied, 1, `${type}.${key} ${JSON.stringify(value)}: ${JSON.stringify(r.skipped)} ${r.warnings.join("; ")}`);
        assert.deepEqual(r.warnings, [], `${type}.${key}`);
        checked++;
      }
      if (!c.responsive) {
        const r = await runAiOps(s.ctx, [{ op: "set", id: "x", attrs: { [key]: { tablet: sample } } }]);
        assert.equal(r.applied, 0, `${type}.${key} is not per-device but accepted {tablet}`);
      }
    }
  }
  assert.ok(checked > 150 && perDevice > 20, `matrix too small: ${checked}/${perDevice}`);
});

test("khối plugin lạ: chữ vào đúng ô, số vượt mức có báo, gọi nhầm lệnh mẫu vẫn chèn, lỗi nêu các ô nhận", async () => {
  const { defineBlock } = await import("@ecomcx/ecomweb-content");
  const { store, registry, ctx } = setup();
  registry.registerDefinition(defineBlock({ name: "la/the", title: "Thẻ lạ", content: "none", attributes: { mau: { type: "string", enum: ["a", "b"] }, tieu_de: { type: "string" }, cao: { type: "integer", min: 10, max: 50 } } }) as never);
  const add = await runAiOps(ctx, [{ op: "block.insert", type: "la/the", text: "Xin chào", attrs: { cao: 5000 }, to: "end" }]);
  const id = store.getState().docs.root.blocks.at(-1)!.id;
  assert.equal(blk(store, id).attrs.tieu_de, "Xin chào");
  assert.equal(blk(store, id).attrs.cao, 50);
  assert.match(JSON.stringify(add), /ngoài giới hạn 10–50, đã đặt 50/);
  assert.equal((await runAiOps(ctx, [{ op: "text.set", id, text: "Mới" }])).applied, 1);
  assert.equal(blk(store, id).attrs.tieu_de, "Mới");
  const wrong = await runAiOps(ctx, [{ op: "block.insert", type: "la/the", children: [{ type: "paragraph", text: "x" }], to: "end" }]);
  assert.match(wrong.skipped[0].reason, /không chứa khối con.*tieu_de/);
  const cols = await runAiOps(ctx, [{ op: "block.insert", type: "columns", children: [{ type: "column", children: [{ type: "la/the" }] }, { type: "column", children: [{ type: "la/the" }] }], to: "end" }]);
  assert.deepEqual(cols.results[0].warnings ?? [], []); // khối plugin tự vẽ nội dung: không phải cột trống
  const before = ids(store).length;
  assert.equal((await runAiOps(ctx, [{ op: "pattern.insert", name: "la/the", to: "end" }])).applied, 1);
  assert.equal(ids(store).length, before + 1);
  const named = await runAiOps(ctx, [{ op: "pattern.insert", name: "la/the", to: "end", as: "theMoi" }, { op: "text.set", id: "theMoi", text: "Đặt tên được" }]);
  assert.equal(named.applied, 2);
  assert.equal(blk(store, store.getState().docs.root.blocks.at(-1)!.id).attrs.tieu_de, "Đặt tên được");
});

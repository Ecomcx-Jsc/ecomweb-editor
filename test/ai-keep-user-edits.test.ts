import assert from "node:assert/strict";
import { test } from "node:test";
import { registerCoreBlocks } from "../src/v2/blocks";
import { inlineText, makeBlock } from "../src/v2/core/model";
import { BlockTypeRegistry } from "../src/v2/core/registry";
import { EditorStore } from "../src/v2/core/store";
import { labelsV2 } from "../src/v2/labels";
import { runAiOps } from "../src/v2/ai/run-ops";

/** Chữ người dùng tự gõ không bao giờ mất vì AI trả lại hay vì một lệnh AI hỏng. */
const registry = new BlockTypeRegistry();
registerCoreBlocks(registry, labelsV2("vi"));
const P = (id: string, text: string) => ({ ...makeBlock("paragraph", {}, text), id });
const setup = () => new EditorStore({ blocks: [P("a", "Một"), P("b", "Hai")] });
const typed = (store: any, id: string, text: string) => { const [docId, d] = Object.entries<any>(store.getState().docs)[0]; store.commit(docId, d.blocks.map((b: any) => (b.id === id ? { ...b, inline: P(id, text).inline } : b))); };
const text = (store: any, id: string) => inlineText(store.block(id)!.inline ?? []);
const paint = (id: string) => ({ op: "block.set", id, control: "color.text", value: "#ff0000" });

test("về ban đầu: bỏ phần AI sửa, giữ chữ người dùng gõ ở khối khác", async () => {
  const store = setup() as any, ctx = { store, registry } as any;
  await runAiOps(ctx, [paint("a")], { fx: false });
  typed(store, "b", "Hai tôi vừa gõ thêm");
  const r = await runAiOps(ctx, [{ op: "change.undo", scope: "session" }], { fx: false });
  assert.equal(r.results![0].ok, true, JSON.stringify(r.results));
  assert.equal(store.block("a").attrs.style?.color?.text, undefined);
  assert.equal(text(store, "b"), "Hai tôi vừa gõ thêm");
});

for (const [name, op] of [["lệnh không đổi gì", paint("a")], ["lệnh lỗi", { op: "block.set", id: "a", control: "khong.co", value: "1" }]] as const)
  test(`${name}: giữ chữ người dùng gõ trong lúc AI đang chạy`, async () => {
    const store = setup() as any, ctx = { store, registry } as any;
    await runAiOps(ctx, [paint("a")], { fx: false });
    const fx = { perform: async (_o: unknown, _i: number, _n: number, apply: () => unknown) => { typed(store, "b", "Đang gõ"); await null; return apply(); } };
    const r = await runAiOps(ctx, [op], { fx: fx as never });
    assert.equal(r.results![0].ok, false, JSON.stringify(r.results));
    assert.equal(text(store, "b"), "Đang gõ");
  });

test("cùng một khối: về ban đầu bỏ màu AI đặt, giữ chữ người dùng gõ lại", async () => {
  const store = setup() as any, ctx = { store, registry } as any;
  await runAiOps(ctx, [paint("a"), { op: "block.set", id: "a", control: "fontSize", value: "30px" }], { fx: false });
  typed(store, "a", "Một, tôi viết lại");
  for (const scope of ["block", "session"]) {
    await runAiOps(ctx, [{ op: "change.undo", scope, id: "a" }], { fx: false });
    assert.equal(text(store, "a"), "Một, tôi viết lại");
    assert.equal(store.block("a").attrs.style, undefined);
  }
});

test("trả lại theo lượt: giữ chữ người dùng gõ ở khối khác trong lúc lượt đó chạy", async () => {
  const store = setup() as any, ctx = { store, registry } as any;
  const fx = { perform: async (_o: unknown, _i: number, _n: number, apply: () => unknown) => { typed(store, "b", "Đang gõ"); await null; const r = apply(); typed(store, "b", "Đang gõ tiếp"); return r; } };
  await runAiOps(ctx, [paint("a")], { fx: fx as never });
  const r = await runAiOps(ctx, [{ op: "change.undo", scope: "turn" }], { fx: false });
  assert.equal(r.results![0].ok, true);
  assert.equal(store.block("a").attrs.style, undefined);
  assert.equal(text(store, "b"), "Đang gõ tiếp");
});

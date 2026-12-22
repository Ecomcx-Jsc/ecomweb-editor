import assert from "node:assert/strict";
import { test } from "node:test";
import { makeBlock } from "../src/v2/core/model";
import { EditorStore } from "../src/v2/core/store";
import { BlockTypeRegistry } from "../src/v2/core/registry";
import { registerCoreBlocks } from "../src/v2/blocks";
import { labelsV2 } from "../src/v2/labels";
import { runAiOps, AiSession, type AiFx } from "../src/v2/ai/run-ops";
import { pruneChanges } from "../src/v2/ai/review";

const P = (text: string, id: string) => ({ ...makeBlock("paragraph", {}, text), id });
const setup = () => {
  const registry = new BlockTypeRegistry();
  registerCoreBlocks(registry, labelsV2("vi"));
  const store = new EditorStore({ blocks: [P("Một", "p1"), P("Hai", "p2"), { ...makeBlock("image", { src: "/a.png", alt: "a" }), id: "img" }] });
  const ui = { reviewChanged() {}, aiSession: null as AiSession | null, setAiSession(s: AiSession | null) { this.aiSession = s; } };
  return { store, ctx: { store, registry, ui: ui as never } };
};

test("pruneChanges: hoàn tác thuộc tính / di chuyển → dấu duyệt mất (L5)", async () => {
  const { store, ctx } = setup();
  const session = new AiSession();
  await runAiOps(ctx, [{ op: "move", ids: ["img"], index: 0 }, { op: "set", id: "p1", attrs: { textAlign: "center" } }], {}, session);
  assert.equal(session.pending.length, 2);
  pruneChanges(ctx, session);
  assert.equal(session.pending.length, 2, "chưa hoàn tác: còn dấu");
  store.undo();
  pruneChanges(ctx, session);
  assert.equal(session.pending.length, 0, "đã hoàn tác hết: không còn dấu");
});

test("op chắc chắn lỗi bị báo ngay, hiệu ứng không chạy (con trỏ không bay vô ích)", async () => {
  const { ctx } = setup();
  const performed: string[] = [];
  const fx: AiFx = { perform: async (op, _i, _n, apply) => { performed.push(op.op); return apply(); } };
  const r = await runAiOps(ctx, [
    { op: "remove", ids: ["khong-co"] },
    { op: "insert", index: 0, block: { type: "khong-co-loai" } },
    { op: "remove", ids: ["p2"] },
  ], { fx });
  assert.deepEqual(performed, ["remove"]);
  assert.equal(r.skipped.length, 2);
  assert.equal(r.applied, 1);
});

test("tạm dừng / chạy tiếp được báo cho chat qua onStep (L11)", async () => {
  const { ctx } = setup();
  const events: string[] = [];
  const fx: AiFx = {
    perform: async (_op, _i, _n, apply) => { fx.onPausedChange?.(true); fx.onPausedChange?.(false); return apply(); },
  };
  await runAiOps(ctx, [{ op: "remove", ids: ["p2"] }], { fx, onStep: (e) => events.push(e.status) });
  assert.deepEqual(events, ["doing", "paused", "doing", "done"]);
  assert.equal(fx.onPausedChange, null);
});

test("tô màu một cụm chữ, thêm hàng bảng: vẫn còn dấu duyệt cho tới khi hoàn tác", async () => {
  const { store, ctx } = setup();
  const cell = (id: string, text: string) => ({ ...makeBlock("tableCell", {}), id, content: [P(text, `${id}p`)] });
  store.commit("root", [...store.getState().docs.root.blocks, { ...makeBlock("table", {}), id: "tb", content: [{ ...makeBlock("tableRow", {}), id: "r1", content: [cell("c1", "Phở"), cell("c2", "65")] }] }]);
  const session = new AiSession();
  await runAiOps(ctx, [{ op: "mark.apply", id: "p1", range: { from: 0, to: 2 }, marks: { color: "#f26251" } }, { op: "table.add_row", table: "tb", cells: ["Trà", "5"] }], {}, session);
  pruneChanges(ctx, session);
  assert.equal(session.pending.length, 2);
  store.undo();
  pruneChanges(ctx, session);
  assert.equal(session.pending.length, 0);
});

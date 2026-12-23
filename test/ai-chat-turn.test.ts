import assert from "node:assert/strict";
import { test } from "node:test";
import { runAiOps } from "../src/v2/ai/run-ops";
import type { AiChatEvent, AiChatPort, AiChatRequest } from "../src/v2/ai/chat/port";
import type { EditorReceipt } from "../src/v2/ai/chat/safety";
import { changedFields, createChatMemory, regenerateTurn, retryReceipts, rewindTurn, sendTurn, type AiChatContext, type AiChatState } from "../src/v2/ai/chat/turn";
import { registerCoreBlocks } from "../src/v2/blocks";
import { inlineText, makeBlock } from "../src/v2/core/model";
import { BlockTypeRegistry } from "../src/v2/core/registry";
import { EditorStore } from "../src/v2/core/store";
import { labelsV2 } from "../src/v2/labels";

Object.assign(globalThis, { requestAnimationFrame: () => 0 });

class Memory implements Storage {
  private map = new Map<string, string>();
  get length() { return this.map.size; }
  key(index: number) { return [...this.map.keys()][index] ?? null; }
  getItem(key: string) { return this.map.get(key) ?? null; }
  setItem(key: string, value: string) { this.map.set(key, value); }
  removeItem(key: string) { this.map.delete(key); }
  clear() { this.map.clear(); }
}

function setup({ expiresIn = 60_000, offline = false } = {}) {
  const labels = labelsV2("vi");
  const registry = new BlockTypeRegistry();
  registerCoreBlocks(registry, labels);
  const paragraph = makeBlock("paragraph", {}, "Chữ cũ");
  const store = new EditorStore({ blocks: [paragraph] });
  const editor = { store, registry, labels, host: { scope: "content" }, ui: {
    device: "desktop", runAiOps: (ops: never[], options: never) => runAiOps({ store, registry, labels }, ops, options),
  } };
  const requests: AiChatRequest[] = [], receipts: EditorReceipt[] = [];
  const network = { offline };
  const port: AiChatPort = {
    document: { type: "note", key: 1 },
    storageKey: "chat-test",
    async send(request, onEvent: (event: AiChatEvent) => void) {
      requests.push(request);
      const { session, revision } = request.editor as { session: string; revision: string };
      onEvent({ exec: { id: "b1", session, revision, expiresAt: Date.now() + expiresIn, commands: [{ op: "text", id: paragraph.id, markdown: "Chữ mới" }] } });
      onEvent({ done: true, reply: "Xong", userMessageId: 7, conversationId: 3, changes: [] });
    },
    async receipt(receipt) { if (network.offline) throw new Error("offline"); receipts.push(receipt); },
  };
  const storage = new Memory();
  const state = { messages: [], conversationId: null, busy: false } as unknown as AiChatState;
  const ctx: AiChatContext = {
    editor: editor as unknown as AiChatContext["editor"], port: () => port, docId: store.getState().rootId, lang: "vi",
    blockValues: { post: {}, meta: {}, dynamic: {} }, storage, memory: createChatMemory(),
    set: (patch) => Object.assign(state, typeof patch === "function" ? patch(state) : patch),
  };
  const text = () => inlineText(store.getState().docs[store.getState().rootId].blocks[0].inline!);
  return { ctx, state, port, requests, receipts, network, storage, text };
}

test("gửi → nhận lô lệnh → khối đổi thật → biên nhận đúng; quay lại trả đúng nội dung trước", async () => {
  const { ctx, state, requests, receipts, text } = setup();
  await sendTurn(ctx, state, "  đổi chữ  ");
  assert.equal(requests[0].message, "đổi chữ");
  assert.equal(text(), "Chữ mới");
  const editor = requests[0].editor as { session: string; revision: string };
  assert.equal(receipts.length, 1);
  assert.deepEqual([receipts[0].id, receipts[0].session, receipts[0].revision], ["b1", editor.session, editor.revision]);
  assert.deepEqual(receipts[0].results.map((row) => [row.index, row.ok]), [[0, true]]);
  assert.equal(receipts[0].netUnchanged, false);
  assert.match(receipts[0].outline, /Chữ mới/);
  assert.deepEqual(state.messages.map((m) => [m.role, m.text, m.id]), [["user", "đổi chữ", 7], ["assistant", "Xong", undefined]]);
  assert.equal(state.busy, false);
  assert.equal(state.failed, null);

  assert.equal(await rewindTurn(ctx, state, 0), true);
  assert.equal(text(), "Chữ cũ");
  assert.deepEqual(state.messages, []);
});

test("lô lệnh hết hạn thì không chạy", async () => {
  const { ctx, state, receipts, text } = setup({ expiresIn: -1 });
  await sendTurn(ctx, state, "đổi chữ");
  assert.equal(text(), "Chữ cũ");
  assert.deepEqual(receipts[0].results.map((row) => [row.ok, row.code]), [[false, "stale"]]);
});

test("biên nhận chưa gửi được được gửi lại sau (tải lại trang giữa chừng)", async () => {
  const { ctx, state, port, receipts, network, storage } = setup({ offline: true });
  await sendTurn(ctx, state, "đổi chữ");
  assert.equal(receipts.length, 0);
  network.offline = false;
  await retryReceipts(storage, port);
  await retryReceipts(storage, port);
  assert.equal(receipts.length, 1);
});

test("không có cổng nối thì không chạy", async () => {
  const { ctx, state, requests, text } = setup();
  await sendTurn({ ...ctx, port: () => undefined }, state, "đổi chữ");
  assert.equal(requests.length, 0);
  assert.equal(text(), "Chữ cũ");
  assert.deepEqual(state.messages, []);
});

test("trả lời lại: không gửi kèm các tin vừa bị quay lại, lấy mã hội thoại sau khi quay lại", async () => {
  const { ctx, state, requests } = setup();
  await sendTurn(ctx, state, "đổi chữ");
  // Như React: mỗi lần đọc là một bản chụp, không phải đối tượng sống
  await regenerateTurn(ctx, () => ({ ...state }), 1);
  assert.equal(requests.length, 2);
  assert.equal(requests[1].message, "đổi chữ");
  assert.deepEqual(requests[1].history, []);
  assert.equal(requests[1].conversationId, 3);
  assert.deepEqual(state.messages.map((m) => [m.role, m.text]), [["user", "đổi chữ"], ["assistant", "Xong"]]);
});

test("values of fields an AI turn changed are kept for a later \"put it back\"", () => {
  assert.deepEqual(changedFields({ title: "A", excerpt: "", meta: { subject: "Cũ" } }, { title: "B", meta: { subject: "Mới", note: "x" } }),
    [{ field: "title", before: "A" }, { field: "meta.subject", before: "Cũ" }, { field: "meta.note", before: "" }]);
});

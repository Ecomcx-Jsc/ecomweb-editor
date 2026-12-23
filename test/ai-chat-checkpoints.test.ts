import { test } from "node:test";
import assert from "node:assert/strict";
import { blockIds, withIds, draftSig, loadCheckpoints, planDraftRewind, rewindTarget, saveCheckpoints, turnChangedDraft, type DraftState } from "../src/v2/ai/chat/checkpoints";

const st = (title: string, content: unknown = []): DraftState => ({ content, fields: { title, excerpt: "", slug: "s", meta: {} } });
const msgs = [{ id: 1, role: "user" }, { role: "assistant" }, { id: 2, role: "user" }, { role: "assistant" }];

test("mốc: quay lại tại tin trợ lý lấy mốc của tin người dùng kế tiếp; tại tin cuối thì không còn gì để trả", () => {
  assert.deepEqual(rewindTarget(msgs, 1, false), { id: 2 });
  assert.equal(rewindTarget(msgs, 3, false), "none");
  assert.deepEqual(rewindTarget(msgs, 0, true), { id: 1 });
  assert.equal(rewindTarget([{ role: "user" }], 0, true), "missing");
});
test("trả bản nháp: về đúng trạng thái trước tin nhắn; sửa thêm ngoài chat thì exact=false; thiếu mốc thì missing", () => {
  const map = { 1: { before: st("a"), afterSig: draftSig(st("b")) }, 2: { before: st("b"), afterSig: draftSig(st("c")) } };
  const ok = planDraftRewind(msgs, 1, false, map, st("c"));
  assert.deepEqual(ok, { action: "restore", state: st("b"), exact: true });
  const edited = planDraftRewind(msgs, 1, false, map, st("c!"));
  assert.equal(edited.action === "restore" && edited.exact, false);
  assert.deepEqual(planDraftRewind(msgs, 0, true, {}, st("c")), { action: "missing" });
  assert.deepEqual(planDraftRewind(msgs, 3, false, map, st("c")), { action: "none" });
});
test("lưu mốc: giữ tối đa 12, bộ nhớ đầy thì bỏ mốc cũ chứ không ném lỗi, tải lại đọc được", () => {
  const data = new Map<string, string>();
  const big = { getItem: (k: string) => data.get(k) ?? null, removeItem: (k: string) => void data.delete(k), setItem: (k: string, v: string) => { if (v.length > 400) throw new Error("quota"); data.set(k, v); } };
  const map = Object.fromEntries(Array.from({ length: 20 }, (_, n) => [String(n + 1), { before: st(`t${n}`) }]));
  const kept = saveCheckpoints(big, "k", map);
  assert.ok(Object.keys(kept).length > 0 && Object.keys(kept).length <= 12);
  assert.ok(kept["20"], "giữ mốc mới nhất");
  assert.deepEqual(loadCheckpoints(big, "k"), kept);
  assert.deepEqual(loadCheckpoints({ getItem: () => "{bad" }, "k"), {});
});
test("nút Hoàn tác chỉ hiện ở lượt đã làm bài khác đi", () => {
  const map = { 1: { before: st("a"), afterSig: draftSig(st("b")) }, 2: { before: st("b"), afterSig: draftSig(st("b")) } };
  assert.equal(turnChangedDraft(map, 1), true);
  assert.equal(turnChangedDraft(map, 2), false);
  assert.equal(turnChangedDraft(map, 3), false);
  assert.equal(turnChangedDraft(map, undefined), false);
});

test("trả mốc giữ nguyên mã khối ở mọi tầng: dấu AI đã đổi của các tin trước không mất", () => {
  const old = [{ id: "a", content: [{ id: "b" }] }, { id: "c" }];
  const fresh = [{ id: "x", content: [{ id: "y" }] }, { id: "z" }, { id: "n" }];
  assert.deepEqual(withIds(fresh, blockIds(old)), [{ id: "a", content: [{ id: "b" }] }, { id: "c" }, { id: "n" }]);
});

test("tin bị ngắt có mã lẻ: vẫn trả được mốc và đứng đúng thứ tự giữa hai tin của máy chủ", () => {
  const cut = [...msgs, { id: 2.01, role: "user" }, { role: "assistant" }];
  const map = { "1": { before: st("a"), afterSig: draftSig(st("b")) }, "2": { before: st("b"), afterSig: draftSig(st("c")) }, "2.01": { before: st("c"), afterSig: draftSig(st("d")) } };
  assert.deepEqual(planDraftRewind(cut, 4, true, map, st("d")), { action: "restore", state: st("c"), exact: true });
  assert.equal(turnChangedDraft(map, 2.01), true);
});

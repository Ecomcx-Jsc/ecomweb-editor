import type { BNode } from "../core/model";
import { findBlock, insertBlocks, mapBlock, removeBlocks } from "../core/ops";
import type { EditorStore } from "../core/store";

/**
 * Bản chụp để "trả lại" (plan 81 A8): theo lượt AI, theo một khối, hoặc về lúc bắt đầu cuộc chat. Ghi trước / sau của từng lệnh AI và chỉ
 * gỡ đúng phần lệnh đó đã đổi, nên chữ người dùng tự gõ (trước, trong hay sau lúc AI chạy) luôn được giữ.
 */
export type Snapshot = Record<string, BNode[]>;
export interface AiEdit { before: Snapshot; after: Snapshot }
export interface AiTurn { run: number; revision?: string; edits: AiEdit[]; /** Khối đã trả riêng (scope "block"). */ undone: Set<string> }
export interface AiHistory { conversation?: string; turns: AiTurn[] }

const histories = new WeakMap<EditorStore, AiHistory>();
export const snapshot = (store: EditorStore): Snapshot => Object.fromEntries(Object.entries(store.getState().docs).map(([id, d]) => [id, d.blocks]));

/** Lịch sử của cuộc chat đang chạy; `conversation` khác → cuộc chat mới, mốc "ban đầu" mới. */
export function aiHistory(store: EditorStore, conversation?: string): AiHistory {
  let h = histories.get(store);
  if (!h || (conversation !== undefined && h.conversation !== undefined && h.conversation !== conversation)) {
    h = { conversation, turns: [] };
    histories.set(store, h);
  }
  h.conversation ??= conversation;
  return h;
}
export const resetAiHistory = (store: EditorStore) => { histories.delete(store); };

/** Khối do AI thêm trong cuộc chat này và chữ chưa ai sửa lại: AI được tự dọn, không cần chủ bài gõ đúng chữ "xoá". */
export function aiWritten(store: EditorStore): Set<string> {
  const edits = histories.get(store)?.turns.flatMap((turn) => turn.edits) ?? [];
  const words = (b: BNode) => JSON.stringify(b.inline ?? []);
  const written = new Map<string, string>();
  const old = new Set<string>();
  const all = (list: BNode[], visit: (b: BNode) => void): void => list.forEach((b) => { visit(b); all(b.content ?? [], visit); });
  edits.forEach(({ before, after }, i) => {
    const was = new Map<string, BNode>();
    for (const list of Object.values(before)) all(list, (b) => { was.set(b.id, b); if (!i) old.add(b.id); });
    for (const list of Object.values(after)) all(list, (b) => { const w = was.get(b.id); if (!old.has(b.id) && (!w || words(w) !== words(b))) written.set(b.id, words(b)); });
  });
  const now = new Set<string>();
  for (const list of Object.values(snapshot(store))) all(list, (b) => { if (written.get(b.id) === words(b)) now.add(b.id); });
  return now;
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);
/** Gỡ phần before → after khỏi giá trị hiện tại; ô nào AI không đổi thì giữ giá trị hiện tại. */
function revertValue(now: unknown, before: unknown, after: unknown): unknown {
  if (same(now, after)) return before;
  if (same(before, after)) return now;
  if (!isObj(now) || !isObj(after) || !(isObj(before) || before === undefined)) return before;
  const old = before ?? {};
  const out = Object.fromEntries([...new Set([...Object.keys(old), ...Object.keys(now)])].map((k) => [k, revertValue(now[k], old[k], after[k])]).filter(([, v]) => v !== undefined));
  return before === undefined && !Object.keys(out).length ? undefined : out;
}
function revertNode(now: BNode, before: BNode, after: BNode): BNode {
  if (now === after || before.type !== after.type || now.type !== after.type) return before;
  const out = { ...now, attrs: (revertValue(now.attrs, before.attrs, after.attrs) ?? {}) as BNode["attrs"] };
  if (now.inline || before.inline) out.inline = revertValue(now.inline, before.inline, after.inline) as BNode["inline"];
  if (now.content && before.content && after.content) out.content = revert(now.content, before.content, after.content);
  return out;
}

/** Bỏ đúng phần đã đổi (before → after) khỏi danh sách khối hiện tại. */
function revert(now: BNode[], before: BNode[], after: BNode[]): BNode[] {
  if (now === after) return before;
  if (before === after) return now;
  const was = new Map(before.map((b) => [b.id, b])), became = new Map(after.map((b) => [b.id, b]));
  let out = now.flatMap((n) => {
    const a = became.get(n.id), b = was.get(n.id);
    if (a && !b) return [];
    if (!a || !b || a === b) return [n];
    return [revertNode(n, b, a)];
  });
  before.forEach((b, i) => {
    if (became.has(b.id) || out.some((x) => x.id === b.id)) return;
    const prev = before.slice(0, i).reverse().find((p) => out.some((x) => x.id === p.id));
    const at = prev ? out.findIndex((x) => x.id === prev.id) + 1 : 0;
    out = [...out.slice(0, at), b, ...out.slice(at)];
  });
  // AI đã đổi thứ tự: trả thứ tự cũ cho các khối còn đó
  const shared = (list: BNode[], other: Map<string, BNode>) => list.filter((b) => other.has(b.id)).map((b) => b.id).join();
  if (shared(before, became) !== shared(after, was)) {
    const order = new Map(before.map((b, i) => [b.id, i]));
    const moved = out.filter((b) => order.has(b.id)).sort((x, y) => order.get(x.id)! - order.get(y.id)!);
    let n = 0;
    out = out.map((b) => (order.has(b.id) ? moved[n++] : b));
  }
  return out;
}

export function revertEdit(store: EditorStore, edit: AiEdit): void {
  for (const [id, before] of Object.entries(edit.before)) {
    const doc = store.getState().docs[id];
    if (!doc) continue;
    const next = revert(doc.blocks, before, edit.after[id] ?? before);
    if (next !== doc.blocks) store.commit(id, next, { select: undefined });
  }
}
export const revertTurn = (store: EditorStore, turn: AiTurn): void => { for (const edit of [...turn.edits].reverse()) revertEdit(store, edit); };

/** Trả một khối về trước lần đổi gần nhất của AI. false = không có lần đổi nào để trả. */
export function revertBlock(store: EditorStore, history: AiHistory, blockId: string, all = false): boolean {
  let reverted = false;
  for (const turn of [...history.turns].reverse()) {
    if (turn.undone.has(blockId)) continue;
    let done = false;
    for (const edit of [...turn.edits].reverse()) for (const [docId, before] of Object.entries(edit.before)) {
      const old = findBlock(before, blockId), nw = findBlock(edit.after[docId] ?? before, blockId);
      if (old?.block === nw?.block) continue;
      const doc = store.getState().docs[docId];
      if (!doc) continue;
      const here = findBlock(doc.blocks, blockId);
      let next = doc.blocks;
      if (old && here) next = mapBlock(next, blockId, (b) => (nw ? revertNode(b, old.block, nw.block) : old.block));
      else if (old) {
        const parent = old.parent?.id ?? null;
        const siblings = parent ? findBlock(next, parent)?.block.content : next;
        if (!siblings) continue;
        next = insertBlocks(next, parent, Math.min(old.index, siblings.length), [old.block]);
      } else if (here) next = removeBlocks(next, [blockId]);
      else continue;
      store.commit(docId, next, { select: undefined });
      done = true;
    }
    if (done) {
      turn.undone.add(blockId);
      if (!all) return true;
      reverted = true;
    }
  }
  return reverted;
}

import type { BNode } from "../core/model";
import { findBlock, insertBlocks, mapBlock, removeBlocks } from "../core/ops";
import type { EditorStore } from "../core/store";

/**
 * Bản chụp để "trả lại" (plan 81 A8): theo lượt AI, theo một khối, hoặc về lúc bắt đầu cuộc chat. Cây khối bất biến nên bản
 * chụp chỉ là tham chiếu — trả lại đúng từng byte, không để AI dựng lại từ trí nhớ.
 */
export type Snapshot = Record<string, BNode[]>;
export interface AiTurn { run: number; before: Snapshot; after: Snapshot; /** Khối đã trả riêng (scope "block"). */ undone: Set<string> }
export interface AiHistory { conversation?: string; origin: Snapshot; turns: AiTurn[] }

const histories = new WeakMap<EditorStore, AiHistory>();
export const snapshot = (store: EditorStore): Snapshot => Object.fromEntries(Object.entries(store.getState().docs).map(([id, d]) => [id, d.blocks]));

/** Lịch sử của cuộc chat đang chạy; `conversation` khác → cuộc chat mới, mốc "ban đầu" mới. */
export function aiHistory(store: EditorStore, conversation?: string): AiHistory {
  let h = histories.get(store);
  if (!h || (conversation !== undefined && h.conversation !== undefined && h.conversation !== conversation)) {
    h = { conversation, origin: snapshot(store), turns: [] };
    histories.set(store, h);
  }
  h.conversation ??= conversation;
  return h;
}
export const resetAiHistory = (store: EditorStore) => { histories.delete(store); };

export function restoreSnapshot(store: EditorStore, snap: Snapshot): boolean {
  let changed = false;
  for (const [id, blocks] of Object.entries(snap)) {
    const doc = store.getState().docs[id];
    if (doc && doc.blocks !== blocks) { store.commit(id, blocks, { select: undefined }); changed = true; }
  }
  return changed;
}

/** Bỏ đúng phần một lượt đã đổi (before → after) khỏi bài hiện tại, giữ những gì người dùng sửa sau đó. */
function revert(now: BNode[], before: BNode[], after: BNode[]): BNode[] {
  if (now === after) return before;
  if (before === after) return now;
  const was = new Map(before.map((b) => [b.id, b])), became = new Map(after.map((b) => [b.id, b]));
  let out = now.flatMap((n) => {
    const a = became.get(n.id), b = was.get(n.id);
    if (a && !b) return [];
    if (!a || !b || a === b) return [n];
    if (n === a) return [b];
    return [b.content && a.content && n.content ? { ...b, content: revert(n.content, b.content, a.content) } : b];
  });
  before.forEach((b, i) => {
    if (became.has(b.id) || out.some((x) => x.id === b.id)) return;
    const prev = before.slice(0, i).reverse().find((p) => out.some((x) => x.id === p.id));
    const at = prev ? out.findIndex((x) => x.id === prev.id) + 1 : 0;
    out = [...out.slice(0, at), b, ...out.slice(at)];
  });
  // Lượt đó đổi thứ tự: trả thứ tự cũ cho các khối còn đó
  const shared = (list: BNode[], other: Map<string, BNode>) => list.filter((b) => other.has(b.id)).map((b) => b.id).join();
  if (shared(before, became) !== shared(after, was)) {
    const order = new Map(before.map((b, i) => [b.id, i]));
    const moved = out.filter((b) => order.has(b.id)).sort((x, y) => order.get(x.id)! - order.get(y.id)!);
    let n = 0;
    out = out.map((b) => (order.has(b.id) ? moved[n++] : b));
  }
  return out;
}

export function revertTurn(store: EditorStore, turn: AiTurn): void {
  for (const [id, before] of Object.entries(turn.before)) {
    const doc = store.getState().docs[id];
    if (!doc) continue;
    const next = revert(doc.blocks, before, turn.after[id] ?? before);
    if (next !== doc.blocks) store.commit(id, next, { select: undefined });
  }
}

/** Trả một khối về trước lần đổi gần nhất của AI. false = không có lần đổi nào để trả. */
export function revertBlock(store: EditorStore, history: AiHistory, blockId: string): boolean {
  for (const turn of [...history.turns].reverse()) {
    if (turn.undone.has(blockId)) continue;
    for (const [docId, before] of Object.entries(turn.before)) {
      const after = turn.after[docId] ?? before;
      const old = findBlock(before, blockId), nw = findBlock(after, blockId);
      if (old?.block === nw?.block) continue;
      const doc = store.getState().docs[docId];
      if (!doc) continue;
      const here = findBlock(doc.blocks, blockId);
      let next = doc.blocks;
      if (old && here) next = mapBlock(next, blockId, () => old.block);
      else if (old) {
        const parent = old.parent?.id ?? null;
        const siblings = parent ? findBlock(next, parent)?.block.content : next;
        if (!siblings) continue;
        next = insertBlocks(next, parent, Math.min(old.index, siblings.length), [old.block]);
      } else if (here) next = removeBlocks(next, [blockId]);
      else continue;
      store.commit(docId, next, { select: undefined });
      turn.undone.add(blockId);
      return true;
    }
  }
  return false;
}

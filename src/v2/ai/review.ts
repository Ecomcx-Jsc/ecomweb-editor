import type { EditorStore } from "../core/store";
import type { EditorUi } from "../context";
import { findBlock } from "../core/ops";
import { changeRows } from "./describe";
import { prefersReducedMotion } from "./fx";
import { revertItem, type ReviewGroup, type ReviewItem } from "./groups";
import { revertChange, type AiChange, type AiRunContext, type AiSession } from "./run-ops";

/** Duyệt sau khi AI làm xong (plan 72 · C): giữ / bỏ từng chỗ, giữ / hoàn tác tất cả. */
type Ctx = AiRunContext & { ui: EditorUi };

const settle = (session: AiSession, ui: EditorUi) => {
  session.emit();
  ui.reviewChanged();
  if (!session.pending.length && ui.aiSession === session) ui.setAiSession(null);
};

/** Bỏ một chỗ: hiệu ứng ngược (chèn → mờ đi, còn lại: trượt / chuyển về) rồi khôi phục. */
export async function discardChange(ctx: Ctx, session: AiSession, ch: AiChange, animate = true): Promise<boolean> {
  if (ch.status !== "pending") return false;
  const el = ctx.ui.blockEl(ch.blockId);
  const reduced = prefersReducedMotion();
  if (animate && !reduced && ch.kind === "insert" && el?.animate) {
    await el.animate([{ opacity: 1, transform: "none" }, { opacity: 0, transform: "translateY(6px) scale(.98)" }], { duration: 200, easing: "ease-in", fill: "forwards" }).finished.catch(() => {});
  }
  const html = ctx.ui.canvasDoc?.documentElement;
  html?.setAttribute("data-ecx-ai-run", "");
  const ok = revertChange(ctx, ch);
  if (ok) {
    ch.status = "discarded";
    session.changes = session.changes.filter((x) => x !== ch);
    if (animate && !reduced && ch.kind === "remove") {
      // Hiệu ứng ngược của xoá: vạch 30px mở ra thành khối (cao dần, mờ → rõ)
      requestAnimationFrame(() => {
        const e = ctx.ui.blockEl(ch.blockId);
        const h = e?.getBoundingClientRect().height ?? 0;
        if (e && h > 30) e.animate?.([{ maxHeight: "30px", opacity: 0.2, overflow: "hidden" }, { maxHeight: `${h}px`, opacity: 1, overflow: "hidden" }], { duration: 280, easing: "cubic-bezier(.2,.8,.2,1)" });
      });
    }
  }
  window.setTimeout(() => html?.removeAttribute("data-ecx-ai-run"), 300);
  settle(session, ctx.ui);
  return ok;
}

export function keepChange(ctx: Ctx, session: AiSession, ch: AiChange) {
  if (ch.status !== "pending") return;
  ch.status = "kept";
  session.changes = session.changes.filter((x) => x !== ch);
  settle(session, ctx.ui);
}

/** Trả lại cả dòng trong một bước hoàn tác, thay đổi sau gỡ trước. */
export function discardGroup(ctx: Ctx, session: AiSession, group: ReviewGroup) {
  const mark = ctx.store.historyMark(), all = new Set(group.changes);
  for (const c of [...session.changes].reverse()) if (all.has(c) && c.status === "pending") { revertChange(ctx, c); c.status = "discarded"; }
  ctx.store.collapseHistory(mark);
  session.changes = session.changes.filter((c) => !all.has(c));
  settle(session, ctx.ui);
}
export function keepGroup(ctx: Ctx, session: AiSession, group: ReviewGroup) {
  const all = new Set(group.changes);
  for (const c of all) c.status = "kept";
  session.changes = session.changes.filter((c) => !all.has(c));
  settle(session, ctx.ui);
}
/** Trả lại một thiết lập; khối không còn khác lúc đầu thì hết chờ duyệt. */
export function discardItem(ctx: Ctx & { lang?: string }, session: AiSession, group: ReviewGroup, item: ReviewItem) {
  const docId = item.changes[0].docId, next = revertItem(ctx.store.getState().docs[docId].blocks, item);
  if (!next) return discardGroup(ctx, session, { ...group, changes: item.changes });
  ctx.store.commit(docId, next);
  session.changes = session.changes.filter((c) => c.kind !== "attrs" || !item.changes.includes(c) || changeRows(ctx, c).length > 0);
  settle(session, ctx.ui);
}
/** Bài lúc trước khi AI sửa (chỉ để xem, không đụng bài đang mở). */
export function blocksBefore(ctx: Ctx, session: AiSession, docId: string) {
  let docs = ctx.store.getState().docs;
  const store = { getState: () => ({ docs }), commit: (id: string, blocks: typeof docs[string]["blocks"]) => { docs = { ...docs, [id]: { ...docs[id], blocks } }; } } as unknown as EditorStore;
  for (const c of [...session.pending].reverse()) if (c.docId === docId) revertChange({ ...ctx, store }, c);
  return docs[docId].blocks;
}

/** Giữ tất cả: thay đổi đã nằm trong bản nháp, chỉ bỏ dấu duyệt (lưu = giữ tất cả). */
export function keepAll(ctx: Ctx, session: AiSession) {
  for (const c of session.changes) c.status = "kept";
  session.changes = [];
  settle(session, ctx.ui);
}

/** Hoàn tác tất cả: còn nguyên một bước hoàn tác của đợt → undo; người dùng đã sửa thêm → bỏ từng chỗ theo thứ tự ngược. */
export function undoAll(ctx: Ctx, session: AiSession) {
  const store: EditorStore = ctx.store;
  const pending = [...session.pending];
  if (store.historyMark() === session.mark + 1 && pending.length === session.changes.length) store.undo();
  else for (const c of pending.reverse()) revertChange(ctx, c);
  for (const c of pending) c.status = "discarded";
  session.changes = [];
  settle(session, ctx.ui);
}

/** Bỏ dấu của khối không còn (người dùng hoàn tác / xoá tay). */
const same = (a: unknown, b: unknown): boolean => {
  if (a === b) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
  const ka = Object.keys(a as object), kb = Object.keys(b as object);
  return ka.length === kb.length && ka.every((k) => same((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
};

/** Sau hoàn tác thủ công: thuộc tính / vị trí đã về đúng như trước khi AI đổi → không còn gì để duyệt. */
function revertedByUser(blocks: Parameters<typeof findBlock>[0], c: AiChange, here: NonNullable<ReturnType<typeof findBlock>>) {
  if (c.kind === "attrs" && c.before) {
    const cur = here.block;
    return cur.type === c.before.type && same(cur.attrs, c.before.attrs) && same(cur.inline, c.before.inline) && (!c.keys.includes("content") || same(cur.content, c.before.content));
  }
  if (c.kind === "move" && c.from) {
    const list = here.parent ? here.parent.content ?? [] : blocks;
    return (here.parent?.id ?? null) === c.from.parentId && (list[here.index - 1]?.id ?? null) === c.from.prevId && (list[here.index + 1]?.id ?? null) === c.from.nextId;
  }
  return false;
}

export function pruneChanges(ctx: Ctx, session: AiSession) {
  const docs = ctx.store.getState().docs;
  const before = session.changes.length;
  session.changes = session.changes.filter((c) => {
    if (c.status !== "pending") return false;
    const here = docs[c.docId] && findBlock(docs[c.docId].blocks, c.blockId);
    if (c.kind === "remove") return !here;
    return !!here && !revertedByUser(docs[c.docId].blocks, c, here);
  });
  if (session.changes.length !== before) settle(session, ctx.ui);
}

/** Mô tả trước / sau của một chỗ (ô nhỏ khi bấm dấu lề). */
export function describeChange(ctx: Ctx, ch: AiChange): { before: string; after: string } {
  const cur = ctx.store.block(ch.blockId);
  const fmt = (v: unknown) => (v === undefined || v === null || v === "" ? "—" : typeof v === "object" ? JSON.stringify(v).slice(0, 60) : String(v).slice(0, 60));
  const text = (b?: { inline?: Array<{ text?: string }> } | null) => (b?.inline ?? []).map((n) => n.text ?? "").join("").slice(0, 80);
  const title = (t?: string) => (t ? ctx.registry.get(t)?.title ?? t : "—");
  switch (ch.kind) {
    case "insert": return { before: "—", after: `${title(cur?.type)}${text(cur) ? `: ${text(cur)}` : ""}` };
    case "remove": return { before: `${title(ch.before?.type)}${text(ch.before) ? `: ${text(ch.before)}` : ""}`, after: "—" };
    case "move": return { before: `#${(ch.from?.index ?? 0) + 1}`, after: `#${(ctx.store.locate(ch.blockId)?.index ?? 0) + 1}` };
    default: {
      const rows = ch.keys.map((k) => {
        if (k === "text") return [text(ch.before), text(cur)];
        if (k === "type") return [title(ch.before?.type), title(cur?.type)];
        const get = (a?: Record<string, unknown>) => (k.includes(".") ? k.split(".").reduce<any>((x, p) => x?.[p], a?.style) : a?.[k]);
        return [fmt(get(ch.before?.attrs)), fmt(get(cur?.attrs))];
      });
      const names = ch.keys;
      return { before: rows.map((r, i) => `${names[i]}: ${r[0]}`).join("\n"), after: rows.map((r, i) => `${names[i]}: ${r[1]}`).join("\n") };
    }
  }
}

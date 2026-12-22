import type { EditorStore } from "../core/store";
import { insertBlocks, removeBlocks } from "../core/ops";
import { kindOf, type BNode } from "../core/model";
import { createRunner, runAiOps, type AiBlockSpec, type AiOp, type AiRunContext, type AiRunOptions, type AiRunResult, AiSession } from "./run-ops";
import { AiCursor, prefersReducedMotion } from "./fx";
import type { EditorUi } from "../context";
import { mapBlock } from "../core/ops";

/**
 * AI dựng section (plan 72 · D): bộ khung xám (đúng kích thước khối thật) → đổ dần từ trên xuống so le 70 ms (ảnh blur → rõ, chữ chạy)
 * → sửa sau tự kiểm bằng op thuộc tính (nháy viền vàng). Giảm chuyển động: hiện cả section một lần.
 */
export interface AiBuildSpec { parent?: string | null; index?: number; block: AiBlockSpec }
export interface AiBuildOptions extends AiRunOptions {
  /** Op sửa sau khi tự kiểm (id trong section dùng `@<đường dẫn>` hoặc id thật sau khi dựng; xem `result.root`). */
  fixes?: AiOp[] | ((root: BNode) => AiOp[]);
  /** Nhịp đổ dần giữa các khối (ms). */
  stagger?: number;
}

const frames = (n = 1) => new Promise<void>((r) => { const go = (k: number) => requestAnimationFrame(() => (k <= 1 ? r() : go(k - 1))); go(n); });

/** Khối lá (không có khối con) theo thứ tự tài liệu. */
const leaves = (n: BNode, out: BNode[] = []): BNode[] => { if (n.content?.length) n.content.forEach((c) => leaves(c, out)); else out.push(n); return out; };
import { aiHistory, snapshot } from "./history";

/** Bản "khung": khối chữ rỗng (chữ sẽ chạy sau), còn lại giữ nguyên. */
const frameOf = (n: BNode): BNode => (n.content?.length ? { ...n, content: n.content.map(frameOf) } : kindOf(n.type) === "text" ? { ...n, inline: [] } : n);
const setInline = (n: BNode, byId: Map<string, BNode["inline"]>): BNode => (n.content?.length ? { ...n, content: n.content.map((c) => setInline(c, byId)) } : byId.has(n.id) ? { ...n, inline: byId.get(n.id) } : n);

export async function buildSection(ctx: AiRunContext & { ui: EditorUi }, spec: AiBuildSpec, opts: AiBuildOptions = {}): Promise<AiRunResult & { session: AiSession; root?: BNode }> {
  const { store, ui } = ctx;
  const session = new AiSession();
  const runner = createRunner(ctx, session);
  const warnings: string[] = [];
  const reduced = prefersReducedMotion();
  const parentId = spec.parent ?? null;
  let root: BNode;
  try { root = runner.buildNode(spec.block, parentId, warnings); }
  catch (e) { return { applied: 0, skipped: [{ index: 0, label: "build", reason: (e as Error).message }], changes: [], aborted: false, warnings, session }; }
  const docId = (parentId && store.locate(parentId)?.docId) || store.activeDocId;
  const doc = store.getState().docs[docId];
  if (!doc || doc.mode === "disabled" || !store.canInsertInto(parentId)) return { applied: 0, skipped: [{ index: 0, label: "build", reason: "không chèn được" }], changes: [], aborted: false, warnings, session };
  const list = parentId ? store.block(parentId)?.content ?? [] : doc.blocks;
  const index = Math.max(0, Math.min(Number.isInteger(spec.index) ? spec.index! : list.length, list.length));
  store.breakMerge();
  // Dựng section cũng là một lượt AI: "trả lại" / "về ban đầu" phải gỡ được nó
  const history = aiHistory(store);
  const turns = history.turns.length;
  const mark = store.historyMark();
  session.mark = mark;
  const total = leaves(root).length;
  opts.onStep?.({ index: 0, total, label: "frame", status: "doing" });
  const cursor = reduced ? null : new AiCursor(document, ui);
  let aborted = false;
  try {
    if (reduced) {
      store.commit(docId, insertBlocks(doc.blocks, parentId, index, [root]));
    } else {
      // 1) Bộ khung: cấu trúc thật, chữ rỗng, mọi khối lá phủ khung xám
      store.commit(docId, insertBlocks(doc.blocks, parentId, index, [frameOf(root)]), { select: { ids: [], editing: null }, caret: null });
      await frames(2);
      const rootEl = ui.blockEl(root.id);
      const items = leaves(root);
      ui.canvasDoc?.documentElement.setAttribute("data-ecx-ai-run", "");
      rootEl?.setAttribute("data-ecx-ai", "building");
      for (const l of items) ui.blockEl(l.id)?.setAttribute("data-ecx-ai", "skel");
      await cursor!.goTo(root.id, 0.8);
      await new Promise((r) => setTimeout(r, 380));
      // 2) Đổ dần từ trên xuống, so le; chữ chạy
      const stagger = opts.stagger ?? 70;
      const t0 = performance.now();
      const typing = new Map<string, { md: BNode["inline"]; start: number; dur: number }>();
      items.forEach((l, i) => { if (kindOf(l.type) === "text" && l.inline?.length) typing.set(l.id, { md: l.inline, start: i * stagger, dur: 420 }); });
      const shown = new Set<string>();
      const revealed = new Set<string>();
      let cur = root;
      cur = frameOf(root);
      while (true) {
        if (opts.signal?.aborted) { aborted = true; break; }
        const now = performance.now() - t0;
        let dirty = false;
        const partial = new Map<string, BNode["inline"]>();
        items.forEach((l, i) => {
          if (now < i * stagger) return;
          const el = ui.blockEl(l.id);
          if (!revealed.has(l.id)) {
            revealed.add(l.id);
            el?.removeAttribute("data-ecx-ai");
            if (kindOf(l.type) === "atom") el?.animate?.([{ filter: "blur(12px)", opacity: 0.4 }, { filter: "none", opacity: 1 }], { duration: 300, easing: "ease-out" });
            else if (!typing.has(l.id)) el?.animate?.([{ opacity: 0, transform: "translateY(4px)" }, { opacity: 1, transform: "none" }], { duration: 220, easing: "ease-out" });
            const r = ui.blockRect(l.id);
            if (r && cursor) void cursor.fly(r.left + Math.min(r.width * 0.6, 240), r.top + 10, 0.5);
            opts.onStep?.({ index: revealed.size, total, label: l.type, status: "doing" });
          }
          const ty = typing.get(l.id);
          if (ty && !shown.has(l.id)) {
            const p = Math.min(1, (now - ty.start) / ty.dur);
            const full = ty.md ?? [];
            const chars = full.reduce((n, x) => n + (x.text?.length ?? 0), 0);
            let left = Math.max(1, Math.ceil(chars * p));
            const part = p >= 1 ? full : full.map((x) => { if (x.text == null) return x; const t = x.text.slice(0, Math.max(0, left)); left -= x.text.length; return left >= -x.text.length && t ? { ...x, text: t } : null; }).filter((x): x is NonNullable<typeof x> => !!x);
            partial.set(l.id, part);
            if (p >= 1) shown.add(l.id);
            dirty = true;
          }
        });
        if (dirty) {
          let blocks = store.getState().docs[docId].blocks;
          blocks = mapBlock(blocks, root.id, (b) => setInline(b, partial));
          store.commit(docId, blocks, { structural: false });
        }
        if (revealed.size >= items.length && shown.size >= typing.size) break;
        await frames();
      }
      // Bảo đảm bản cuối đúng nguyên văn
      store.commit(docId, mapBlock(store.getState().docs[docId].blocks, root.id, () => root));
      cur = root; void cur;
    }
    session.changes.push({ key: `insert:${root.id}`, kind: "insert", blockId: root.id, docId, label: "section", opIndex: 0, keys: [], status: "pending" });
    opts.onStep?.({ index: total, total, label: "frame", status: "done" });
    // 3) Sửa sau tự kiểm: op thuộc tính như mục B (nháy viền vàng), không vẽ lại cả section
    const fixes = typeof opts.fixes === "function" ? opts.fixes(root) : opts.fixes;
    let applied = 1;
    const skipped: AiRunResult["skipped"] = [];
    if (fixes?.length && !aborted) {
      const r = await runAiOps(ctx, fixes, { onStep: opts.onStep, signal: opts.signal, fx: opts.fx }, session);
      applied += r.applied;
      skipped.push(...r.skipped);
    }
    return { applied, skipped, changes: session.changes, aborted, warnings, session, root };
  } finally {
    ui.canvasDoc?.querySelectorAll("[data-ecx-ai]").forEach((e: Element) => e.removeAttribute("data-ecx-ai"));
    // Dựng section không đi qua AiStage.begin/end: luôn gỡ cờ chạy (đợt sửa sau tự kiểm tự đặt / gỡ cờ riêng)
    ui.canvasDoc?.documentElement.removeAttribute("data-ecx-ai-run");
    cursor?.hide();
    window.setTimeout(() => cursor?.remove(), 600);
    store.collapseHistory(mark);
    // Đợt sửa sau tự kiểm thuộc cùng lượt dựng này
    const fixed = history.turns.splice(turns).flatMap((t) => t.edits);
    const after = snapshot(store);
    if (store.block(root.id)) history.turns.push({ run: session.runs, edits: [{ before: { ...after, [docId]: removeBlocks(after[docId], [root.id]) }, after }, ...fixed], undone: new Set() });
    session.emit();
  }
}
export type { EditorStore };

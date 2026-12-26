import type { PointerEvent as ReactPointerEvent } from "react";
import type { EditorContextValue, DropTarget } from "../context";
import type { InsertOption } from "../ui/inserter";
import type { BNode } from "../core/model";
import { canContain } from "../core/structure";
import { freshWithDefaults } from "../core/block-presets";
import { sectionOf } from "./block-list";

/**
 * Kéo thả bằng pointer (không dùng HTML5 drag): kéo khối (tay nắm, cây khối) hoặc khối mới (thư viện) vào khung soạn.
 * Vị trí thả: khối dưới con trỏ → trước/sau theo nửa trên/dưới (nửa trái/phải nếu khối cha xếp ngang), khối chứa trống → vào trong.
 * Chỗ không đặt được (cột ngoài bộ cột…) thì leo lên khối cha.
 */
const THRESHOLD = 5;

export function startDrag(ctx: EditorContextValue, e: ReactPointerEvent, ids: string[]) {
  if (e.button !== 0 || !ids.length || !ids.every((id) => ctx.store.canMove(id))) return;
  const types = ids.map((id) => ctx.store.block(id)?.type).filter(Boolean) as string[];
  begin(ctx, e, { ids, types });
}

export function startDragNew(ctx: EditorContextValue, e: ReactPointerEvent, option: InsertOption) {
  if (e.button !== 0) return;
  begin(ctx, e, { ids: [], types: [option.type], create: () => option.create(), newType: option.type });
}

interface Source { ids: string[]; types: string[]; create?: () => BNode | BNode[]; newType?: string }

/** Kéo một mẫu (nhiều khối) từ thư viện vào khung soạn: thả = chèn cả mẫu, chọn khối đầu của mẫu. */
export function startDragBlocks(ctx: EditorContextValue, e: ReactPointerEvent, create: () => BNode[]) {
  if (e.button !== 0) return;
  const sample = create();
  if (!sample.length) return;
  begin(ctx, e, { ids: [], types: sample.map((n) => n.type), create, newType: sample[0].type });
}

function begin(ctx: EditorContextValue, e: ReactPointerEvent, src: Source) {
  const { ui, store } = ctx;
  // Nắm từ trong khung soạn (iframe) → đổi toạ độ về trang ngoài như lúc kéo
  const { x: sx, y: sy } = toParent(ctx, e.nativeEvent);
  const handle = e.currentTarget as HTMLElement;
  let started = false;
  // Giữ Alt (Mac: Option) lúc thả: đặt bản sao ở chỗ mới, khối cũ nằm yên
  let copy = false, at = { x: sx, y: sy };
  let scrollTimer = 0;
  const pointerId = e.pointerId;

  const move = (ev: PointerEvent) => {
    const { x, y } = toParent(ctx, ev);
    if (!started) {
      if (Math.hypot(x - sx, y - sy) < THRESHOLD) return;
      started = true;
      try { handle.setPointerCapture(pointerId); } catch { /* đã thả */ }
      document.body.classList.add("is-dragging");
      ui.canvasDoc?.body.classList.add("is-dragging");
    }
    at = { x, y };
    copy = ev.altKey && src.ids.length > 0;
    show();
    autoScroll(ctx, y);
  };
  const show = () => {
    const target = unlocked(store, findTarget(ctx, at.x, at.y, src));
    for (const id of src.ids) ui.blockEl(id)?.classList.toggle("is-dragging-source", !copy);
    ui.setDrag({ ids: src.ids, newType: src.newType, x: at.x, y: at.y, target, copy });
    markParent(target?.parentId ?? null);
  };
  // Khối chứa sắp nhận khối thả (cột, nhóm…) báo nền nhẹ (CSS trễ 100ms: lướt qua không nháy)
  let parentEl: HTMLElement | null = null;
  const markParent = (id: string | null) => {
    const el = id ? ui.blockEl(id) : null;
    if (el === parentEl) return;
    parentEl?.classList.remove("is-drop-parent");
    el?.classList.add("is-drop-parent");
    parentEl = el;
  };
  const cleanup = () => {
    document.removeEventListener("pointermove", move);
    document.removeEventListener("pointerup", up);
    document.removeEventListener("keydown", key, true);
    document.removeEventListener("keyup", key, true);
    document.removeEventListener("pointercancel", cancel);
    window.removeEventListener("blur", cancel);
    ui.canvasDoc?.removeEventListener("pointermove", move);
    ui.canvasDoc?.removeEventListener("pointerup", up);
    ui.canvasDoc?.removeEventListener("keydown", key, true);
    ui.canvasDoc?.removeEventListener("keyup", key, true);
    document.body.classList.remove("is-dragging");
    ui.canvasDoc?.body.classList.remove("is-dragging");
    for (const id of src.ids) ui.blockEl(id)?.classList.remove("is-dragging-source");
    markParent(null);
    clearInterval(scrollTimer);
    try { handle.releasePointerCapture(pointerId); } catch { /* không giữ */ }
  };
  const up = (ev: PointerEvent) => {
    const wasStarted = started;
    const target = started ? unlocked(store, findTarget(ctx, toParent(ctx, ev).x, toParent(ctx, ev).y, src)) : null;
    cleanup();
    ui.setDrag(null);
    if (!wasStarted || !target) return;
    if (src.create) {
      const made = freshWithDefaults(src.create());
      const nodes = Array.isArray(made) ? made : [made];
      store.insert(target.docId, target.parentId, target.index, nodes);
      if (nodes.length > 1) store.select([nodes[0].id]);
    }
    else if (ev.altKey) store.copyTo(src.ids, target.docId, target.parentId, target.index);
    else store.moveTo(src.ids, target.docId, target.parentId, target.index);
    // Không để click sau khi thả chèn thêm khối (thư viện khối)
    handle.addEventListener("click", (c) => { c.stopPropagation(); c.preventDefault(); }, { capture: true, once: true });
  };
  const key = (ev: KeyboardEvent) => {
    // Bấm / nhả Alt khi chuột đứng yên: đổi ngay giữa chuyển và nhân bản (chặn để Windows không nhảy lên thanh menu)
    if (ev.key === "Alt" && started) { ev.preventDefault(); copy = ev.type === "keydown" && src.ids.length > 0; show(); return; }
    if (ev.key !== "Escape" || ev.type !== "keydown") return;
    ev.preventDefault();
    cleanup();
    ui.setDrag(null);
  };
  // Kéo bị huỷ (mất con trỏ, đổi cửa sổ) → bỏ kéo, không để nhãn kéo kẹt trên màn hình
  // (focus chuyển vào khung soạn — nắm khối ngay trong iframe — cũng làm trang ngoài "blur": không phải huỷ)
  const cancel = (ev?: Event) => { if (ev?.type === "blur" && document.activeElement === ui.canvasFrame) return; cleanup(); ui.setDrag(null); };
  document.addEventListener("pointercancel", cancel);
  window.addEventListener("blur", cancel);
  document.addEventListener("pointermove", move);
  document.addEventListener("pointerup", up);
  document.addEventListener("keydown", key, true);
  document.addEventListener("keyup", key, true);
  ui.canvasDoc?.addEventListener("pointermove", move);
  ui.canvasDoc?.addEventListener("pointerup", up);
  ui.canvasDoc?.addEventListener("keyup", key, true);
  ui.canvasDoc?.addEventListener("keydown", key, true); // focus thường nằm trong iframe khung soạn (vừa bấm khối) → Escape bắn ở đó

  function autoScroll(c: EditorContextValue, y: number) {
    const f = c.ui.canvasFrame?.getBoundingClientRect();
    clearInterval(scrollTimer);
    if (!f) return;
    const win = c.ui.canvasDoc?.defaultView;
    const edge = 60;
    const dy = y < f.top + edge ? -12 : y > f.bottom - edge ? 12 : 0;
    if (dy && win) scrollTimer = window.setInterval(() => win.scrollBy(0, dy), 16);
  }
}

/** Sự kiện trong iframe có toạ độ theo iframe → đổi sang toạ độ trang ngoài. */
function toParent(ctx: EditorContextValue, ev: PointerEvent) {
  const view = (ev.target as Node | null)?.ownerDocument;
  if (view && view === ctx.ui.canvasDoc && ctx.ui.canvasFrame) {
    const f = ctx.ui.canvasFrame.getBoundingClientRect();
    const scale = f.width / (ctx.ui.canvasFrame.offsetWidth || f.width) || 1;
    return { x: f.left + ev.clientX * scale, y: f.top + ev.clientY * scale };
  }
  return { x: ev.clientX, y: ev.clientY };
}

/** Chỗ thả cho khối mới tại điểm (toạ độ trang ngoài); null = không đặt được ở đó. */
export const targetAt = (ctx: EditorContextValue, x: number, y: number, types: string[]) => unlocked(ctx.store, findTarget(ctx, x, y, { ids: [], types }));

function findTarget(ctx: EditorContextValue, x: number, y: number, src: Source): DropTarget | null {
  const { ui, store } = ctx;
  // Thả trên một hàng của Cây khối (trang ngoài): trước / sau khối của hàng đó, leo lên cha nếu chỗ này không nhận
  const row = document.elementFromPoint(x, y)?.closest<HTMLElement>(".ecx-listview .ecx-list-row[data-block]");
  if (row?.dataset.block) {
    let id = row.dataset.block;
    if (src.ids.some((sid) => sid === id || isInside(store, id, sid))) return null;
    const r = row.getBoundingClientRect();
    const after = y > r.top + r.height / 2;
    for (let guard = 0; guard < 12; guard++) {
      const loc = store.locate(id);
      if (!loc) return null;
      if (canContainAll(loc.parent?.type ?? null, src.types)) {
        return { docId: loc.docId, parentId: loc.parent?.id ?? null, index: loc.index + (after ? 1 : 0), rect: { left: r.left, top: (after ? r.bottom : r.top) - 2, width: r.width, height: 4 }, horizontal: false };
      }
      if (!loc.parent) return null;
      id = loc.parent.id;
    }
    return null;
  }
  const frame = ui.canvasFrame, doc = ui.canvasDoc;
  if (!frame || !doc) return null;
  const f = frame.getBoundingClientRect();
  if (x < f.left || x > f.right || y < f.top || y > f.bottom) return null;
  const scale = f.width / (frame.offsetWidth || f.width) || 1;
  const ix = (x - f.left) / scale, iy = (y - f.top) / scale;
  const toParentRect = (r: DOMRect) => ({ left: f.left + r.left * scale, top: f.top + r.top * scale, width: r.width * scale, height: r.height * scale });

  let el = doc.elementFromPoint(ix, iy) as HTMLElement | null;
  let blockEl = el?.closest<HTMLElement>("[data-ecx-block]") ?? null;
  // Phần dùng chung (header / footer) có lớp phủ cùng cỡ nằm trên khối con: lấy khối SÂU nhất (theo DOM) dưới con trỏ
  const domDepth = (b: HTMLElement) => { let n = 0; for (let p = b.parentElement; p; p = p.parentElement) if (p.hasAttribute("data-ecx-block")) n++; return n; };
  let depth = blockEl ? domDepth(blockEl) : -1;
  for (const e of doc.elementsFromPoint(ix, iy)) {
    const b = (e as HTMLElement).closest<HTMLElement>("[data-ecx-block]");
    if (b && domDepth(b) > depth) { blockEl = b; depth = domDepth(b); }
  }
  // Không thả vào chính khối đang kéo / con của nó
  while (blockEl && src.ids.some((id) => blockEl!.dataset.ecxBlock === id || isInside(store, blockEl!.dataset.ecxBlock!, id))) {
    blockEl = blockEl.parentElement?.closest<HTMLElement>("[data-ecx-block]") ?? null;
  }
  if (!blockEl) {
    // Ngoài mọi khối: thả vào cuối / đầu tài liệu đang hiện, theo khối cấp cao nhất gần nhất
    const docId = store.activeDocId;
    const top = store.getState().docs[docId]?.blocks ?? [];
    if (!top.length) return validate(store, src, { docId, parentId: null, index: 0, rect: toParentRect(doc.querySelector(".ecx-canvas-root")!.getBoundingClientRect()), horizontal: false });
    let idx = top.length;
    for (let i = 0; i < top.length; i++) {
      const r = ui.blockEl(top[i].id)?.getBoundingClientRect();
      if (r && iy < r.top + r.height / 2) { idx = i; break; }
    }
    const ref = ui.blockEl(top[Math.min(idx, top.length - 1)].id)!.getBoundingClientRect();
    const lineY = idx < top.length ? ref.top - 2 : ref.bottom + 2;
    return validate(store, src, { docId, parentId: null, index: idx, rect: toParentRect(new DOMRect(ref.left, lineY - 2, ref.width, 4)), horizontal: false });
  }
  void el;
  el = null;
  // Thu nhỏ: chỉ thả giữa các phần (trước / sau khối cấp cao nhất của tài liệu đang sửa)
  if (ui.zoomOut) {
    const sid = sectionOf(store, blockEl);
    const loc = sid ? store.locate(sid) : null;
    if (!loc) return null;
    const r = ui.blockEl(sid!)!.getBoundingClientRect();
    const after = iy > r.top + r.height / 2;
    return validate(store, src, { docId: loc.docId, parentId: null, index: loc.index + (after ? 1 : 0), rect: toParentRect(new DOMRect(r.left, (after ? r.bottom : r.top) - 2, r.width, 4)), horizontal: false });
  }
  let id = blockEl.dataset.ecxBlock!;
  for (let guard = 0; guard < 12; guard++) {
    const loc = store.locate(id);
    if (!loc) return null;
    const node = loc.block;
    const r = ui.blockEl(id)!.getBoundingClientRect();
    // Khối chứa trống (có nút "+") → thả vào trong
    if (node.content && !node.content.length && canContainAll(node.type, src.types)) {
      return { docId: loc.docId, parentId: node.id, index: 0, rect: toParentRect(r), horizontal: false };
    }
    // Con trỏ nằm trong khoảng trống bên trong khối chứa (đệm, khe giữa các khối con): thả vào GIỮA các khối con gần nhất,
    // không nhảy ra trước / sau cả khối. Sát mép khối (≤ 16px) vẫn là trước / sau khối đó, để đưa khối ra ngoài nhóm.
    if (id === blockEl.dataset.ecxBlock && node.content?.length && canContainAll(node.type, src.types)) {
      const el = ui.blockEl(id)!, row0 = isRow(el);
      const edge = Math.min(16, (row0 ? r.width : r.height) / 4);
      const inner = row0 ? ix > r.left + edge && ix < r.right - edge : iy > r.top + edge && iy < r.bottom - edge;
      const kids = node.content.map((k) => ui.blockEl(k.id)?.getBoundingClientRect()).filter((x): x is DOMRect => !!x);
      if (inner && kids.length === node.content.length) {
        let idx = kids.length;
        for (let i = 0; i < kids.length; i++) if (row0 ? ix < kids[i].left + kids[i].width / 2 : iy < kids[i].top + kids[i].height / 2) { idx = i; break; }
        const ref = kids[Math.min(idx, kids.length - 1)];
        const line = row0
          ? new DOMRect((idx < kids.length ? ref.left : ref.right) - 2, ref.top, 4, ref.height)
          : new DOMRect(ref.left, (idx < kids.length ? ref.top : ref.bottom) - 2, ref.width, 4);
        return { docId: loc.docId, parentId: node.id, index: idx, rect: toParentRect(line), horizontal: row0 };
      }
    }
    const parentEl = ui.blockEl(id)!.parentElement;
    const horizontal = !!parentEl && isRow(parentEl);
    const after = horizontal ? ix > r.left + r.width / 2 : iy > r.top + r.height / 2;
    const parentType = loc.parent?.type ?? null;
    if (canContainAll(parentType, src.types)) {
      const line = horizontal
        ? new DOMRect((after ? r.right : r.left) - 2, r.top, 4, r.height)
        : new DOMRect(r.left, (after ? r.bottom : r.top) - 2, r.width, 4);
      return { docId: loc.docId, parentId: loc.parent?.id ?? null, index: loc.index + (after ? 1 : 0), rect: toParentRect(line), horizontal };
    }
    if (!loc.parent) return null;
    id = loc.parent.id;
  }
  return null;
}

function validate(store: EditorContextValue["store"], src: Source, t: DropTarget): DropTarget | null {
  const parentType = t.parentId ? store.block(t.parentId)?.type ?? null : null;
  if (store.doc(t.docId)?.mode === "disabled") return null;
  return canContainAll(parentType, src.types) ? t : null;
}
const canContainAll = (parentType: string | null, types: string[]) => types.every((t) => canContain(parentType, t));
/** Chỗ thả bị khoá (templateLock) → không nhận. */
function unlocked(store: EditorContextValue["store"], t: DropTarget | null): DropTarget | null { return t && store.canInsertInto(t.parentId) ? t : null; }
const isInside = (store: EditorContextValue["store"], id: string, ancestor: string) => !!store.locate(id)?.ancestors.includes(ancestor);
function isRow(el: HTMLElement) {
  const s = el.ownerDocument.defaultView!.getComputedStyle(el);
  return (s.display.includes("flex") && !s.flexDirection.startsWith("column")) || (s.display.includes("grid") && s.gridAutoFlow.startsWith("column"));
}

import { useEffect } from "react";
import { useEditor } from "../context";
import type { EditorStore, TextPoint } from "../core/store";
import { moveText } from "../core/move-text";
import { cellTable } from "../core/tables";
import { leaveFields } from "../text/range-focus";
import { now, richViews, syncSelection } from "../text/rich-text";
import { domRange } from "./paint-ranges";

/**
 * Bôi đen chữ bằng chuột, theo dõi ở CẤP KHUNG SOẠN: bấm ở đâu (lề, khe giữa khối, ảnh, vùng trống, tiêu đề bài) cũng lấy chỗ chữ
 * gần nhất làm điểm đầu. Chỉ tính là bôi đen khi chuột đã đi quá vài điểm ảnh (bấm thường vẫn chọn khối / đặt con trỏ như cũ).
 * Kéo trong một đoạn là việc của trình duyệt; chỉ khi ra khỏi đoạn đó khung soạn mới cầm vùng chọn.
 * Shift+bấm khi đang gõ chữ hoặc đang bôi đen: chọn từ điểm neo tới chỗ bấm (đang chọn KHỐI thì vẫn là dải khối).
 */
const THRESHOLD = 4;
const FIELD = "[data-ecx-rich]:not([data-ecx-field])";
/** Chỗ có việc riêng của chuột: ô nhập, nút, tay nắm, giao diện của trình soạn, ô chữ thuộc tính (chữ trên nút, nguồn trích…). */
const OWN = "input, textarea, select, button, [data-ecx-ui], [data-ecx-field], .ecx-pad-handles, .ecx-col-handles, .ecx-cw-handles, .ecx-image-handle, .ecx-cell-handles, .ecx-focus-bar";

interface Field { el: HTMLElement; id: string; docId: string }

function fieldOf(store: EditorStore, el: HTMLElement): Field | null {
  const id = el.closest<HTMLElement>("[data-ecx-block]")?.dataset.ecxBlock;
  const loc = id ? store.locate(id) : null;
  // Xét thuộc tính, không dùng isContentEditable: WebKit coi ô đang `user-select: none` là không sửa được
  return loc && el.getAttribute("contenteditable") === "true" && richViews.has(id!) ? { el, id: id!, docId: loc.docId } : null;
}

/** Ô chữ dưới chuột; chuột ở chỗ trống → ô gần nhất (theo chiều dọc trước, rồi chiều ngang). */
export function fieldAt(store: EditorStore, doc: Document, x: number, y: number, docId?: string): Field | null {
  const ok = (f: Field | null) => (f && (!docId || f.docId === docId) ? f : null);
  const under = (doc.elementFromPoint(x, y) as HTMLElement | null)?.closest<HTMLElement>(FIELD);
  const hit = under ? ok(fieldOf(store, under)) : null;
  if (hit) return hit;
  let best: Field | null = null, bestY = Infinity, bestX = Infinity;
  for (const el of doc.querySelectorAll<HTMLElement>(FIELD)) {
    const r = el.getBoundingClientRect();
    if (!r.height) continue;
    const dy = y < r.top ? r.top - y : y > r.bottom ? y - r.bottom : 0;
    const dx = x < r.left ? r.left - x : x > r.right ? x - r.right : 0;
    if (dy > bestY || (dy === bestY && dx >= bestX)) continue;
    const f = ok(fieldOf(store, el));
    if (f) { best = f; bestY = dy; bestX = dx; }
  }
  return best;
}

/** Toạ độ trong khung → vị trí chữ. Phía trên ô = đầu ô, phía dưới = cuối ô, bên trái / phải = đầu / cuối dòng đó. */
export function textPointAt(store: EditorStore, doc: Document, x: number, y: number, docId?: string): TextPoint | null {
  const f = fieldAt(store, doc, x, y, docId);
  const view = f && richViews.get(f.id);
  if (!f || !view) return null;
  const r = f.el.getBoundingClientRect(), size = view.state.doc.content.size;
  if (y < r.top) return { id: f.id, offset: 0 };
  if (y > r.bottom) return { id: f.id, offset: size };
  const pos = view.posAtCoords({ left: Math.max(r.left + 1, Math.min(r.right - 1, x)), top: Math.max(r.top + 1, Math.min(r.bottom - 1, y)) })?.pos;
  return { id: f.id, offset: Math.min(size, pos ?? (x < r.left ? 0 : size)) };
}

/** Nơi cuộn của khung soạn: chính tài liệu trong khung nếu nó cuộn, không thì tổ tiên cuộn được của iframe ở trang ngoài (admin thường để khung cao theo nội dung). */
export function scrollerOf(doc: Document): { by(dy: number): void; top: number; bottom: number } {
  const win = doc.defaultView!;
  const own = doc.scrollingElement as HTMLElement | null;
  const fe = win.frameElement as HTMLElement | null;
  if (!fe || (own && own.scrollHeight > win.innerHeight + 1)) return { by: (dy) => win.scrollBy(0, dy), top: 0, bottom: win.innerHeight };
  let el: HTMLElement | null = fe.parentElement;
  while (el && !(/(auto|scroll)/.test(getComputedStyle(el).overflowY) && el.scrollHeight > el.clientHeight + 1)) el = el.parentElement;
  const host = el ?? (fe.ownerDocument.scrollingElement as HTMLElement);
  const hostRect = el ? el.getBoundingClientRect() : { top: 0, bottom: fe.ownerDocument.defaultView!.innerHeight };
  const f = fe.getBoundingClientRect();
  // Vùng nhìn thấy của host, đổi sang toạ độ bên trong khung
  return { by: (dy) => host.scrollBy(0, dy), top: hostRect.top - f.top, bottom: hostRect.bottom - f.top };
}

/** Đầu kéo ở vùng 56px sát mép trên / dưới → cuộn một nhịp (nhanh dần theo độ sát mép). Trả y còn nhìn thấy; null = không ở mép. */
export function edgeScroll(doc: Document, y: number): number | null {
  const s = scrollerOf(doc), zone = 56;
  let dy = 0;
  if (y > s.bottom - zone) dy = Math.min(28, 4 + (y - (s.bottom - zone)) / 2);
  else if (y < s.top + zone) dy = -Math.min(28, 4 + ((s.top + zone) - y) / 2);
  if (!dy) return null;
  s.by(dy);
  return Math.max(s.top + 1, Math.min(s.bottom - 1, y));
}

/** Hai chỗ nằm ở hai ô khác nhau của cùng một bảng → việc của bôi đen ô. */
export function acrossCells(store: EditorStore, a: string, b: string): boolean {
  const cellOf = (id: string) => {
    const loc = store.locate(id);
    return loc ? [id, ...[...loc.ancestors].reverse()].find((x) => cellTable(store, x)) ?? null : null;
  };
  const ca = cellOf(a), cb = cellOf(b);
  return !!ca && !!cb && ca !== cb && cellTable(store, ca)!.table.id === cellTable(store, cb)!.table.id;
}

/** Toạ độ có nằm trên phần đang bôi đen không (chuột phải ở đó giữ nguyên vùng chọn). */
export function inTextRange(store: EditorStore, doc: Document, x: number, y: number): boolean {
  const info = store.rangeInfo();
  if (!info) return false;
  const block = (doc.elementFromPoint(x, y) as HTMLElement | null)?.closest<HTMLElement>("[data-ecx-block]")?.dataset.ecxBlock;
  if (block && info.whole.includes(block)) return true;
  const to = textPointAt(store, doc, x, y, info.docId);
  const i = to ? info.texts.findIndex((b) => b.id === to.id) : -1;
  if (i < 0 || !to || to.id !== block) return false;
  return !(to.id === info.from.id && to.offset < info.from.offset) && !(to.id === info.to.id && to.offset > info.to.offset);
}

/** Chuột nằm đúng trên chữ đang bôi đen (không tính khoảng trống cạnh dòng). */
function onSelectedText(store: EditorStore, doc: Document, x: number, y: number): boolean {
  if (!store.getState().range) syncSelection(richViews.get(store.getState().selection.editing ?? ""));
  return store.selectedText().some((s) => [...(domRange(doc, s)?.getClientRects() ?? [])].some((r) => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom));
}

export function useTextSelect(doc: Document, readOnly?: boolean) {
  const { store, ui } = useEditor();
  useEffect(() => {
    if (readOnly) return;
    let stop: (() => void) | null = null;

    /** Điểm neo cho Shift+bấm: đầu kia của vùng đang bôi đen, hoặc con trỏ trong ô đang gõ. Đang chọn khối → không. */
    const currentAnchor = (): TextPoint | null => {
      const { range, selection } = store.getState();
      if (range) return range.anchor;
      if (selection.ids.length || !selection.editing || (ui.activeRich && ui.activeRich !== selection.editing)) return null;
      const sel = syncSelection(richViews.get(selection.editing))?.selection;
      return sel ? { id: selection.editing, offset: sel.anchor } : null;
    };

    /** Theo chuột tới lúc nhả. `anchor` null = neo ở con trỏ mà ô đang gõ vừa đặt; `driving` = khung soạn đang cầm vùng chọn. */
    const track = (start: { x: number; y: number }, origin: { id: string | null; anchor: TextPoint | null; title: HTMLElement | null; docId?: string }, driving: boolean) => {
      let anchor = origin.anchor;
      let last = start, raf = 0;
      const apply = (x: number, y: number) => {
        // Tiêu đề bài là ô riêng: chuột còn trong nó thì để trình duyệt chọn chữ tiêu đề
        if (origin.title && !driving && y <= origin.title.getBoundingClientRect().bottom) return false;
        const to = textPointAt(store, doc, x, y, origin.docId);
        if (!to) return false;
        if (!driving && origin.id && to.id === origin.id) return false;
        if (origin.id && acrossCells(store, origin.id, to.id)) return false;
        if (!anchor) {
          const view = origin.id ? richViews.get(origin.id) : null;
          if (!view) return false;
          anchor = { id: origin.id!, offset: view.state.selection.anchor };
        }
        if (!driving) { driving = true; ui.setSelecting(true); doc.documentElement.classList.add("ecx-text-selecting"); }
        // Chỉ rời ô gõ khi còn ô đang cầm focus: gỡ vùng chọn ở MỖI nhịp chuột làm WebKit mở vùng chọn mới và trả focus vào ô
        if (to.id !== anchor.id && (doc.activeElement as HTMLElement | null)?.matches(FIELD)) leaveFields(doc);
        store.selectText(anchor, to);
        return true;
      };
      // Tự cuộn khi chuột sát mép, rồi cập nhật vùng chọn theo khối mới dưới chuột
      const tick = () => {
        raf = 0;
        if (!driving) return;
        const y = edgeScroll(doc, last.y);
        if (y != null) { apply(last.x, y); raf = requestAnimationFrame(tick); }
      };
      const move = (e: MouseEvent) => {
        if (!(e.buttons & 1)) return end();
        if (!driving && Math.hypot(e.clientX - start.x, e.clientY - start.y) < THRESHOLD) return;
        last = { x: e.clientX, y: e.clientY };
        apply(e.clientX, e.clientY);
        if (!driving) return;
        e.preventDefault();
        if (!raf) raf = requestAnimationFrame(tick);
      };
      // Ảnh kéo được của trình duyệt sẽ nuốt mất mousemove
      const noDrag = (e: Event) => { if (!origin.id) e.preventDefault(); };
      const end = () => {
        if (raf) cancelAnimationFrame(raf);
        doc.removeEventListener("mousemove", move);
        doc.removeEventListener("mouseup", end);
        doc.removeEventListener("dragstart", noDrag);
        doc.documentElement.classList.remove("ecx-text-selecting", "ecx-no-native-select");
        stop = null;
        if (!driving) return;
        if (store.getState().range) leaveFields(doc);
        ui.setSelecting(false);
      };
      doc.addEventListener("mousemove", move);
      doc.addEventListener("mouseup", end);
      doc.addEventListener("dragstart", noDrag);
      stop = end;
    };

    /** Kéo chữ đang bôi đen sang chỗ khác (giữ Alt / Ctrl = nhân bản). Nhả tại chỗ = đặt con trỏ như bấm thường. */
    const dragText = (start: { x: number; y: number }, docId: string) => {
      const root = doc.documentElement, outer = doc.defaultView?.frameElement?.ownerDocument;
      let to: TextPoint | null = null, moved = false, last = start, raf = 0;
      const mark = doc.createElement("div");
      mark.className = "ecx-text-drop";
      mark.setAttribute("data-ecx-ui", "");
      const place = (x: number, y: number) => {
        to = textPointAt(store, doc, x, y, docId);
        const view = to && richViews.get(to.id), win = doc.defaultView!;
        if (!to || !view) return mark.remove();
        const c = view.coordsAtPos(to.offset);
        mark.style.cssText = `left:${c.left + win.scrollX}px;top:${c.top + win.scrollY}px;height:${c.bottom - c.top}px`;
        root.appendChild(mark);
      };
      const tick = () => {
        raf = 0;
        const y = edgeScroll(doc, last.y);
        if (y != null) { place(last.x, y); raf = requestAnimationFrame(tick); }
      };
      const copying = (e: MouseEvent | KeyboardEvent) => e.altKey || e.ctrlKey;
      const move = (e: MouseEvent) => {
        if (!(e.buttons & 1)) return end();
        if (!moved && Math.hypot(e.clientX - start.x, e.clientY - start.y) < THRESHOLD) return;
        if (!moved) { moved = true; ui.setSelecting(true); root.classList.add("ecx-text-dragging"); }
        e.preventDefault();
        last = { x: e.clientX, y: e.clientY };
        root.classList.toggle("is-copy", copying(e));
        place(last.x, last.y);
        if (!raf) raf = requestAnimationFrame(tick);
      };
      const up = (e: MouseEvent) => {
        const target = to, dragged = moved;
        end();
        if (dragged) { if (target) now(() => moveText(store, target, copying(e))); return; }
        const p = textPointAt(store, doc, e.clientX, e.clientY, docId);
        if (p) store.focusText(p.id, p.offset);
      };
      const key = (e: KeyboardEvent) => {
        if (e.key === "Escape" && e.type === "keydown") { e.preventDefault(); e.stopPropagation(); return end(); }
        root.classList.toggle("is-copy", moved && copying(e));
      };
      const listen = (on: "addEventListener" | "removeEventListener") => {
        doc[on]("mousemove", move as EventListener);
        doc[on]("mouseup", up as EventListener);
        for (const d of [doc, outer]) for (const type of ["keydown", "keyup"]) d?.[on](type, key as EventListener, true);
      };
      const end = () => {
        if (raf) cancelAnimationFrame(raf);
        listen("removeEventListener");
        root.classList.remove("ecx-text-dragging", "is-copy");
        mark.remove();
        stop = null;
        if (moved) ui.setSelecting(false);
      };
      listen("addEventListener");
      stop = end;
    };

    const down = (e: MouseEvent) => {
      stop?.();
      // Chuột phải trong vùng bôi đen: không để ô chữ nhận focus (sẽ mất vùng chọn)
      if (e.button === 2 && !e.shiftKey && inTextRange(store, doc, e.clientX, e.clientY)) {
        e.preventDefault();
        e.stopPropagation();
        ui.holdRange = true;
        // Nhả sau khi trình duyệt xử lý xong menu chuột phải
        const release = () => setTimeout(() => { ui.holdRange = false; }, 0);
        doc.addEventListener("contextmenu", release, { once: true });
        return;
      }
      if (e.button !== 0 || e.metaKey || e.ctrlKey || ui.zoomOut) return;
      const target = e.target as HTMLElement;
      if (!target.closest || target.closest(OWN)) return;
      const inField = target.closest<HTMLElement>(FIELD);
      const title = target.closest<HTMLElement>(".ecx-doc-title");
      // Ô nhập khác trong khung (khối plugin…) giữ cách chọn riêng
      if (!inField && !title && target.closest("[contenteditable=true], [contenteditable=plaintext-only]")) return;
      const start = { x: e.clientX, y: e.clientY };
      // Bấm đúp / bấm ba lần để chọn từ, chọn đoạn vẫn là việc của trình duyệt
      if (!e.shiftKey && e.detail < 2 && onSelectedText(store, doc, start.x, start.y)) {
        const loc = store.locate(store.selectedText()[0].id)!;
        e.preventDefault();
        e.stopPropagation();
        return dragText(start, loc.docId);
      }
      const own = inField ? fieldOf(store, inField) : null;
      if (inField && !own) return;

      if (e.shiftKey) {
        const anchor = currentAnchor();
        const loc = anchor && store.locate(anchor.id);
        const to = loc ? textPointAt(store, doc, start.x, start.y, loc.docId) : null;
        if (!anchor || !to || acrossCells(store, anchor.id, to.id)) return;
        e.preventDefault();
        e.stopPropagation();
        if (to.id !== anchor.id) leaveFields(doc);
        store.selectText(anchor, to);
        doc.documentElement.classList.add("ecx-no-native-select");
        return track(start, { id: anchor.id, anchor, title: null, docId: loc!.docId }, true);
      }

      if (own) return track(start, { id: own.id, anchor: null, title: null, docId: own.docId }, false);
      // Khối đang chọn mà kéo được từ chỗ trống (ảnh, khoảng cách… không có chữ) → để kéo đổi chỗ
      if (target.closest("[data-ecx-block]")?.hasAttribute("data-ecx-grab")) return;
      const titleStart = title ? textPointAt(store, doc, 0, -1e6, store.activeDocId) : null;
      const anchor = title ? titleStart && { id: titleStart.id, offset: 0 } : textPointAt(store, doc, start.x, start.y);
      const loc = anchor && store.locate(anchor.id);
      if (!anchor || !loc) return;
      // Chặn trình duyệt tự bôi đen từ chỗ trống (vệt chọn chạy song song với vùng chọn của khung soạn)
      if (!title) doc.documentElement.classList.add("ecx-no-native-select");
      track(start, { id: null, anchor, title, docId: loc.docId }, false);
    };
    // Giữ Shift (sắp Shift+bấm): cất thanh công cụ nổi để bấm được vào dòng chữ nó đang che
    const shift = (e: KeyboardEvent) => { if (e.key === "Shift" && !stop) ui.setSelecting(e.type === "keydown"); };
    const drop = () => { if (!stop) ui.setSelecting(false); };
    const outer = doc.defaultView?.frameElement?.ownerDocument;
    doc.addEventListener("mousedown", down, true);
    doc.addEventListener("keydown", shift, true);
    doc.addEventListener("keyup", shift, true);
    outer?.addEventListener("keyup", shift, true);
    window.addEventListener("blur", drop);
    return () => {
      stop?.();
      drop();
      doc.removeEventListener("mousedown", down, true);
      doc.removeEventListener("keydown", shift, true);
      doc.removeEventListener("keyup", shift, true);
      outer?.removeEventListener("keyup", shift, true);
      window.removeEventListener("blur", drop);
    };
  }, [doc, store, ui, readOnly]);
}

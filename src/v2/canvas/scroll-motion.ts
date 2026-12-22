import type { BlockStyle } from "@ecomcx/ecomweb-content";
import { flatten } from "../core/ops";
import type { EditorStore } from "../core/store";

/** Hiệu ứng khi cuộn tới, chạy ngay trong khung soạn. Khối không bao giờ bị ẩn chờ (chỉ website mới ẩn trước khi cuộn tới). */
export type Motion = NonNullable<BlockStyle["motion"]>;
const DURATION_MS = { fast: 300, normal: 600, slow: 1000 } as const;
const motionOf = (attrs: unknown) => (attrs as { style?: BlockStyle } | undefined)?.style?.motion;
const timers = new WeakMap<HTMLElement, number>();

/** Chạy lại hiệu ứng cuộn của một khối: gỡ rồi đặt lại `is-in` (CSS của khối gắn animation vào `.is-in`). */
export function previewMotion(el: HTMLElement | null, m: Motion | undefined): number {
  if (!el || !m?.in) return 0;
  window.clearTimeout(timers.get(el));
  el.classList.remove("is-in");
  void el.offsetWidth; // đo lại để trình duyệt khởi động lại animation
  el.classList.add("is-in");
  const total = (m.durationMs ?? DURATION_MS[m.duration ?? "normal"]) + (m.delay ?? 0) + (m.stagger ? 12 * (m.staggerStep ?? 80) : 0) + 100;
  timers.set(el, window.setTimeout(() => el.classList.remove("is-in"), total));
  return total;
}

/** Khối có hiệu ứng trong danh sách id (cả khối con); không nêu id = mọi khối có hiệu ứng. */
export function motionBlocks(store: EditorStore, ids?: string[]): Array<{ id: string; motion: Motion }> {
  const all = Object.values(store.getState().docs).flatMap((d) => flatten(d.blocks));
  return all.flatMap((b) => {
    const motion = motionOf(b.attrs);
    return motion?.in && (!ids || ids.some((id) => id === b.id || store.locate(b.id)?.ancestors.includes(id))) ? [{ id: b.id, motion }] : [];
  });
}

/** Cuộn khối vào khung soạn thì chạy hiệu ứng như trên website; ra hẳn khỏi màn hình rồi cuộn lại thì chạy lại. */
export function watchScrollMotion(doc: Document, store: EditorStore): () => void {
  const win = doc.defaultView;
  if (!win?.IntersectionObserver) return () => {};
  const seen = new Map<Element, { motion: Motion; out: boolean }>();
  const io = new win.IntersectionObserver((entries) => {
    for (const e of entries) {
      const hit = seen.get(e.target), el = e.target as HTMLElement;
      if (!hit || el.classList.contains("is-in")) continue;
      if (!e.isIntersecting) { hit.out = true; continue; }
      if (!hit.out) continue; // đã thấy sẵn lúc mở bài / vừa đặt hiệu ứng
      hit.out = false;
      // Đang chạy thì khối tự xê dịch, vị trí đo không đáng tin: chạy xong đo lại từ đầu
      win.setTimeout(() => { if (seen.has(el)) { io.unobserve(el); io.observe(el); } }, previewMotion(el, hit.motion) + 50);
    }
  }, { rootMargin: "0px 0px -8% 0px" });
  const sync = () => {
    const now = new Set<Element>();
    for (const { id, motion } of motionBlocks(store)) {
      const el = doc.querySelector(`[data-ecx-block="${CSS.escape(id)}"]`);
      if (!el) continue;
      now.add(el);
      const hit = seen.get(el);
      if (hit) hit.motion = motion; else { seen.set(el, { motion, out: false }); io.observe(el); }
    }
    for (const el of seen.keys()) if (!now.has(el)) { seen.delete(el); io.unobserve(el); }
  };
  let timer = win.setTimeout(sync, 300);
  const off = store.subscribe(() => { win.clearTimeout(timer); timer = win.setTimeout(sync, 300); });
  return () => { off(); win.clearTimeout(timer); io.disconnect(); };
}

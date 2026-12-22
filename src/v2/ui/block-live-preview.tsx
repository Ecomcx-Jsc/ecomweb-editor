import { CONTENT_VERSION } from "@ecomcx/ecomweb-content";
import { Blocks } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ComponentType, ReactNode } from "react";
import { useEditor, type EditorContextValue } from "../context";
import type { BNode } from "../core/model";
import { EditorStore } from "../core/store";

/**
 * Thẻ xem trước khi rê chuột ở bảng chèn: vùng trên là khối mẫu vẽ THẬT bằng khung soạn chỉ xem (đồng hồ chạy, thẻ, tab… hiện y như sau khi chèn),
 * dưới là biểu tượng, tên, mô tả, nhóm, nguồn. MỘT khung xem trước dùng lại cho mọi khối (đổi nội dung trong store, không dựng lại iframe);
 * khối đã đo thì nhớ chiều cao → hiện ngay. Đợi một nhịp để rê qua nhanh không dựng gì.
 */
type PreviewValue = { version: number; blocks: unknown[] };
type PreviewRenderer = (ctx: EditorContextValue, value: PreviewValue, store?: EditorStore) => ReactNode;
let moduleRenderer: PreviewRenderer | null = null;
/** Tầng editor đăng ký cách vẽ khung xem trước ngay khi nạp module (ui không import editor): không phụ thuộc lúc gán trong render. */
export function setPreviewRenderer(r: PreviewRenderer) { moduleRenderer = r; }
export const renderPreview: PreviewRenderer = (ctx, value, store) => moduleRenderer?.(ctx, value, store) ?? null;

export const CARD_W = 360;
const PAD = 14;          // lề trong đều của vùng xem trước
const VW = 400;          // bề ngang "thật" của khung soạn trước khi thu nhỏ
/** Khối dàn nhiều cột / lưới: cần khung rộng hơn kẻo CSS website xếp chồng như trên điện thoại. */
const WIDE = new Set(["columns", "gallery", "testimonials", "query", "group/row", "group/grid"]);
const widthOf = (key: string) => (WIDE.has(key) || WIDE.has(key.split("/")[0]) ? 560 : VW);
const MIN_H = 84, MAX_H = 240;
const EMPTY: PreviewValue = { version: CONTENT_VERSION, blocks: [] };
const heights = new Map<string, number>();   // chiều cao nội dung đã đo (px thật) theo khối
const nodes = new Map<string, BNode>();      // khối mẫu đã dựng

/** Bố cục vùng xem trước: thu theo bề ngang thẻ, kẹp chiều cao, nội dung quá cao thì thu thêm cho vừa; trả toạ độ để căn giữa. */
export function fitPreview(contentH: number, vw = VW) {
  const ch = Math.max(1, contentH);
  let s = (CARD_W - 2 * PAD) / vw;
  let stageH = ch * s + 2 * PAD;
  if (stageH > MAX_H) { s = (MAX_H - 2 * PAD) / ch; stageH = MAX_H; }
  stageH = Math.max(MIN_H, stageH);
  return { s, stageH: Math.round(stageH), w: vw * s, h: ch * s, left: (CARD_W - vw * s) / 2, top: (stageH - ch * s) / 2 };
}

export interface PreviewTarget { key: string; title: string; description?: string; icon?: ComponentType<{ className?: string }>; category: string; source?: string; create(): BNode }

export function BlockPreviewCard({ target, anchor }: { target: PreviewTarget | null; anchor: { left: number; y: number } | null }) {
  const ctx = useEditor();
  const { labels } = ctx;
  const last = useRef<PreviewTarget | null>(null);
  if (target) last.current = target;
  const t = target ?? last.current;
  const store = useMemo(() => new EditorStore({ kind: "pattern-preview", blocks: [] }), []);
  const render = moduleRenderer ? (v: PreviewValue) => moduleRenderer!(ctx, v, store) : null;
  const [ready, setReady] = useState(false);
  const [contentH, setContentH] = useState(120);
  const page = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const key = target?.key;
  const createRef = useRef(target?.create);
  createRef.current = target?.create;

  useEffect(() => {
    if (!key) return;
    setReady(false);
    let stop = false, poll = 0;
    const known = heights.get(key);
    if (known) setContentH(known);
    const start = setTimeout(() => {
      try {
        let node = nodes.get(key);
        if (!node) { node = createRef.current!(); nodes.set(key, node); }
        store.putDoc({ id: "root", kind: "pattern-preview", blocks: [node] });
      } catch (e) { console.warn("[ecomweb-editor] xem trước khối lỗi", key, e); return; }
      const t0 = performance.now();
      const id = store.getState().docs.root.blocks[0]?.id;
      const read = () => {
        if (stop) return;
        const doc = page.current?.querySelector("iframe")?.contentDocument;
        const col = doc?.querySelector(".ecx-canvas-col");
        // Khối mới đã nằm trong khung (không còn là khối của lần rê trước) → đo và hiện; vẫn theo dõi thêm để bắt ảnh / phông tải muộn
        if (col && id && doc!.querySelector(`[data-ecx-block="${id}"]`)) {
          const h = Math.ceil(col.getBoundingClientRect().height);
          if (h > 0) { setContentH(h); heights.set(key, h); setReady(true); }
        }
        if (performance.now() - t0 < 1800) poll = window.setTimeout(read, 50);
      };
      poll = window.setTimeout(read, 20);
    }, known ? 30 : 110);
    return () => { stop = true; clearTimeout(start); clearTimeout(poll); };
  }, [key, store]);

  const vw = widthOf(t?.key ?? "");
  const fit = fitPreview(contentH, vw);
  // Thẻ không tràn màn hình: đặt theo hàng đang rê, đẩy lên nếu thấp hơn đáy
  useLayoutEffect(() => {
    const el = card.current;
    if (!el || !anchor) return;
    const h = el.offsetHeight;
    el.style.left = `${Math.round(Math.max(8, Math.min(anchor.left, window.innerWidth - CARD_W - 8)))}px`;
    el.style.top = `${Math.round(Math.max(8, Math.min(anchor.y, window.innerHeight - h - 8)))}px`;
  }, [anchor, t?.key, fit.stageH, t?.description]);

  if (!t) return null;
  const Icon = t.icon ?? Blocks;
  const cat: Record<string, string> = { text: labels.catText, media: labels.catMedia, design: labels.catDesign, widgets: labels.catWidgets, theme: labels.catTheme, embed: labels.catEmbed };
  return (
    <div ref={card} className="ecx-block-preview" role="tooltip" id="ecx-block-preview-tip" data-open={target ? "" : undefined} hidden={!target} style={{ width: CARD_W }}>
      <div className="ecx-block-preview-live" aria-hidden="true" style={{ height: fit.stageH }}>
        <div ref={page} className="ecx-bp-page" data-ready={ready ? "" : undefined} style={{ width: fit.w, height: fit.h, left: fit.left, top: fit.top }}>
          <div className="ecx-block-preview-live-inner ecx-lib-preview-inner" style={{ width: vw, height: contentH, transform: `scale(${fit.s})` }}>{render?.(EMPTY)}</div>
        </div>
      </div>
      <div className="ecx-bp-body">
        <div className="ecx-bp-head">
          <span className="ecx-bp-ico"><Icon className="ecx-icon" /></span>
          <strong>{t.title}</strong>
        </div>
        {t.description && <p className="ecx-bp-desc">{t.description}</p>}
        <div className="ecx-bp-meta">
          <span className="ecx-bp-chip">{cat[t.category] ?? t.category}</span>
          <span className="ecx-bp-chip">{t.source === "plugin" ? labels.sourcePlugin : labels.sourceCore}</span>
          <span className="ecx-bp-hint">{labels.previewInsertHint}</span>
        </div>
      </div>
    </div>
  );
}

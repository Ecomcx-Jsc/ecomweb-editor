import type { TextPoint } from "../core/store";
import { richViews } from "../text/rich-text";

type Win = Window & { Highlight?: new (...r: Range[]) => unknown; CSS: { highlights?: Map<string, unknown> } };
export type TextSpan = { id: TextPoint["id"]; field?: string; from: number; to: number };

/** Đoạn chữ của một ô gõ trên khung soạn; null = ô chưa vẽ. */
export function domRange(doc: Document, s: TextSpan): Range | null {
  const view = richViews.get(s.field ? `${s.id}#${s.field}` : s.id);
  if (!view) return null;
  try {
    const size = view.state.doc.content.size, r = doc.createRange();
    const start = view.domAtPos(Math.min(s.from, size)), end = view.domAtPos(Math.min(s.to, size));
    r.setStart(start.node, start.offset);
    r.setEnd(end.node, end.offset);
    return r;
  } catch { return null; }
}

/** Tô các đoạn chữ mà không đổi DOM của ô gõ (CSS: `::highlight(name)`). Trình duyệt chưa có Highlight: vẽ lớp phủ theo từng dòng, class `name-rect` (`nativeOnly` = thôi không vẽ). */
export function paintRanges(doc: Document, name: string, spans: readonly TextSpan[], nativeOnly = false): () => void {
  const win = doc.defaultView as Win | null;
  const ranges = spans.map((s) => domRange(doc, s)).filter((r): r is Range => !!r);
  const highlights = win?.CSS?.highlights;
  if (highlights && win?.Highlight) {
    if (ranges.length) highlights.set(name, new win.Highlight(...ranges));
    return () => { highlights.delete(name); };
  }
  if (nativeOnly) return () => {};
  const overlay = ranges.flatMap((r) => [...r.getClientRects()].map((box) => {
    const el = doc.createElement("div");
    el.className = `${name}-rect`;
    el.style.cssText = `left:${box.left + win!.scrollX}px;top:${box.top + win!.scrollY}px;width:${box.width}px;height:${box.height}px`;
    doc.documentElement.appendChild(el);
    return el;
  }));
  return () => { for (const el of overlay) el.remove(); };
}

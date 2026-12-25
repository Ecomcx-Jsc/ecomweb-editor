import { useLayoutEffect, useRef, useState, type PointerEvent } from "react";
import { createPortal } from "react-dom";
import { useEditor, useEditorState, useUiTick } from "../context";
import type { TextPoint } from "../core/store";
import { leaveFields } from "../text/range-focus";
import { richViews } from "../text/rich-text";
import { acrossCells, edgeScroll, textPointAt } from "./text-select";

const SIZE = 44;

/**
 * Hai tay nắm ở hai đầu vùng chữ chọn qua nhiều khối, cho màn cảm ứng: tay nắm của máy không kéo qua đoạn khác được
 * (mỗi đoạn là một ô gõ riêng). Kéo về lại trong một đoạn: nhả tay mới thu vùng chọn về đoạn đó.
 */
export function RangeHandles({ doc }: { doc: Document }) {
  const { store, ui } = useEditor();
  const range = useEditorState((s) => s.range);
  const tick = useUiTick();
  const [spots, setSpots] = useState<Array<{ x: number; y: number; start: boolean }> | null>(null);
  /** Tay nắm nào đang giữ điểm neo. Kéo tay nắm neo thì hai đầu đổi vai, phần tử dưới ngón tay phải giữ nguyên. */
  const anchorAt = useRef(0);
  const drag = useRef<{ fixed: TextPoint; dx: number; dy: number; x: number; y: number; raf: number; rest: TextPoint | null } | null>(null);
  const coarse = typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;

  const caret = (p: TextPoint) => {
    const view = richViews.get(p.id);
    return view ? view.coordsAtPos(Math.min(p.offset, view.state.doc.content.size)) : null;
  };
  useLayoutEffect(() => {
    if (!coarse || !range) return setSpots(null);
    const place = () => {
      const from = store.rangeInfo()?.from, win = doc.defaultView!;
      const next = [0, 1].map((i) => {
        const p = i === anchorAt.current ? range.anchor : range.head, c = caret(p);
        return c && { x: Math.round(c.left + win.scrollX), y: Math.round(c.bottom + win.scrollY), start: p === from };
      });
      const both = next[0] && next[1] ? [next[0], next[1]] : null;
      setSpots((old) => (JSON.stringify(old) === JSON.stringify(both) ? old : both));
    };
    place();
    const ro = new ResizeObserver(place);
    ro.observe(doc.body);
    return () => ro.disconnect();
  }, [range, tick, coarse, doc, store]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!spots || !range) return null;

  const apply = (x: number, y: number) => {
    const d = drag.current!;
    const to = textPointAt(store, doc, x + d.dx, y + d.dy, store.locate(d.fixed.id)?.docId);
    if (!to || acrossCells(store, d.fixed.id, to.id)) return;
    d.rest = to.id === d.fixed.id ? to : null;
    if (!d.rest) store.selectText(d.fixed, to);
  };
  const tickScroll = () => {
    const d = drag.current;
    if (!d) return;
    d.raf = 0;
    const y = edgeScroll(doc, d.y);
    if (y != null) { apply(d.x, y); d.raf = requestAnimationFrame(tickScroll); }
  };
  const down = (i: number) => (e: PointerEvent<HTMLElement>) => {
    if (drag.current || e.button) return;
    e.preventDefault();
    e.stopPropagation();
    const [fixed, moving] = i === anchorAt.current ? [range.head, range.anchor] : [range.anchor, range.head];
    const c = caret(moving);
    if (!c) return;
    anchorAt.current = 1 - i;
    // Ngón tay nắm phía dưới dòng chữ: giữ khoảng cách đó để dòng đang chọn không bị ngón tay che
    drag.current = { fixed, dx: c.left - e.clientX, dy: (c.top + c.bottom) / 2 - e.clientY, x: e.clientX, y: e.clientY, raf: 0, rest: null };
    e.currentTarget.setPointerCapture(e.pointerId);
    ui.setSelecting(true);
    store.selectText(fixed, moving);
  };
  const move = (e: PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    d.x = e.clientX;
    d.y = e.clientY;
    apply(d.x, d.y);
    if (!d.raf) d.raf = requestAnimationFrame(tickScroll);
  };
  const end = () => {
    const d = drag.current;
    if (!d) return;
    cancelAnimationFrame(d.raf);
    drag.current = null;
    ui.setSelecting(false);
    if (d.rest) store.selectText(d.fixed, d.rest);
    else leaveFields(doc);
  };
  const width = doc.documentElement.clientWidth;
  return createPortal(spots.map((s, i) => (
    <div key={i} className={s.start ? "ecx-range-handle is-start" : "ecx-range-handle"} data-ecx-ui="" aria-hidden="true" contentEditable={false}
      style={{ left: Math.max(0, Math.min(width - SIZE, s.x - SIZE / 2)), top: s.y }}
      onPointerDown={down(i)} onPointerMove={move} onPointerUp={end} onPointerCancel={end} />
  )), doc.body);
}

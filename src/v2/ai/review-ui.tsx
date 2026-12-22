import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { CONTENT_VERSION, type RichNode } from "@ecomcx/ecomweb-content";
import { docFromBlocks } from "../core/model";
import { useEditor } from "../context";
import { renderPreview } from "../ui/block-live-preview";
import { coverTop, findInspectorField, revealControl } from "./fx";
import { shortLabel } from "./describe";
import { reviewGroups, type ReviewGroup, type ReviewItem } from "./groups";
import { blocksBefore, discardChange, discardGroup, discardItem, keepAll, keepGroup, pruneChanges, undoAll } from "./review";

/** Danh sách thay đổi AI đang chờ duyệt + các việc làm được với nó. Thanh trong khung chat và các dấu trên bài dùng chung. */
export function useAiReview() {
  const ctx = useEditor();
  const { ui, store, registry, labels } = ctx;
  const version = useSyncExternalStore(ui.subscribeAiReview, ui.getAiReviewVersion, ui.getAiReviewVersion);
  const docs = useSyncExternalStore((l) => store.subscribe(l), () => store.getState().docs, () => store.getState().docs);
  const session = ui.aiSession;
  const lang = labels.aiOpsKeep === "Keep" ? "en" : "vi";
  const full = { store, registry, ui, lang };
  const groups = useMemo(() => reviewGroups({ store, registry, lang }, session), [version, docs, session, store, registry, lang]); // eslint-disable-line react-hooks/exhaustive-deps
  const focus = ui.aiFocus;
  const group = focus ? groups.find((g) => g.id === focus.group) : undefined;
  const item = focus?.item ? group?.items.find((x) => x.id === focus.item) : undefined;
  /** Mọi thay đổi theo thứ tự danh sách: ‹ › đi hết từng cái. */
  const steps = groups.flatMap((g) => (g.items.length ? g.items.map((x) => ({ group: g.id, item: x.id as string | undefined })) : [{ group: g.id, item: undefined as string | undefined }]));
  const open = (g: string, x?: string, at = 0) => ui.setAiFocus({ group: g, item: x, at });
  /** Đang soi một dòng (chưa chọn thiết lập) thì ‹ › sang dòng kế; đang soi một thiết lập thì sang thiết lập kế. */
  const list = item ? steps : groups.map((g) => ({ group: g.id, item: undefined as string | undefined }));
  const at = Math.max(0, list.findIndex((s) => s.group === focus?.group && s.item === item?.id));
  const go = (d: number) => { const s = list[(at + d + list.length) % list.length]; if (s) open(s.group, s.item); };
  /** Trả lại / giữ xong thì sang chỗ kế tiếp, hết thì thôi. */
  const after = (run: () => void) => {
    const next = list[at + 1] ?? list[at - 1];
    run();
    const left = reviewGroups({ store, registry, lang }, ui.aiSession);
    const g = next && left.find((x) => x.id === next.group);
    ui.setAiFocus(focus && g ? { group: g.id, item: g.items.find((x) => x.id === next.item)?.id, at: 0 } : null);
  };
  return { groups, count: groups.reduce((n, g) => n + g.blockIds.length, 0), steps: steps.length, focus, group, item, at, total: list.length, showBefore: ui.aiShowBefore, session,
    open, go, close: () => ui.setAiFocus(null),
    move: (to: number) => { if (focus && group) ui.setAiFocus({ ...focus, at: (to + group.blockIds.length) % group.blockIds.length }); },
    setShowBefore: (v: boolean) => ui.setAiShowBefore(v),
    keep: (g: ReviewGroup) => session && after(() => keepGroup(full, session, g)),
    discard: (g: ReviewGroup) => session && after(() => discardGroup(full, session, g)),
    discardItem: (g: ReviewGroup, x: ReviewItem) => session && after(() => discardItem(full, session, g, x)),
    keepAll: () => { if (session) { keepAll(full, session); ui.setAiShowBefore(false); ui.setAiFocus(null); } },
    discardAll: () => { if (session) { undoAll(full, session); ui.setAiShowBefore(false); ui.setAiFocus(null); } } };
}

/** Khung của đoạn chữ [từ, đến) trong khối, toạ độ trang ngoài; chữ cũ gạch bỏ (chỉ để xem) không tính. */
function textRects(el: HTMLElement, ranges: Array<[number, number]>, frame: HTMLIFrameElement): DOMRect[] {
  const f = frame.getBoundingClientRect(), k = f.width / (frame.offsetWidth || f.width) || 1;
  const walker = el.ownerDocument.createTreeWalker(el, 4, { acceptNode: (n) => (n.parentElement?.closest(".ecx-ai-diff-remove") ? 2 : 1) });
  const out: DOMRect[] = [];
  let pos = 0;
  for (let n = walker.nextNode() as Text | null; n; n = walker.nextNode() as Text | null) {
    const len = n.data.length;
    for (const [a, b] of ranges) {
      const from = Math.max(a, pos), to = Math.min(b, pos + len);
      if (from >= to) continue;
      const r = el.ownerDocument.createRange(); r.setStart(n, from - pos); r.setEnd(n, to - pos);
      for (const q of Array.from(r.getClientRects())) out.push(new DOMRect(f.left + q.left * k, f.top + q.top * k, q.width * k, q.height * k));
    }
    pos += len;
  }
  return out;
}
const union = (rects: DOMRect[]) => {
  const l = Math.min(...rects.map((r) => r.left)), t = Math.min(...rects.map((r) => r.top));
  return new DOMRect(l, t, Math.max(...rects.map((r) => r.right)) - l, Math.max(...rects.map((r) => r.bottom)) - t);
};
const MAX_SPOTS = 40;

/** Dấu trên bài: vạch cạnh khối AI đã đổi, vạch ở rãnh cuộn, và khung sáng đúng chỗ khi bấm xem một thay đổi. */
export function AiReview() {
  const ctx = useEditor();
  const { ui, store, labels } = ctx;
  const review = useAiReview();
  const { groups, session, focus, group, item } = review;
  const full = { store, registry: ctx.registry, ui };
  const layer = useRef<HTMLDivElement | null>(null);
  const pill = useRef<HTMLDivElement | null>(null);
  const tag = useRef<HTMLSpanElement | null>(null);
  const [field, setField] = useState<HTMLElement | null>(null);
  const targets = useMemo(() => {
    if (!group) return [];
    if (item && !(group.blockIds.length > 1)) return item.spots;
    const id = group.blockIds[Math.min(focus?.at ?? 0, group.blockIds.length - 1)];
    return id ? [id] : [];
  }, [group, item, focus?.at]);
  const targetKey = targets.join(" ");

  // Vị trí: một vòng rAF chỉ ghi transform / kích thước (không vẽ lại React)
  useEffect(() => {
    if (!groups.length) return;
    let raf = 0;
    const put = (el: HTMLElement, r: DOMRect, f: DOMRect) => { el.style.transform = `translate3d(${r.left - f.left}px,${r.top - f.top}px,0)`; el.style.width = `${r.width}px`; el.style.height = `${r.height}px`; };
    const tick = () => {
      raf = requestAnimationFrame(tick);
      const f = ui.canvasFrame?.getBoundingClientRect(), box = layer.current, doc = ui.canvasDoc, sc = doc?.scrollingElement;
      if (!f || !box || !sc) return;
      box.style.transform = `translate3d(${f.left}px,${f.top}px,0)`; box.style.width = `${f.width}px`; box.style.height = `${Math.max(0, Math.min(f.bottom, coverTop()) - f.top)}px`; // tấm chat che đáy (điện thoại): không vẽ đè lên nó
      const marks: Array<{ el: HTMLElement; top: number; bottom: number }> = [];
      const total = Math.max(sc.scrollHeight, 1), h = f.height - 8;
      const rail = new Map(Array.from(box.querySelectorAll<HTMLElement>(".ecx-ai-mark"), (m) => [m.dataset.id, m] as const));
      for (const side of Array.from(box.querySelectorAll<HTMLElement>(".ecx-ai-side"))) {
        const id = side.dataset.id!, r = ui.blockRect(id), vis = !!r && r.bottom > f.top && r.top < f.bottom;
        side.style.visibility = vis ? "visible" : "hidden";
        if (r && vis) put(side, new DOMRect(Math.max(f.left + 2, r.left - 12), r.top, 4, r.height), f);
        const m = rail.get(id), e = ui.blockEl(id)?.getBoundingClientRect();
        if (m && e) marks.push({ el: m, top: ((e.top + sc.scrollTop) / total) * h, bottom: ((e.bottom + sc.scrollTop) / total) * h }); else if (m) m.style.visibility = "hidden";
      }
      // vạch rãnh cuộn sát nhau (< 10px) gộp thành một
      marks.sort((a, b) => a.top - b.top);
      let lead: (typeof marks)[number] | null = null;
      for (const m of marks) {
        if (lead && m.top - lead.bottom < 10) { lead.bottom = Math.max(lead.bottom, m.bottom); m.el.style.visibility = "hidden"; lead.el.style.height = `${Math.max(10, lead.bottom - lead.top)}px`; }
        else { lead = m; m.el.style.visibility = "visible"; m.el.style.transform = `translate3d(${f.width - 11}px,${m.top + 4}px,0)`; m.el.style.height = `${Math.max(10, m.bottom - m.top)}px`; }
      }
      // khung sáng đúng chỗ
      const spots = Array.from(box.querySelectorAll<HTMLElement>(".ecx-ai-spot"));
      if (!spots.length) return;
      const rects = targets.slice(0, MAX_SPOTS).flatMap((id) => {
        const el = ui.blockEl(id), range = item?.ranges?.[id];
        if (el && range && ui.canvasFrame) { const t = textRects(el, range, ui.canvasFrame).filter((r) => r.width > 0); if (t.length) return t; }
        const r = ui.blockRect(id); return r ? [r] : [];
      });
      const whole = !rects.length ? null : union(rects);
      const shown = whole && (item?.whole !== false || rects.length > spots.length) ? [whole] : rects;
      spots.forEach((s, i) => { const r = shown[i]; s.style.visibility = r ? "visible" : "hidden"; if (r) put(s, new DOMRect(r.left - 3, r.top - 3, r.width + 6, r.height + 6), f); });
      const p = pill.current, t = tag.current;
      if (whole && p && t) {
        const seen = Math.min(f.bottom, coverTop()) - f.top; // phần nhìn thấy (trên tấm chat ở điện thoại)
        const on = whole.bottom > f.top && whole.top < f.top + seen;
        p.style.visibility = t.style.visibility = on ? "visible" : "hidden";
        const x = Math.max(8, Math.min(whole.left - f.left - 3, f.width - p.offsetWidth - 20)), above = whole.top - f.top - p.offsetHeight - 10;
        p.style.transform = `translate3d(${x}px,${above >= 6 ? above : Math.min(whole.bottom - f.top + 10, seen - p.offsetHeight - 8)}px,0)`;
        const under = whole.bottom - f.top + 8 + (above >= 6 ? 0 : p.offsetHeight + 8);
        t.style.transform = `translate3d(${Math.max(8, Math.min(whole.left - f.left - 3, f.width - t.offsetWidth - 20))}px,${Math.min(under, seen - t.offsetHeight - 6)}px,0)`;
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [groups, targets, item, ui]);

  // Bấm xem một thay đổi: cuộn tới đúng chỗ, con trỏ AI bay tới, mở đúng ô thiết lập
  useEffect(() => {
    setField(null);
    document.documentElement.toggleAttribute("data-ecx-ai-focus", !!focus);
    if (!focus || !group || !targets.length) return;
    let live = true;
    const block = group.blockIds.length > 1 ? targets[0] : item?.blockIds[0] ?? targets[0];
    void revealControl(ui, block, item?.key ?? "", item?.tab ?? "settings", true).then((f) => { if (live) setField(f); });
    return () => { live = false; };
  }, [focus?.group, focus?.item, targetKey]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => document.documentElement.removeAttribute("data-ecx-ai-focus"), []);
  useEffect(() => {
    if (!field) return;
    field.setAttribute("data-ecx-ai-was", "");
    // Bảng thiết lập vẽ lại (đổi tab, gấp mục) → tìm lại ô
    const timer = window.setInterval(() => { if (!field.isConnected) setField(item?.key ? findInspectorField(item.key) : null); }, 250);
    return () => { window.clearInterval(timer); field.removeAttribute("data-ecx-ai-was"); };
  }, [field, item?.key]);

  // Chỗ đang soi không còn, hoặc người dùng chọn chỗ khác / nhấn Esc → thôi soi. ← → sang chỗ kế
  useEffect(() => { if (focus && !group) ui.setAiFocus(null); }, [focus, group, ui]);
  useEffect(() => { if (ui.aiShowBefore && !groups.length) ui.setAiShowBefore(false); }, [groups.length, ui]);
  useEffect(() => {
    if (!focus || !group) return;
    const mine = new Set([...group.blockIds, ...group.items.flatMap((x) => [...x.blockIds, ...x.spots])]);
    const off = store.subscribe(() => { const ids = store.currentIds; if (ids.length && !ids.some((id) => mine.has(id))) ui.setAiFocus(null); });
    const key = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (e.key === "Escape") { e.stopPropagation(); ui.setAiFocus(null); }
      else if ((e.key === "ArrowRight" || e.key === "ArrowLeft") && !el?.closest?.('input, textarea, select, [contenteditable="true"], [role="tab"], [role="radio"], [role="slider"]')) { e.preventDefault(); review.go(e.key === "ArrowRight" ? 1 : -1); }
    };
    const docs = [document, ui.canvasDoc];
    for (const d of docs) d?.addEventListener("keydown", key, true);
    return () => { off(); for (const d of docs) d?.removeEventListener("keydown", key, true); };
  }); // vòng nào cũng gắn lại: `review.go` luôn là bản mới

  // Người dùng hoàn tác (Ctrl+Z) / xoá tay → bỏ dấu của khối không còn
  useEffect(() => {
    if (!session) return;
    let t = 0;
    const off = store.subscribe(() => { cancelAnimationFrame(t); t = requestAnimationFrame(() => pruneChanges(full, session)); });
    return () => { off(); cancelAnimationFrame(t); };
  }, [session, store]); // eslint-disable-line react-hooks/exhaustive-deps
  // Lưu / đăng = Giữ tất cả
  useEffect(() => {
    if (!session) { ui.keepAiChanges = null; return; }
    ui.keepAiChanges = () => { ui.setAiFocus(null); ui.setAiShowBefore(false); keepAll(full, session); };
    return () => { ui.keepAiChanges = null; };
  }, [session, ui]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (session) session.restore = (c) => void discardChange(full, session, c); }, [session]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!session || !groups.length) return null;
  const was = item ? (item.before === "—" ? labels.aiReviewUnset : labels.aiReviewWas.replace("{v}", item.before)) : "";
  const undo = () => (item && group ? review.discardItem(group, item) : group && review.discard(group));
  const only = groups.length === 1 ? groups[0] : null;
  return (
    <div className="ecx-ai-review" data-ecx-ai-ui="">
      <div className="ecx-ai-stage" ref={layer}>
        {groups.flatMap((g) => g.blockIds.map((id) => <span key={id} data-id={id} className={g.latest ? "ecx-ai-side" : "ecx-ai-side is-old"} aria-hidden="true" />))}
        {groups.flatMap((g) => g.blockIds.map((id, i) => (
          <button key={id} type="button" className="ecx-ai-mark" data-id={id} data-ecx-ai-mark={g.kind} aria-label={labels.aiOpsMarker.replace("{kind}", g.name)} onClick={() => review.open(g.id, undefined, i)} />
        )))}
        {group && !review.showBefore && (<div key={`${focus!.group}:${focus!.item ?? ""}:${focus!.at}`}>
          {(item?.whole === false ? targets.slice(0, MAX_SPOTS) : [0]).map((_, i) => <span key={i} className={item?.whole === false ? "ecx-ai-spot" : "ecx-ai-spot is-one"} aria-hidden="true" />)}
          <span ref={tag} className="ecx-ai-tag">{item ? <>{item.place && `${item.place} · `}{item.label}{!item.text && <>: {item.colors?.after && <i style={{ background: item.colors.after }} />}{item.after}</>} · {was}</> : [group.name, group.kind === "insert" ? labels.aiReviewNew : ""].filter(Boolean).join(" · ")}</span>
          <div ref={pill} className="ecx-ai-pill" role="group" aria-label={group.name}>
            <button type="button" data-act="prev" aria-label={labels.aiOpsPrev} onClick={() => review.go(-1)}><ChevronLeft aria-hidden="true" /></button>
            <span>{review.at + 1}/{review.total}</span>
            <button type="button" data-act="next" aria-label={labels.aiOpsNext} onClick={() => review.go(1)}><ChevronRight aria-hidden="true" /></button>
            <i aria-hidden="true" />
            <button type="button" data-act="discard" onClick={undo}>{item ? labels.aiReviewUndoOne : labels.aiReviewUndo}</button>
            {!item && <button type="button" data-act="keep" className="is-primary" onClick={() => review.keep(group)}>{labels.aiOpsKeep}</button>}
          </div>
        </div>)}
        {review.showBefore && <BeforeView label={labels.aiReviewBefore} back={labels.aiReviewBack} />}
      </div>
      {field && item && createPortal(
        <span className="ecx-ai-was" data-ecx-ai-ui="">{labels.aiReviewByAi} · {was}<button type="button" onClick={(e) => { e.preventDefault(); e.stopPropagation(); undo(); }}>{labels.aiReviewUndo}</button></span>, field)}
      {!ui.aiDocked && (
        <div className="ecx-ai-bar" role="region" aria-label={labels.aiOpsChanged.replace("{n}", String(review.count))}>
          <b>{labels.aiOpsChanged.replace("{n}", String(review.count))}</b>
          {only && only.items.length > 0 && only.blockIds.length === 1 && <button type="button" data-act="open" className="ecx-ai-bar-summary" onClick={() => review.open(only.id, only.items[0].id)}>{shortLabel(only.items.map((x) => ({ ...x, key: x.key || "x" })), labels.aiOpsKeep === "Keep" ? "en" : "vi")}</button>}
          <button type="button" data-act="walk" onClick={() => { const g = groups[0]; review.open(g.id, g.items[0]?.id); }}>{labels.aiOpsWalk}</button>
          <button type="button" data-act="undo-all" onClick={review.discardAll}>{labels.aiOpsUndoAll}</button>
          <button type="button" data-act="keep-all" className="is-primary" onClick={review.keepAll}>{labels.aiOpsKeepAll}</button>
        </div>
      )}
    </div>
  );
}

/** Bản trước khi AI sửa, vẽ bằng khung soạn chỉ xem phủ lên bài: bài đang mở không đổi gì. */
function BeforeView({ label, back }: { label: string; back: string }) {
  const ctx = useEditor();
  const { ui, store, registry } = ctx;
  const value = useMemo(() => {
    const docId = store.activeDocId;
    return { version: CONTENT_VERSION, blocks: [{ type: "richtext", data: docFromBlocks(ui.aiSession ? blocksBefore({ store, registry, ui }, ui.aiSession, docId) : []) as RichNode }] };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // Mở ra đúng chỗ đang xem để so được ngay với bản mới
  const page = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let tries = 0;
    const timer = window.setInterval(() => {
      const to = page.current?.querySelector("iframe")?.contentDocument?.scrollingElement, from = ui.canvasDoc?.scrollingElement;
      if (++tries > 20 || !from) return window.clearInterval(timer);
      if (to && to.scrollHeight > to.clientHeight + 1) { to.scrollTop = from.scrollTop; window.clearInterval(timer); }
    }, 100);
    return () => window.clearInterval(timer);
  }, [ui]);
  return (
    <div className="ecx-ai-before">
      <div className="ecx-ai-before-bar"><span>{label}</span><button type="button" onClick={() => ui.setAiShowBefore(false)}>{back}</button></div>
      <div className="ecx-ai-before-page" ref={page}>{renderPreview(ctx, value)}</div>
    </div>
  );
}

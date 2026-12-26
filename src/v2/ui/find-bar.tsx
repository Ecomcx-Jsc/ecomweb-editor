import { CaseSensitive, ChevronDown, ChevronRight, ChevronUp, X } from "lucide-react";
import { CORE_NODES, type NodeSpec } from "@ecomcx/ecomweb-content";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { domRange, paintRanges, type TextSpan } from "../canvas/paint-ranges";
import { scrollerOf } from "../canvas/text-select";
import { useEditor, useEditorState, useUiTick } from "../context";
import { findText, hitFrom, replaceHits, type TextHit } from "../core/find";
import { flatten } from "../core/ops";
import { useMsgs } from "../i18n";
import { usePrefs } from "../prefs";
import { focusFrame, richViews } from "../text/rich-text";
import { Button } from "../../kit";
import { ToolButton } from "./toolbar";

const span = (h: TextHit): TextSpan => ({ id: h.id, from: h.from, to: h.to, ...(h.path ? { field: h.path.split(".").slice(1).join(".") } : {}) });

/** Mở thanh tìm: `at` = lần mở (bấm phím lần nữa thì đưa con trỏ về ô tìm). */
interface FindRequest { at: number; replace: boolean; query: string }

/** Phím Ctrl+F / Ctrl+H và thanh tìm. Nằm trong EditorOverlays nên mọi khung ghép trình soạn (bài viết, trình dựng, mẫu thư) đều có; thanh nổi trên khung soạn. */
export function FindReplace() {
  const { store, ui, prefs } = useEditor();
  const visual = usePrefs(prefs).mode === "visual";
  const [request, setRequest] = useState<FindRequest | null>(null);
  useUiTick();
  const { canvasDoc, canvasFrame } = ui;
  useEffect(() => {
    if (!canvasDoc || !visual) return;
    const open = (replace: boolean) => {
      // Chữ đang bôi đen trong một khối = chữ cần tìm
      const view = richViews.get(store.getState().selection.editing ?? "");
      const sel = view?.state.selection;
      const query = view && sel && !sel.empty ? view.state.doc.textBetween(sel.from, sel.to, "\n") : "";
      setRequest((r) => ({ at: (r?.at ?? 0) + 1, replace, query: query.includes("\n") ? "" : query }));
    };
    // Mac: ⌘⇧H vì ⌘H là ẩn ứng dụng. Đang ở ô tìm mà bấm nữa thì nhường ô tìm của trình duyệt.
    const onKey = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (e.defaultPrevented || !(e.metaKey || e.ctrlKey) || e.altKey || (e.target as Element | null)?.closest?.("[data-ecx-find], [role=dialog]")) return;
      if (!(k === "f" && !e.shiftKey) && !(k === "h" && e.shiftKey === e.metaKey)) return;
      e.preventDefault();
      open(k === "h");
    };
    ui.openFind = open;
    const docs = [document, canvasDoc];
    for (const d of docs) d.addEventListener("keydown", onKey);
    return () => { ui.openFind = null; for (const d of docs) d.removeEventListener("keydown", onKey); };
  }, [canvasDoc, store, ui, visual]);
  const host = canvasFrame?.closest(".ecx-canvas-wrap")?.parentElement;
  return request && visual && host ? createPortal(<FindBar request={request} onClose={() => setRequest(null)} />, host) : null;
}

/**
 * Tìm và thay thế trong bài đang soạn (Ctrl+F / Ctrl+H), như Word và Google Docs: mọi chỗ khớp được tô, chỗ hiện tại đậm hơn và cuộn vào tầm nhìn.
 * Tìm cả chữ nằm ở thuộc tính của khối (tiêu đề hộp, chữ trên nút, mô tả ảnh…). Thay tất cả là một bước hoàn tác.
 */
function FindBar({ request, onClose }: { request: FindRequest; onClose(): void }) {
  const { store, ui, registry } = useEditor();
  const t = useMsgs("find");
  const [query, setQuery] = useState(request.query);
  const [by, setBy] = useState("");
  const [matchCase, setMatchCase] = useState(false);
  const [replacing, setReplacing] = useState(request.replace);
  const [cur, setCur] = useState(0);
  const [note, setNote] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const docId = useEditorState((s) => s.focus[s.focus.length - 1] ?? s.rootId);
  const blocks = useEditorState((s) => s.docs[docId]?.blocks);
  const doc = ui.canvasDoc;

  const nodes = useMemo(() => Object.fromEntries(registry.all().filter((type) => !CORE_NODES[type.name]).map((type) => [type.name, { attrs: type.attributes } as unknown as NodeSpec])), [registry]);
  const hits = useMemo(() => findText(blocks ?? [], query, { matchCase, nodes }), [blocks, query, matchCase, nodes]);
  const index = Math.min(cur, Math.max(0, hits.length - 1));
  const hit = hits[index] as TextHit | undefined;

  // Mở (lại) bằng phím: lấy chữ đang bôi đen làm chữ cần tìm, bắt đầu từ chỗ con trỏ
  useEffect(() => {
    if (request.query) setQuery(request.query);
    if (request.replace) setReplacing(true);
    input.current?.focus();
    input.current?.select();
  }, [request]);
  const start = useRef(store.currentIds[0]);
  useEffect(() => {
    const n = start.current ? flatten(blocks ?? []).findIndex((b) => b.id === start.current) : 0;
    setCur(hitFrom(hits, { order: [Math.max(0, n), 0], from: 0 }));
  }, [query, matchCase, request]); // eslint-disable-line react-hooks/exhaustive-deps

  useLayoutEffect(() => {
    if (!doc) return;
    const rest = paintRanges(doc, "ecx-find", hits.filter((h) => h !== hit).map(span));
    const now = paintRanges(doc, "ecx-find-now", hit ? [span(hit)] : []);
    // Chữ không vẽ thành ô gõ (mô tả ảnh…): đóng khung cả khối
    const bare = hit && !domRange(doc, span(hit)) ? ui.blockEl(hit.id) : null;
    bare?.classList.add("is-find-now");
    return () => { rest(); now(); bare?.classList.remove("is-find-now"); };
  }, [doc, hits, hit, ui, blocks]);

  // Sang chỗ khác: khối nằm trong thẻ / slide đang ẩn thì chọn khối để nó hiện ra, rồi cuộn vào tầm nhìn
  const place = hit ? `${hit.id}|${hit.path}|${hit.from}|${query}` : "";
  useEffect(() => {
    if (!doc || !hit) return;
    if (!ui.blockEl(hit.id)?.getClientRects().length) store.select([hit.id], { editing: null });
    const frame = requestAnimationFrame(() => {
      const r = (domRange(doc, span(hit)) ?? ui.blockEl(hit.id))?.getBoundingClientRect();
      if (!r) return;
      const view = scrollerOf(doc);
      if (r.top < view.top + 110 || r.bottom > view.bottom - 110) view.by(r.top - (view.top + view.bottom) / 2);
    });
    return () => cancelAnimationFrame(frame);
  }, [place]); // eslint-disable-line react-hooks/exhaustive-deps

  const go = (dir: 1 | -1) => { setNote(""); if (hits.length) setCur((index + dir + hits.length) % hits.length); };
  const replaceOne = () => {
    if (!hit) return;
    if (!replaceHits(store, [hit], by)) return go(1);
    // Tính trên nội dung mới: chữ thay vào có thể chứa chính chữ cần tìm, nên đi tiếp từ sau nó
    const next = findText(store.getState().docs[docId].blocks, query, { matchCase, nodes });
    setCur(hitFrom(next, { order: hit.order, from: hit.from + by.length }));
    setNote("");
  };
  const replaceAll = () => {
    const n = replaceHits(store, hits, by);
    const text = t.replaced.replace("{n}", String(n));
    setNote(text);
    ui.announce(text);
  };
  /** Đóng: bôi đen chỗ đang xem để sửa tiếp ngay tại đó. */
  const close = () => {
    onClose();
    if (!hit || !doc) return;
    focusFrame(doc);
    if (hit.path === null) store.focusText(hit.id, hit.from, hit.to);
    else store.select([hit.id], { editing: null });
  };
  const count = query ? (hits.length ? t.count.replace("{i}", String(index + 1)).replace("{n}", String(hits.length)) : t.none) : "";
  const enter = (run: (back: boolean) => void) => (e: React.KeyboardEvent) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); run(e.shiftKey); } };

  return (
    <div className="ecx-find" role="search" aria-label={t.title} data-ecx-find onKeyDown={(e) => { if (e.key === "Escape" && !e.nativeEvent.isComposing) { e.preventDefault(); e.stopPropagation(); close(); } }}>
      <div className="ecx-find-row">
        <ToolButton label={t.showReplace} aria-expanded={replacing} onClick={() => setReplacing(!replacing)}>{replacing ? <ChevronDown className="ecx-icon" /> : <ChevronRight className="ecx-icon" />}</ToolButton>
        <input ref={input} className="ecx-search" value={query} placeholder={t.find} aria-label={t.find} onChange={(e) => { setQuery(e.target.value); setNote(""); }} onKeyDown={enter((back) => go(back ? -1 : 1))} />
        <span className="ecx-find-count" aria-live="polite">{note || count}</span>
        <ToolButton label={t.matchCase} active={matchCase} aria-pressed={matchCase} onClick={() => setMatchCase(!matchCase)}><CaseSensitive className="ecx-icon" /></ToolButton>
        <ToolButton label={t.prev} disabled={!hits.length} onClick={() => go(-1)}><ChevronUp className="ecx-icon" /></ToolButton>
        <ToolButton label={t.next} disabled={!hits.length} onClick={() => go(1)}><ChevronDown className="ecx-icon" /></ToolButton>
        <ToolButton label={t.close} onClick={close}><X className="ecx-icon" /></ToolButton>
      </div>
      {replacing && <div className="ecx-find-row ecx-find-replace">
        <input className="ecx-search" value={by} placeholder={t.replace} aria-label={t.replace} onChange={(e) => setBy(e.target.value)} onKeyDown={enter(() => replaceOne())} />
        <Button disabled={!hits.length} onClick={replaceOne}>{t.replaceOne}</Button>
        <Button disabled={!hits.length} onClick={replaceAll}>{t.replaceAll}</Button>
      </div>}
    </div>
  );
}

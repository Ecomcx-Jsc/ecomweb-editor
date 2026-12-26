import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { domRange, paintRanges, type TextSpan } from "../canvas/paint-ranges";
import { scrollerOf } from "../canvas/text-select";
import { useEditor, useEditorState, useUiTick } from "../context";
import { followNote, placeNote, type NoteAnchor, type NotePlace } from "../core/notes";
import { flatten } from "../core/ops";
import { usePrefs } from "../prefs";
import { richViews } from "../text/rich-text";

/** `hidden`: vẫn bám theo chữ nhưng không tô (góp ý đã xong). */
export interface NoteMark { id: string; anchor: NoteAnchor; hidden?: boolean }
export interface NoteMarksProps {
  /** Mọi góp ý của bài. Danh sách và cột góp ý là của ứng dụng. */
  notes: readonly NoteMark[];
  active: string | null;
  /** Bấm vào đoạn / khối được góp ý. */
  onActive(id: string): void;
  /** Người dùng muốn góp ý vào chỗ đang chọn. */
  onAdd(anchor: NoteAnchor): void;
  /** Chỗ bám hiện giờ: ghi lại khi lưu bài, và biết góp ý nào không còn chỗ trong bài. */
  onPlaces?(places: ReadonlyMap<string, { anchor: NoteAnchor; found: boolean }>): void;
}

const span = (p: NotePlace): TextSpan => ({ id: p.id!, from: p.from, to: p.to, ...(p.anchor.field ? { field: p.anchor.field } : {}) });

/** Tô những chỗ có góp ý trên khung soạn, bám theo chữ khi bài đổi. Không ghi gì vào nội dung bài nên không bao giờ ra website. */
export function NoteMarks({ notes, active, onActive, onAdd, onPlaces }: NoteMarksProps) {
  const { store, ui, prefs, registry } = useEditor();
  const visual = usePrefs(prefs).mode === "visual";
  useUiTick();
  const blocks = useEditorState((s) => s.docs[s.rootId]?.blocks);
  const doc = visual ? ui.canvasDoc : null;
  const last = useRef(new Map<string, NotePlace>());
  const hidden = useRef(new Set<string>());
  hidden.current = new Set(notes.filter((n) => n.hidden).map((n) => n.id));
  const list = useMemo(() => flatten(blocks ?? []), [blocks]);
  const places = useMemo(() => new Map(notes.map((n) => [n.id, followNote(list, last.current.get(n.id) ?? { anchor: n.anchor, found: false, from: 0, to: 0 })])), [list, notes]);
  useLayoutEffect(() => { last.current = places; }, [places]);
  const call = useRef({ onActive, onAdd, onPlaces });
  call.current = { onActive, onAdd, onPlaces };
  useEffect(() => { call.current.onPlaces?.(places); }, [places]);

  // Tô lại sau mỗi lần vẽ: ô chữ có thể vừa được dựng lại, thẻ / slide vừa mở ra
  useLayoutEffect(() => {
    if (!doc) return;
    const here = [...places].filter(([id, p]) => p.found && !hidden.current.has(id));
    const text = (now: boolean) => here.filter(([id, p]) => p.anchor.from !== undefined && (id === active) === now).map(([, p]) => span(p));
    const undo = [paintRanges(doc, "ecx-note", text(false)), paintRanges(doc, "ecx-note-now", text(true))];
    const marked = here.flatMap(([id, p]) => {
      const el = p.anchor.from === undefined ? ui.blockEl(p.id!) : null;
      if (el && el.dataset.ecxNote !== "now") el.dataset.ecxNote = id === active ? "now" : "open";
      return el ? [el] : [];
    });
    return () => { for (const u of undo) u(); for (const el of marked) delete el.dataset.ecxNote; };
  });

  useEffect(() => {
    if (!doc) return;
    const onClick = (e: MouseEvent) => {
      const sel = doc.getSelection();
      if (e.button || e.shiftKey || e.metaKey || e.ctrlKey || (sel && !sel.isCollapsed) || store.getState().range) return;
      const here = [...last.current].filter(([id, p]) => p.found && !hidden.current.has(id));
      const hit = here.find(([, p]) => p.anchor.from !== undefined && [...(domRange(doc, span(p))?.getClientRects() ?? [])].some((r) => e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom))
        ?? here.filter(([, p]) => p.anchor.from === undefined).reverse().find(([, p]) => ui.blockEl(p.id!)?.contains(e.target as Node));
      if (hit) call.current.onActive(hit[0]);
    };
    doc.addEventListener("click", onClick);
    return () => doc.removeEventListener("click", onClick);
  }, [doc, store, ui]);

  // Mở một góp ý từ danh sách: chọn khối chứa nó (thẻ / slide đang ẩn mở ra, thanh công cụ của khối khác không che chữ), rồi cuộn tới
  useEffect(() => {
    const p = active ? last.current.get(active) : undefined;
    if (!doc || !p?.found) return;
    if (!store.currentIds.includes(p.id!)) store.select([p.id!], { editing: null });
    const timer = setTimeout(() => {
      const r = ((p.anchor.from !== undefined && domRange(doc, span(p))) || ui.blockEl(p.id!))?.getBoundingClientRect();
      if (!r) return;
      const view = scrollerOf(doc);
      if (r.top < view.top + 60 || r.bottom > view.bottom - 60) view.by(r.top - view.top - (view.bottom - view.top) / 3);
    }, 60); // bảng bên / tấm dưới của điện thoại vừa mở: đo sau khi khung soạn đổi cỡ
    return () => clearTimeout(timer);
  }, [active, doc]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!doc) return;
    const add = () => {
      const s = store.getState(), id = s.range?.anchor.id ?? store.currentIds[0];
      if (!id || store.locate(id)?.docId !== s.rootId) return;
      const all = flatten(s.docs[s.rootId].blocks), type = store.block(id)!.type;
      // Bôi đen qua nhiều đoạn: bám vào phần chữ của đoạn đầu
      const picked = s.range || s.selection.editing ? store.selectedText().find((x) => x.text.trim()) : undefined;
      const view = !picked && ui.activeRich?.startsWith(`${id}#`) ? richViews.get(ui.activeRich) : undefined;
      const field = view ? ui.activeRich!.slice(id.length + 1) : undefined, sel = view?.state.selection;
      const at = picked ?? (sel && !sel.empty ? { id, field, from: sel.from, to: sel.to } : { id });
      const place = placeNote(all, at, registry.get(type)?.title ?? type);
      if (place) call.current.onAdd(place.anchor);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== "KeyM" || !(e.metaKey || e.ctrlKey) || !e.altKey || e.shiftKey || e.defaultPrevented) return;
      e.preventDefault();
      add();
    };
    ui.addNote = add;
    ui.bump();
    const docs = [document, doc];
    for (const d of docs) d.addEventListener("keydown", onKey);
    return () => { if (ui.addNote === add) ui.addNote = null; ui.bump(); for (const d of docs) d.removeEventListener("keydown", onKey); };
  }, [doc, store, ui, registry]);
  return null;
}

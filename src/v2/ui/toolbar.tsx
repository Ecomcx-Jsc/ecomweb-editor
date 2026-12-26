import { WIDE_BLOCKS, CONTENT_VERSION, TEXT_SIZES, TEXT_TRANSFORMS } from "@ecomcx/ecomweb-content";
import { addColumn, addRow, canMerge, canSplit, clearCells, deleteColumn, deleteRow, hasHeaderRow, mergeCells, mergeRange, selectCells, selectedCellRect, splitCell, tableContext, toggleHeaderRow } from "../core/tables";
import { AiTools } from "./ai";
import { TextSelect, Rows3, Columns3, Table2, Image as ImageIcon, Trash2 as TrashIcon, Eraser, TableCellsMerge, StickyNote, Keyboard, MoveHorizontal, Maximize2, PanelLeft, PanelRight, RectangleHorizontal, AlignCenter, AlignLeft, AlignRight, ArrowUpLeft, Bold, ChevronDown, ChevronUp, Code, Copy, CopyPlus, GripVertical, IndentDecrease, IndentIncrease, Italic, Link2, Link2Off, MoreVertical, PanelTop, Strikethrough, Trash2, Underline, Ungroup, Group as GroupIcon, Blocks, ArrowUpToLine, ArrowDownToLine, Shapes, Lock, Subscript, Superscript, Highlighter, Baseline, Type, CaseSensitive, RemoveFormatting, Paintbrush, ClipboardPaste, Scissors, PenLine, Eye, EyeOff, ArrowLeftToLine, ArrowRightToLine, TableCellsSplit, Heading, MessageSquarePlus } from "lucide-react";
import { NodeSelection, TextSelection } from "prosemirror-state";
import type { EditorView } from "prosemirror-view";
import { useEffect, useLayoutEffect, useRef, useState, type ComponentType, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { serializeBlocks } from "../core/clipboard";
import type { LinkHit } from "../core/host";

/** Khối → nội dung lưu (ContentDoc). */
const contentFromBlocks = (blocks: BNode[]) => ({ version: CONTENT_VERSION, blocks: [{ type: "richtext", data: docFromBlocks(blocks) }] });
import { useEditor, useEditorState, useUiTick } from "../context";
import { useMsgs } from "../i18n";
import { usePrefs } from "../prefs";
import { startDrag } from "../canvas/dnd";
import { docFromBlocks, makeBlock, type BNode } from "../core/model";
import { topLevelOrdered } from "../core/ops";
import type { BlockTransform } from "../core/registry";
import { leaveFields } from "../text/range-focus";
import { focusFrame, focusView, insertSibling, richViews } from "../text/rich-text";
import { canContain } from "../core/structure";
import type { EditorStore } from "../core/store";
import { applyRangeTransform, editableRangeIds, rangeTransforms } from "./range-blocks";
import { blockActionsFor } from "../../shared/panel-store";
import { copyStyle, hasCopiedStyle, isHidden, menuPosition, pastedStyle, toggleHidden } from "./block-menu";
import { toolbarKeys, toolbarRef } from "./roving";
import { Button, Checkbox, Select, TextInput } from "../../kit";

const cx = (...c: unknown[]) => c.filter((x): x is string => typeof x === "string" && x !== "").join(" ");

export function ToolButton({ label, onClick, active, disabled, children, className, ...rest }: { label: string; onClick?(): void; active?: boolean; disabled?: boolean; children: ReactNode; className?: string } & Record<string, unknown>) {
  return (
    <button type="button" className={cx("ecx-tool", active && "is-active", className)} aria-label={label} title={label} aria-pressed={active} disabled={disabled}
      onMouseDown={(e) => e.preventDefault()} onClick={onClick} {...rest}>{children}<span className="ecx-tool-label">{label}</span></button>
  );
}

/** Menu thả xuống (không lấy focus khỏi ô gõ). */
export function Dropdown({ label, trigger, children, className }: { label: string; trigger: ReactNode; children: (close: () => void) => ReactNode; className?: string }) {
  const [open, setOpen] = useState(false);
  const { ui } = useEditor();
  const ref = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  useEffect(() => {
    if (!open) return;
    // Bấm ra ngoài ở BẤT KỲ khung nào (trang admin / khung soạn iframe) đều đóng; menu chuột phải mở ra thì đóng luôn menu này
    const docs = new Set<Document>([document]);
    try { if (ui.canvasDoc) docs.add(ui.canvasDoc); if (window.parent !== window) docs.add(window.parent.document); } catch { /* khác origin */ }
    const onDown = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node) && !menuRef.current?.contains(e.target as Node)) setOpen(false); };
    const closeAll = () => setOpen(false);
    for (const d of docs) { d.addEventListener("mousedown", onDown, true); d.addEventListener("ecx-close-menus", closeAll); }
    const offDocs = () => { for (const d of docs) { d.removeEventListener("mousedown", onDown, true); d.removeEventListener("ecx-close-menus", closeAll); } };
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node) && !menuRef.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    // resize phát ra từ window (EventTarget không phải Node), không gọi Node.contains với e.target.
    // Cuộn bên trong chính menu (menu cao hơn màn hình) thì không đóng
    const away = () => setOpen(false);
    const scrolled = (e: Event) => { if (!(e.target instanceof Node && menuRef.current?.contains(e.target))) away(); }; // cuộn trong chính menu thì giữ mở
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    window.addEventListener("resize", away);
    document.addEventListener("scroll", scrolled, true);
    return () => { offDocs(); document.removeEventListener("mousedown", close); document.removeEventListener("keydown", esc); window.removeEventListener("resize", away); document.removeEventListener("scroll", scrolled, true); };
  }, [open, ui]);
  // Menu nằm ở body (vị trí fixed): không bị cắt bởi thanh cuộn ngang của thanh công cụ cố định / khung có overflow;
  // sát mép phải / dưới thì lật sang trái / lên trên
  useLayoutEffect(() => {
    if (!open) { setPos(null); return; }
    const t = ref.current?.getBoundingClientRect(), m = menuRef.current;
    if (!t || !m) return;
    const w = m.offsetWidth, h = m.offsetHeight;
    // Gốc toạ độ của "fixed": khung nhìn, hoặc khối cha có transform (trang admin có hiệu ứng chuyển trang) → đo rồi trừ ra
    const origin = m.getBoundingClientRect();
    const left = t.left + w > window.innerWidth - 8 ? Math.max(8, t.right - w) : t.left;
    // Không đủ chỗ cả trên lẫn dưới (điện thoại): kéo menu lên cho đáy nằm trong màn hình
    const top = t.bottom + 6 + h > window.innerHeight - 8 && t.top - 6 - h > 8 ? t.top - 6 - h : Math.max(8, Math.min(t.bottom + 6, window.innerHeight - 8 - h));
    setPos({ top: Math.round(top - origin.top), left: Math.round(left - origin.left) });
  }, [open]);
  // Bàn phím: mở menu → focus mục đầu; Esc / đóng → trả focus về nút mở (trước khi hộp thoại mở từ menu nhớ chỗ cũ)
  const wasOpen = useRef(false);
  useLayoutEffect(() => {
    if (open) { wasOpen.current = true; return; }
    if (!wasOpen.current) return;
    wasOpen.current = false;
    const a = document.activeElement;
    if (!a || a === document.body || menuRef.current?.contains(a)) ref.current?.querySelector<HTMLElement>("button")?.focus({ preventScroll: true });
  }, [open]);
  useEffect(() => { if (open && pos) menuRef.current?.querySelector<HTMLElement>("[role^=menuitem], button, input")?.focus({ preventScroll: true }); }, [open, !!pos]); // eslint-disable-line react-hooks/exhaustive-deps
  const onMenuKey = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (!/^(ArrowDown|ArrowUp|Home|End)$/.test(e.key)) return;
    const items = Array.from(e.currentTarget.querySelectorAll<HTMLElement>("[role^=menuitem]"));
    if (!items.length) return;
    e.preventDefault();
    const i = items.indexOf(document.activeElement as HTMLElement);
    items[e.key === "Home" ? 0 : e.key === "End" ? items.length - 1 : (i + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length].focus();
  };
  return (
    <div className={cx("ecx-dropdown", className)} ref={ref}>
      <ToolButton label={label} onClick={() => { if (!open) ui.openContextMenu(null); setOpen((o) => !o); }} active={open} aria-haspopup="menu" aria-expanded={open}>{trigger}</ToolButton>
      {open && createPortal(
        <div ref={menuRef} className="ecx-menu is-floating" role="menu" aria-label={label} onKeyDown={onMenuKey} onBlur={(e) => { const n = e.relatedTarget as Node | null; if (n && !menuRef.current?.contains(n) && !ref.current?.contains(n)) setOpen(false); }} style={pos ? { top: pos.top, left: pos.left } : { visibility: "hidden", top: 0, left: 0 }}>{children(() => setOpen(false))}</div>,
        (ref.current?.closest(".ecx-editor") as HTMLElement | null) ?? document.body,
      )}
    </div>
  );
}
export function MenuItem({ icon: Icon, label, onClick, danger, shortcut }: { icon?: ComponentType<{ className?: string }>; label: string; onClick(): void; danger?: boolean; shortcut?: string }) {
  return (
    <button type="button" role="menuitem" className={cx("ecx-menu-item", danger && "is-danger")} onMouseDown={(e) => e.preventDefault()} onClick={onClick}>
      {Icon ? <Icon className="ecx-icon" /> : <span className="ecx-icon" />}<span>{label}</span>{shortcut && <kbd>{shortcut}</kbd>}
    </button>
  );
}

const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
/** Bảng màu theo màu thương hiệu (teal, coral, xám) cộng vài màu chữ dễ đọc; muốn màu khác thì chọn "Màu khác". */
const TEXT_COLORS = ["#1f2937", "#6b7280", "#1a597b", "#f26251", "#2e7d32", "#b7791f", "#c62828", "#ffffff"];
const BG_COLORS = ["#fff3a3", "#d6e8f1", "#fde0da", "#d7f0dc", "#e5e7eb", "#fde6b8"];

const mod = isMac ? "⌘" : "Ctrl+";

/** Thanh công cụ nổi phía trên khối đang chọn / đang gõ. */
export function BlockToolbar({ placement = "floating" }: { placement?: "floating" | "fixed" }) {
  const ctx = useEditor();
  const { store, ui, registry, labels } = ctx;
  const fixedPref = usePrefs(ctx.prefs).fixedToolbar;
  useUiTick();
  const sel = useEditorState((s) => s.selection);
  useEditorState((s) => s.revision);
  const [link, setLink] = useState<string | null>(null);
  const [dialog, setDialog] = useState<"lock" | "rename" | null>(null);
  const range = useEditorState((s) => s.range);
  // Hai thanh (nổi và cố định) cùng gắn: chỉ thanh đang hiện nhận lệnh mở hộp liên kết
  const shown = (placement === "fixed") === fixedPref;
  useEffect(() => { if (!shown) return; const open = (key: string) => setLink(key); ui.openLink = open; return () => { if (ui.openLink === open) ui.openLink = null; }; }, [ui, shown]);
  useEffect(() => { if (!range && !sel.ids.length && link === "range") setLink(null); }, [range, sel, link]);

  const ids = sel.ids.length ? sel.ids : sel.editing ? [sel.editing] : [];
  // Đo vị trí SAU khi DOM của khung soạn cập nhật (khối vừa tạo chưa có DOM lúc vẽ thanh công cụ)
  const [rect, setRect] = useState<DOMRect | null>(null);
  useLayoutEffect(() => {
    // Trong bảng: thanh công cụ neo theo cả bảng (như WordPress) — neo theo ô thì thanh đè lên hàng phía trên
    const loc0 = ids[0] ? store.locate(ids[0]) : null;
    // Tab: neo theo cả khối Tabs — neo theo nội dung tab thì thanh đè lên thanh tiêu đề tab
    const table = loc0 ? [...loc0.ancestors].reverse().find((a) => ["table", "tabs"].includes(store.block(a)?.type ?? "")) : undefined;
    const r = range ? textRangeRect(store, ui) : table ? ui.blockRect(table) : unionRect(ids.map((id) => ui.blockRect(id)));
    setRect((prev) => (prev && r && prev.x === r.x && prev.y === r.y && prev.width === r.width && prev.height === r.height ? prev : r));
  });
  const nodes = ids.map((id) => store.block(id)).filter(Boolean) as BNode[];
  const fixed = placement === "fixed";
  const coarse = typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;
  if (fixed !== fixedPref) return null;
  if (range) {
    if (ui.drag || (ui.selecting && !fixed)) return null;
    return <RangeToolbar fixed={fixed} rect={rect} link={link} setLink={setLink} />;
  }
  if (fixed && !nodes.length) return <span className="ecx-toolbar-hint">{labels.toolbarHint}</span>;
  if (!nodes.length || ui.drag || (ui.selecting && !fixed) || ui.inserter?.mode === "slash" || (ui.typing && !link && !fixed && !coarse)) return null;
  const loc = store.locate(nodes[0].id);
  if (!loc || store.getState().docs[loc.docId].mode === "disabled") return null;
  const frame = ui.canvasFrame?.getBoundingClientRect();
  if (!fixed && (!rect || !frame || rect.bottom < frame.top || rect.top > frame.bottom)) return null;

  const first = nodes[0];
  const type = registry.get(first.type);
  const sameType = nodes.every((n) => n.type === first.type);
  const Icon = type?.icon ?? Blocks;
  // Tên khối nằm trong thanh công cụ (nút đầu: biểu tượng + tên + ▾ đổi loại) — thay nhãn tên riêng trên khối (bị thanh đè)
  const variation = sameType && nodes.length === 1 ? type?.variations?.find((v) => v.standalone && v.isActive?.(first.attrs)) : undefined;
  const name = nodes.length > 1 ? `${nodes.length} ${labels.blocks}` : variation?.title ?? type?.title ?? first.type;
  const editingText = !sel.ids.length && !!sel.editing;
  const view = editingText ? activeView(ui.activeRich, sel.editing!) : null;
  const ordered = topLevelOrdered(store.getState().docs[loc.docId].blocks, ids);
  const parent = loc.parent;
  const listItem = parent && (parent.type === "listItem") && loc.index === 0 ? parent : null;
  const transforms = sameType ? (type?.transforms ?? []).filter((t) => nodes.length === 1 || t.multiple) : [];
  const height = 44;
  // Trên khối; không đủ chỗ (khối sát mép trên khung) thì xuống dưới khối nếu còn chỗ — không đè lên dòng chữ đang gõ
  const above = rect && frame ? rect.top - height - 8 : 0;
  const below = rect && frame && above < frame.top + 4 && rect.bottom + 8 + height <= frame.bottom - 4 ? rect.bottom + 8 : null;
  const top = fixed || !rect || !frame ? 0 : Math.round(below ?? Math.max(frame.top + 4, above));
  // Bề ngang theo KHUNG SOẠN (khổ Điện thoại 390px hẹp hơn cửa sổ): thanh dài hơn khung thì cuộn ngang trong khung, không tràn ra ngoài
  const maxW = frame ? Math.max(120, frame.width - 8) : undefined;
  const left = fixed || !rect || !frame ? 0 : Math.round(Math.max(frame.left + 4, Math.min(rect.left, frame.right - 4 - Math.min(420, maxW!))));
  const editProps = { block: first, attrs: first.attrs, setAttrs: (a: Record<string, unknown>) => store.setAttrs(ids, a), blockProps: null as never, selected: true, editable: true, labels };
  const Extra = sameType && nodes.length === 1 ? type?.toolbar : undefined;
  const hasAlign = sameType && !!type?.attributes?.textAlign;
  // Độ rộng (như alignwide/alignfull của WP): chỉ khối cấp cao nhất — khối lồng trong nhóm/cột theo bề rộng của khối cha
  const hasWidth = sameType && !parent && WIDE_BLOCKS.includes(first.type);
  // Vùng ô đang bôi đen (không gõ chữ): gộp cả vùng / xoá nội dung
  const cellRange = sel.ids.length ? selectedCellRect(store, sel.ids) : null;
  const cellSel = cellRange ? { ...cellRange, many: sel.ids.length > 1 } : null;
  const width = first.attrs.align === "wide" || first.attrs.align === "full" || (first.type === "blockquote" && (first.attrs.align === "left" || first.attrs.align === "right")) ? (first.attrs.align as string) : "";

  const doTransform = (t: BlockTransform) => {
    const res = t.convert(ordered.map((id) => store.block(id)!));
    if (!res?.length) return;
    store.batch(() => {
      store.replace(ordered[0], res, { select: { ids: [res[0].id], editing: null }, caret: null });
      if (ordered.length > 1) store.remove(ordered.slice(1), { focusNeighbor: false });
    });
    const text = firstText(res[0]);
    if (text) store.focusText(text, -1);
  };
 /** Công cụ của các khối bao ngoài (bảng, bộ cột, nhóm nút) — mỗi loại một lần, gần nhất trước. */
  const contextTools = (ancestors: string[], currentId: string) => {
    const seen = new Set<string>();
    return [...ancestors, currentId].reverse().map((id) => {
      const anc = store.block(id);
      const T = anc ? registry.get(anc.type)?.contextToolbar : undefined;
      if (!anc || !T || seen.has(anc.type)) return null;
      seen.add(anc.type);
      return <div className="ecx-tool-group" key={`ctx-${id}`}><T ancestor={anc} currentId={currentId} /></div>;
    });
  };
  // Khoá khối: ẩn thao tác không được phép
  const movable = ordered.every((id) => store.canMove(id));
  const removable = ordered.every((id) => store.canRemove(id));
  const insertable = store.canInsertInto(parent?.id ?? null);
  const isLocked = nodes.length === 1 && !!(first.attrs.lock || first.attrs.templateLock);
  const nested = first.type === "templatePart" || first.type === "syncedPattern" ? ui.blockEl(first.id)?.dataset.ecxNested : undefined;

  return (
    <>
      <div ref={(el) => { toolbarRef(el); if (fixed) return; if (el && rect && frame) { /* Đo bề ngang thật: thanh dài (tiêu đề, danh sách…) không được tràn khỏi khung soạn đè lên bảng phải */ const l = Math.round(Math.max(frame.left + 4, Math.min(rect.left, frame.right - 4 - el.offsetWidth))); if (el.style.left !== `${l}px`) el.style.left = `${l}px`; } }} className={fixed ? "ecx-toolbar is-fixed" : "ecx-toolbar"} role="toolbar" aria-label={type?.title ?? first.type} style={fixed ? undefined : { top, left, maxWidth: maxW }} data-block={first.id}
        onKeyDown={(e) => {
          // Bàn phím trên thanh công cụ: ←/→/Home/End đi giữa các nút, Esc quay về khối
          if (toolbarKeys(e)) return;
          if (e.key === "Escape" && !(e.target as HTMLElement).closest(".ecx-menu")) {
            e.preventDefault();
            if (editingText && sel.editing) store.focusText(sel.editing, -1);
            else { const el = ui.blockEl(first.id); if (el) { focusFrame(el.ownerDocument); el.focus(); } }
          }
        }}>
        <div className="ecx-tool-group">
          {parent && <ToolButton label={labels.selectParent} onClick={() => store.select([parent.id], { editing: null })}><ArrowUpLeft className="ecx-icon" /></ToolButton>}
          {transforms.length && removable && !store.isContentOnly(first.id) ? (
            <Dropdown label={`${name} · ${labels.transform}`} className="ecx-toolbar-type" trigger={<><Icon className="ecx-icon" /><span className="ecx-tool-text ecx-toolbar-name">{name}</span><ChevronDown className="ecx-icon ecx-icon-sm" /></>}>
              {(close) => transforms.map((t, i) => {
                const target = registry.get(t.to);
                return <MenuItem key={i} icon={target?.icon} label={`${target?.title ?? t.to}${t.title ? ` ${t.title}` : ""}`} onClick={() => { close(); doTransform(t); }} />;
              })}
            </Dropdown>
          ) : <span className="ecx-tool is-static ecx-toolbar-type" title={name}><Icon className="ecx-icon" /><span className="ecx-tool-text ecx-toolbar-name">{name}</span></span>}
          {coarse && view && !view.state.selection.empty && richViews.get(sel.editing!) === view && <SelectOnButton from={{ id: sel.editing!, from: view.state.selection.from, to: view.state.selection.to }} />}
          {movable && <>
            <ToolButton label={labels.drag} className="ecx-drag-handle" onPointerDown={(e: React.PointerEvent) => startDrag(ctx, e, ordered)}><GripVertical className="ecx-icon" /></ToolButton>
            <div className="ecx-movers">
              <ToolButton label={labels.moveUp} onClick={() => store.moveBy(ordered, -1)}><ChevronUp className="ecx-icon ecx-icon-sm" /></ToolButton>
              <ToolButton label={labels.moveDown} onClick={() => store.moveBy(ordered, 1)}><ChevronDown className="ecx-icon ecx-icon-sm" /></ToolButton>
            </div>
          </>}
          {isLocked && <ToolButton label={labels.locked} onClick={() => setDialog("lock")} className="ecx-lock-badge"><Lock className="ecx-icon" /></ToolButton>}
        </div>
        {sameType && type?.variations?.some((v) => v.attrs && v.isActive) && (
          <div className="ecx-tool-group">
            <Dropdown label={labels.level} trigger={<span className="ecx-tool-text">{type.variations.find((v) => v.isActive?.(first.attrs))?.title ?? type.title}</span>}>
              {(close) => type.variations!.filter((v) => v.attrs).map((v) => <MenuItem key={v.name} icon={v.icon} label={v.title} onClick={() => { close(); store.setAttrs(ids, v.attrs!); }} />)}
            </Dropdown>
          </div>
        )}
        {hasAlign && (
          <div className="ecx-tool-group">
            {([["left", AlignLeft, labels.alignLeft], ["center", AlignCenter, labels.alignCenter], ["right", AlignRight, labels.alignRight]] as const).map(([v, I, l]) => (
              <ToolButton key={v} label={l} active={first.attrs.textAlign === v} onClick={() => store.setAttrs(ids, { textAlign: first.attrs.textAlign === v ? undefined : v })}><I className="ecx-icon" /></ToolButton>
            ))}
          </div>
        )}
        {cellSel && (
          <div className="ecx-tool-group" data-ecx-cell-tools>
            {cellSel.many && <ToolButton label={labels.mergeCells} className="ecx-tool-wide" onClick={() => mergeRange(store, cellSel.table, cellSel.docId, cellSel.rect)}><TableCellsMerge className="ecx-icon" /><span className="ecx-tool-text">{labels.mergeCells}</span></ToolButton>}
            <ToolButton label={labels.clearCells} onClick={() => clearCells(store, cellSel.table, ids)}><Eraser className="ecx-icon" /></ToolButton>
          </div>
        )}
        {hasWidth && (
          <div className="ecx-tool-group">
            <Dropdown label={labels.width} trigger={<span className="ecx-tool-text" data-ecx-width={width || "default"}>{width === "full" ? <Maximize2 className="ecx-icon" /> : width === "wide" ? <MoveHorizontal className="ecx-icon" /> : width === "left" ? <PanelLeft className="ecx-icon" /> : width === "right" ? <PanelRight className="ecx-icon" /> : <RectangleHorizontal className="ecx-icon" />}</span>}>
              {(close) => ([["", RectangleHorizontal, labels.widthDefault], ["wide", MoveHorizontal, labels.widthWide], ["full", Maximize2, labels.widthFull], ...(first.type === "blockquote" ? [["left", PanelLeft, labels.widthLeft], ["right", PanelRight, labels.widthRight]] as const : [])] as const).map(([v, I, l]) => (
                <MenuItem key={v || "default"} icon={I} label={(v === width ? "✓ " : "") + l} onClick={() => { close(); if (v !== width) store.setAttrs(ids, { align: v || undefined }); }} />
              ))}
            </Dropdown>
          </div>
        )}
        {nodes.length === 1 && first.inline && !type?.plain && ctx.host.ai && <div className="ecx-tool-group"><AiTools block={first} /></div>}
        {view && !type?.plain && !type?.multiline && <ViewMarkTools view={view} onLink={() => setLink(ui.activeRich ?? sel.editing)} />}
        {sel.ids.length > 1 && store.formatTargets().length > 0 && <MarkTools target={storeMarks(store, () => focusCanvas(ui))} onLink={() => setLink("range")} />}
        {listItem && (
          <div className="ecx-tool-group">
            <ToolButton label={labels.outdent} onClick={() => store.outdentItem(listItem.id, true)}><IndentDecrease className="ecx-icon" /></ToolButton>
            <ToolButton label={labels.indent} onClick={() => store.indentItem(listItem.id)}><IndentIncrease className="ecx-icon" /></ToolButton>
          </div>
        )}
        {Extra && <div className="ecx-tool-group"><Extra {...editProps} /></div>}
        {(nodes.length === 1 || cellSel) && contextTools(loc.ancestors, first.id)}
        {nested && <div className="ecx-tool-group"><ToolButton label={labels.editOriginal} className="ecx-tool-wide" onClick={() => store.enterFocus(nested)}><PanelTop className="ecx-icon" /><span className="ecx-tool-text">{labels.editOriginal}</span></ToolButton></div>}
        {/* Chép / dán kiểu dáng ngay trên thanh (như các bộ khối lớn) — vẫn còn trong menu ⋮ */}
        {nodes.length === 1 && !type?.plain && (
          <div className="ecx-tool-group">
            <Dropdown label={labels.copyPasteStyle} trigger={<Paintbrush className="ecx-icon" />}>
              {(close) => <>
                <MenuItem icon={Paintbrush} label={labels.copyStyle} onClick={() => { close(); copyStyle(first.attrs); ui.announce(labels.styleCopied); }} />
                {hasCopiedStyle() && ordered.every((id) => !store.isContentOnly(id) && store.modeOf(id) !== "disabled") && <MenuItem icon={ClipboardPaste} label={labels.pasteStyle} onClick={() => { close(); store.setAttrs(ordered, pastedStyle()!); }} />}
              </>}
            </Dropdown>
          </div>
        )}
        {nodes.length === 1 && <NoteButton />}
        <div className="ecx-tool-group">
          <Dropdown label={labels.more} trigger={<MoreVertical className="ecx-icon" />}>
            {(close) => <BlockMenuItems ids={ids} close={close} onDialog={setDialog} />}
          </Dropdown>
        </div>
      </div>
      {dialog === "lock" && <LockDialog block={first} onClose={() => setDialog(null)} />}
      {dialog === "rename" && <RenameDialog block={first} onClose={() => setDialog(null)} />}
      {link && (view || link === "range") && (() => {
        const anchor = fixed ? document.querySelector(".ecx-toolbar.is-fixed")?.getBoundingClientRect() : null;
        return <LinkPopover viewKey={link} top={anchor ? anchor.bottom + 4 : top + height + 4} left={anchor ? anchor.left : left} onClose={() => setLink(null)} />;
      })()}
    </>
  );
}

function activeView(activeKey: string | null, editing: string): EditorView | null {
  if (activeKey && activeKey.split("#")[0] === editing) return richViews.get(activeKey) ?? null;
  return richViews.get(editing) ?? null;
}

type InlineImg = { pos: number; attrs: Record<string, string> };
/** Ảnh trong dòng chữ đang được chọn (NodeSelection của inlineAtom mang node inlineImage). */
function selectedInlineImage(view: EditorView): InlineImg | null {
  const sel = view.state.selection;
  if (!(sel instanceof NodeSelection) || sel.node.type.name !== "inlineAtom") return null;
  const j = sel.node.attrs.json as { type?: string; attrs?: Record<string, string> } | null;
  return j?.type === "inlineImage" ? { pos: sel.from, attrs: { ...(j.attrs ?? {}) } } : null;
}

/** Chỉnh ảnh trong dòng chữ: rộng, bo góc, căn dọc, mô tả, liên kết, xoá. Giá trị lạ bị lược đồ content chặn khi lưu (width / radius đúng dạng "1.4em" / "50%"). */
function InlineImageTools({ view, img }: { view: EditorView; img: InlineImg }) {
  const { labels } = useEditor();
  const set = (patch: Record<string, string | undefined>) => {
    const next = { ...img.attrs, ...patch };
    for (const k of Object.keys(next)) if (next[k] === undefined || next[k] === "") delete next[k];
    const tr = view.state.tr.setNodeMarkup(img.pos, undefined, { json: { type: "inlineImage", attrs: next } });
    tr.setSelection(NodeSelection.create(tr.doc, img.pos));
    view.dispatch(tr);
  };
  const remove = () => { view.dispatch(view.state.tr.deleteSelection()); focusView(view); };
  const SIZE = /^\d{1,4}(\.\d{1,2})?(em|px|rem)$/;
  return (
    <div className="ecx-tool-group ecx-inline-image-tools" role="group" aria-label={labels.inlineImage}>
      <label className="ecx-tool-field"><span>{labels.inlineImageWidth}</span>
        <TextInput style={{ width: 84 }} defaultValue={img.attrs.width ?? ""} placeholder="1.2em" onBlur={(e) => { const v = e.target.value.trim(); set({ width: v && SIZE.test(v) ? v : undefined, height: undefined }); }} onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} />
      </label>
      <label className="ecx-tool-field"><span>{labels.inlineImageRadius}</span>
        <Select value={img.attrs.radius ?? ""} onChange={(e) => set({ radius: e.target.value || undefined })}>
          <option value="">{labels.radiusNone}</option><option value="4px">4px</option><option value="8px">8px</option><option value="50%">{labels.radiusRound}</option>
        </Select>
      </label>
      <label className="ecx-tool-field"><span>{labels.inlineImageAlign}</span>
        <Select value={img.attrs.valign ?? "middle"} onChange={(e) => set({ valign: e.target.value === "middle" ? undefined : e.target.value })}>
          <option value="middle">{labels.alignMiddle}</option><option value="baseline">{labels.alignBaseline}</option><option value="top">{labels.alignTop}</option><option value="bottom">{labels.alignBottom}</option>
        </Select>
      </label>
      <label className="ecx-tool-field"><span>{labels.inlineImageAlt}</span>
        <TextInput style={{ width: 120 }} defaultValue={img.attrs.alt ?? ""} onBlur={(e) => set({ alt: e.target.value.trim() || undefined })} onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} />
      </label>
      <ToolButton label={labels.inlineImageRemove} onClick={remove}><TrashIcon className="ecx-icon" /></ToolButton>
    </div>
  );
}

/** Thứ bộ nút định dạng thao tác lên: ô gõ (chữ trong một khối) hoặc vùng chữ của store (nhiều khối). */
interface MarkTarget {
  supports(name: string): boolean;
  active(name: string): boolean;
  color(name: "textStyle" | "highlight"): string | null;
  style(key: "size" | "transform"): string | null;
  toggle(name: string): void;
  /** `live` = đang kéo ô chọn màu: không giật focus, gộp thành một lần hoàn tác. */
  setColor(name: "textStyle" | "highlight", color: string | null, live?: boolean): void;
  setStyle(key: "size" | "transform", value: string | null): void;
  clear(): void;
  /** Chỉ có khi đang sửa trong một ô gõ: chú thích, ảnh trong dòng. */
  insertImage?(): void;
}

function storeMarks(store: EditorStore, done: () => void): MarkTarget {
  const after = <A extends unknown[]>(fn: (...args: A) => void) => (...args: A) => { fn(...args); done(); };
  return {
    supports: (name) => name !== "footnote",
    active: (name) => store.hasMark(name),
    color: (name) => store.markAttr(name, "color"),
    style: (key) => store.markAttr("textStyle", key),
    toggle: after((name: string) => store.toggleMark(name)),
    setColor: (name, color, live) => {
      const merge = live ? `color:${name}` : undefined;
      if (name === "textStyle") store.patchTextStyle("color", color, merge);
      else store.setMark(name, color ? { color } : null, merge);
      if (!live) done();
    },
    setStyle: after((key: "size" | "transform", value: string | null) => store.patchTextStyle(key, value)),
    clear: after(() => store.clearMarks()),
  };
}

function ViewMarkTools({ view, onLink }: { view: EditorView; onLink(): void }) {
  const { labels, host } = useEditor();
  const state = view.state;
  const inlineImg = selectedInlineImage(view);
  /** Chèn ảnh vào vị trí con trỏ: chọn từ thư viện media của host, ảnh cao bằng chữ (1.2em). */
  const insertImage = async () => {
    if (!host.media) return;
    const [item] = (await host.media.pick({ kind: "image", multiple: false })) ?? [];
    if (!item?.url) return;
    const node = view.state.schema.nodes.inlineAtom.create({ json: { type: "inlineImage", attrs: { src: item.url, ...(item.alt ? { alt: item.alt } : {}), height: "1.2em" } } });
    const tr = view.state.tr.replaceSelectionWith(node, false);
    view.dispatch(tr);
    focusView(view);
  };
  const isActive = (name: string) => {
    const type = state.schema.marks[name];
    const { from, to, empty, $from } = state.selection;
    if (empty) return !!type.isInSet(state.storedMarks ?? $from.marks());
    return state.doc.rangeHasMark(from, to, type);
  };
  const toggle = (name: string) => {
    const type = view.state.schema.marks[name];
    const { from, to, empty } = view.state.selection;
    const tr = view.state.tr;
    if (name === "footnote") {
      // shortcut: hỏi nội dung bằng prompt() của trình duyệt, nâng thành popover khi cần sửa chú thích có sẵn
      if (empty) return;
      if (isActive(name)) tr.removeMark(from, to, type);
      else { const note = window.prompt(labels.footnote)?.trim(); if (!note) return; tr.addMark(from, to, type.create({ note })); }
    } else if (empty) tr.setStoredMarks(isActive(name) ? (view.state.storedMarks ?? view.state.selection.$from.marks()).filter((m) => m.type !== type) : [...(view.state.storedMarks ?? view.state.selection.$from.marks()), type.create()]);
    else if (isActive(name)) tr.removeMark(from, to, type);
    else tr.addMark(from, to, type.create());
    view.dispatch(tr);
    focusView(view);
  };
  /** Màu hiện tại của đoạn chữ đang chọn (đầu vùng chọn / vị trí con trỏ). */
  const colorOf = (name: "textStyle" | "highlight"): string | null => {
    const type = state.schema.marks[name];
    if (!type) return null;
    const { empty, $from } = state.selection;
    const m = (empty ? state.storedMarks ?? $from.marks() : $from.marks()).find((x) => x.type === type);
    return (m?.attrs.color as string | null) ?? null;
  };
  /** Sửa MỘT thuộc tính của mark textStyle (màu / cỡ / kiểu chữ), giữ các thuộc tính kia; đặt null = bỏ thuộc tính. Không bôi đen thì áp cho chữ gõ tiếp theo. */
  const setTextStyle = (key: "color" | "size" | "transform", value: string | null) => {
    const type = view.state.schema.marks.textStyle;
    const { from, to, empty, $from } = view.state.selection;
    const tr = view.state.tr;
    const current = (empty ? view.state.storedMarks ?? $from.marks() : $from.marks()).find((m) => m.type === type)?.attrs ?? {};
    const attrs = { color: null, size: null, transform: null, ...current, [key]: value };
    const keep = attrs.color || attrs.size || attrs.transform;
    if (empty) {
      const rest = (view.state.storedMarks ?? $from.marks()).filter((m) => m.type !== type);
      tr.setStoredMarks(keep ? [...rest, type.create(attrs)] : rest);
    } else { tr.removeMark(from, to, type); if (keep) tr.addMark(from, to, type.create(attrs)); }
    view.dispatch(tr);
    focusView(view);
  };
  const applyColor = (name: "textStyle" | "highlight", color: string | null) => {
    if (name === "textStyle") return setTextStyle("color", color);
    const type = view.state.schema.marks[name];
    const { from, to, empty, $from } = view.state.selection;
    const tr = view.state.tr;
    if (empty) {
      const rest = (view.state.storedMarks ?? $from.marks()).filter((m) => m.type !== type);
      tr.setStoredMarks(color ? [...rest, type.create({ color })] : rest);
    } else { tr.removeMark(from, to, type); if (color) tr.addMark(from, to, type.create({ color })); }
    view.dispatch(tr);
    focusView(view);
  };
  /** Xoá mọi định dạng chữ (đậm, màu, nền, cỡ…) của đoạn bôi đen; giữ liên kết. */
  const clearFormats = () => {
    const { from, to, empty } = view.state.selection;
    if (empty) { view.dispatch(view.state.tr.setStoredMarks([])); focusView(view); return; }
    const tr = view.state.tr;
    for (const t of Object.values(view.state.schema.marks)) if (t.name !== "link" && t.name !== "unknownMark") tr.removeMark(from, to, t);
    view.dispatch(tr);
    focusView(view);
  };
  const textStyleAttr = (key: "size" | "transform"): string | null => ((state.selection.empty ? state.storedMarks ?? state.selection.$from.marks() : state.selection.$from.marks()).find((m) => m.type === state.schema.marks.textStyle)?.attrs[key] as string | null) ?? null;
  if (inlineImg) return <InlineImageTools view={view} img={inlineImg} />;
  const target: MarkTarget = {
    supports: (name) => !!state.schema.marks[name], active: isActive, color: colorOf, style: textStyleAttr,
    toggle, setColor: applyColor, setStyle: setTextStyle, clear: clearFormats,
    insertImage: host.media && state.schema.nodes.inlineAtom ? () => void insertImage() : undefined,
  };
  return <MarkTools target={target} onLink={onLink} />;
}

function MarkTools({ target, onLink }: { target: MarkTarget; onLink(): void }) {
  const { labels } = useEditor();
  const colorMenu = (name: "textStyle" | "highlight", palette: string[]) => (close: () => void) => {
    const cur = target.color(name);
    return (
      <div className="ecx-swatch-panel">
        <div className="ecx-swatches">
          {palette.map((c) => <button key={c} type="button" className={cx("ecx-swatch", cur?.toLowerCase() === c && "is-active")} style={{ background: c }} aria-label={c} title={c}
            onMouseDown={(e) => e.preventDefault()} onClick={() => { close(); target.setColor(name, c); }} />)}
        </div>
        <label className="ecx-swatch-custom"><span>{labels.customColor}</span>
          <input type="color" value={/^#[0-9a-f]{6}$/i.test(cur ?? "") ? cur! : "#1a597b"} onChange={(e) => target.setColor(name, e.target.value, true)} /></label>
        <button type="button" className="ecx-menu-item" disabled={!cur} onMouseDown={(e) => e.preventDefault()} onClick={() => { close(); target.setColor(name, null); }}>{labels.clearColor}</button>
      </div>
    );
  };
  const main: Array<[string, typeof Bold, string, string]> = [["bold", Bold, labels.bold, `${mod}B`], ["italic", Italic, labels.italic, `${mod}I`], ["underline", Underline, labels.underline, `${mod}U`]];
  const more: Array<[string, typeof Bold, string]> = [["strike", Strikethrough, labels.strike], ["code", Code, labels.code], ["kbd", Keyboard, labels.kbd], ["footnote", StickyNote, labels.footnote], ["subscript", Subscript, labels.subscript], ["superscript", Superscript, labels.superscript]];
  return (
    <div className="ecx-tool-group">
      {main.map(([name, I, l, k]) => <ToolButton key={name} label={`${l} (${k})`} active={target.active(name)} onClick={() => target.toggle(name)}><I className="ecx-icon" /></ToolButton>)}
      <ToolButton label={`${labels.link} (${mod}K)`} active={target.active("link")} onClick={onLink}><Link2 className="ecx-icon" /></ToolButton>
      {target.supports("textStyle") && <Dropdown label={labels.textColor} trigger={<span className="ecx-color-trigger"><Baseline className="ecx-icon" /><i style={{ background: target.color("textStyle") ?? "currentColor" }} /></span>}>{colorMenu("textStyle", TEXT_COLORS)}</Dropdown>}
      {target.supports("highlight") && <Dropdown label={labels.highlightColor} trigger={<span className="ecx-color-trigger"><Highlighter className="ecx-icon" /><i style={{ background: target.color("highlight") ?? "transparent" }} /></span>}>{colorMenu("highlight", BG_COLORS)}</Dropdown>}
      <Dropdown label={labels.moreFormats} trigger={<ChevronDown className="ecx-icon ecx-icon-sm" />}>
        {(close) => <>{more.filter(([name]) => target.supports(name)).map(([name, I, l]) => <MenuItem key={name} icon={I} label={target.active(name) ? `✓ ${l}` : l} onClick={() => { close(); target.toggle(name); }} />)}{target.supports("textStyle") && <>
          <div className="ecx-menu-sep" role="separator" />
          <div className="ecx-menu-label">{labels.textSize}</div>
          {([["", labels.sizeNormal], ["small", labels.sizeSmall], ["large", labels.sizeLarge], ["xlarge", labels.sizeXLarge], ["huge", labels.sizeHuge]] as const).map(([v, l]) => (
            <MenuItem key={v || "normal"} icon={Type} label={(((target.style("size") ?? "") === v) ? "✓ " : "") + l} onClick={() => { close(); target.setStyle("size", v || null); }} />
          ))}
          <div className="ecx-menu-sep" role="separator" />
          <div className="ecx-menu-label">{labels.textCase}</div>
          {([["", labels.caseNormal], ["uppercase", labels.caseUpper], ["lowercase", labels.caseLower], ["capitalize", labels.caseTitle]] as const).map(([v, l]) => (
            <MenuItem key={v || "normal"} icon={CaseSensitive} label={(((target.style("transform") ?? "") === v) ? "✓ " : "") + l} onClick={() => { close(); target.setStyle("transform", v || null); }} />
          ))}
        </>}
        <div className="ecx-menu-sep" role="separator" />
        <MenuItem icon={RemoveFormatting} label={labels.clearFormats} onClick={() => { close(); target.clear(); }} />
        {target.insertImage && <MenuItem icon={ImageIcon} label={labels.inlineImage} onClick={() => { close(); target.insertImage!(); }} />}</>}
      </Dropdown>
    </div>
  );
}

function NoteButton() {
  const { store, ui } = useEditor();
  const t = useMsgs("notes");
  const root = store.getState().rootId, at = store.getState().range?.anchor.id ?? store.currentIds[0];
  // Chỉ phần nội dung của bài: đầu trang, chân trang, mẫu dùng chung không thuộc riêng bài này
  if (!ui.addNote || !at || store.locate(at)?.docId !== root) return null;
  return <div className="ecx-tool-group"><ToolButton label={`${t.add} (${isMac ? "⌘⌥" : "Ctrl+Alt+"}M)`} className="ecx-tool-wide" onClick={() => ui.addNote?.()}><MessageSquarePlus className="ecx-icon" /><span className="ecx-tool-text">{t.add}</span></ToolButton></div>;
}

/** Đưa bàn phím về khung soạn (phím của vùng bôi đen / khối đang chọn do khung soạn xử lý). */
function focusCanvas(ui: { canvasDoc: Document | null }) {
  const root = ui.canvasDoc?.querySelector<HTMLElement>(".ecx-canvas-root");
  if (!root) return;
  focusFrame(root.ownerDocument);
  root.focus({ preventScroll: true });
}

/** Khung bao phần đang bôi đen, theo toạ độ trang ngoài. */
function textRangeRect(store: EditorStore, ui: { canvasFrame: HTMLIFrameElement | null }): DOMRect | null {
  const info = store.rangeInfo(), frame = ui.canvasFrame;
  const first = info && richViews.get(info.from.id), last = info && richViews.get(info.to.id);
  if (!info || !frame || !first || !last) return null;
  const a = first.coordsAtPos(Math.min(info.from.offset, first.state.doc.content.size)), b = last.coordsAtPos(Math.min(info.to.offset, last.state.doc.content.size));
  // Khối ở giữa / cột bên cạnh có thể cao hơn điểm đầu
  const boxes = info.texts.map((t) => richViews.get(t.id)?.dom.getBoundingClientRect());
  const top = Math.min(a.top, ...boxes.slice(1).map((r) => r?.top ?? a.top));
  const bottom = Math.max(b.bottom, ...boxes.slice(0, -1).map((r) => r?.bottom ?? b.bottom));
  const f = frame.getBoundingClientRect(), scale = f.width / (frame.offsetWidth || f.width) || 1;
  return new DOMRect(f.left + a.left * scale, f.top + top * scale, 0, (bottom - top) * scale);
}

/** Màn cảm ứng: chọn thêm cả đoạn dưới (tay nắm của máy chỉ kéo được trong một đoạn). */
function SelectOnButton({ from }: { from?: { id: string; from: number; to: number } }) {
  const { store, ui, labels } = useEditor();
  return <ToolButton label={labels.selectNextText} className="ecx-select-on" onClick={() => {
    store.extendRange(1, from && { anchor: { id: from.id, offset: from.from }, head: { id: from.id, offset: from.to } });
    if (store.getState().range && ui.canvasDoc) leaveFields(ui.canvasDoc);
  }}><TextSelect className="ecx-icon" /><span className="ecx-tool-text">{labels.selectOn}</span></ToolButton>;
}

/** Thanh công cụ khi bôi đen qua nhiều khối: cùng khung, cùng nút với thanh của một khối. */
function RangeToolbar({ fixed, rect, link, setLink }: { fixed: boolean; rect: DOMRect | null; link: string | null; setLink(v: string | null): void }) {
  const { store, ui, registry, labels } = useEditor();
  const frame = ui.canvasFrame?.getBoundingClientRect();
  if (!fixed && (!rect || !frame || rect.bottom < frame.top || rect.top > frame.bottom)) return null;
  const height = 44;
  // Trên vùng chọn; hết chỗ thì xuống dưới; vùng chọn phủ cả màn hình thì đành nằm ở mép trên
  const above = rect ? rect.top - height - 8 : 0;
  const below = rect && frame && above < frame.top + 4 && rect.bottom + 8 + height <= frame.bottom - 4 ? rect.bottom + 8 : null;
  const top = fixed || !rect || !frame ? 0 : Math.round(below ?? Math.max(frame.top + 4, above));
  const left = fixed || !rect || !frame ? 0 : Math.round(Math.max(frame.left + 4, rect.left));
  const ids = editableRangeIds(store);
  const alignIds = ids.filter((id) => !!registry.get(store.block(id)!.type)?.attributes?.textAlign);
  const transforms = rangeTransforms(store, registry);
  const name = `${store.rangeBlockIds().length} ${labels.blocks}`;
  const alignAll = (v: string) => alignIds.length > 0 && alignIds.every((id) => store.block(id)!.attrs.textAlign === v);
  return (
    <>
      <div ref={(el) => { toolbarRef(el); if (fixed || !el || !rect || !frame) return; const l = `${Math.round(Math.max(frame.left + 4, Math.min(rect.left, frame.right - 4 - el.offsetWidth)))}px`; if (el.style.left !== l) el.style.left = l; }}
        className={fixed ? "ecx-toolbar is-fixed" : "ecx-toolbar"} data-range="" role="toolbar" aria-label={labels.rangeTools} style={fixed ? undefined : { top, left, maxWidth: frame ? Math.max(120, frame.width - 8) : undefined }}
        onKeyDown={(e) => {
          if (toolbarKeys(e)) return;
          if (e.key === "Escape" && !(e.target as HTMLElement).closest(".ecx-menu")) { e.preventDefault(); focusCanvas(ui); }
        }}>
        <div className="ecx-tool-group">
          {transforms.length && ids.length ? (
            <Dropdown label={`${name} · ${labels.transform}`} className="ecx-toolbar-type" trigger={<><Blocks className="ecx-icon" /><span className="ecx-tool-text ecx-toolbar-name">{name}</span><ChevronDown className="ecx-icon ecx-icon-sm" /></>}>
              {(close) => transforms.map((t, i) => {
                const to = registry.get(t.to);
                return <MenuItem key={i} icon={to?.icon} label={`${to?.title ?? t.to}${t.title ? ` ${t.title}` : ""}`} onClick={() => { close(); applyRangeTransform(store, registry, t); focusCanvas(ui); }} />;
              })}
            </Dropdown>
          ) : <span className="ecx-tool is-static ecx-toolbar-type" title={name}><Blocks className="ecx-icon" /><span className="ecx-tool-text ecx-toolbar-name">{name}</span></span>}
          {typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches && <SelectOnButton />}
        </div>
        {alignIds.length > 0 && (
          <div className="ecx-tool-group">
            {([["left", AlignLeft, labels.alignLeft], ["center", AlignCenter, labels.alignCenter], ["right", AlignRight, labels.alignRight]] as const).map(([v, I, l]) => (
              <ToolButton key={v} label={l} active={alignAll(v)} onClick={() => { const next = alignAll(v) ? undefined : v; store.keepRange(() => store.setAttrs(alignIds, { textAlign: next })); focusCanvas(ui); }}><I className="ecx-icon" /></ToolButton>
            ))}
          </div>
        )}
        {store.formatTargets().length > 0 && <MarkTools target={storeMarks(store, () => focusCanvas(ui))} onLink={() => setLink("range")} />}
        <NoteButton />
        <div className="ecx-tool-group">
          <Dropdown label={labels.more} trigger={<MoreVertical className="ecx-icon" />}>
            {(close) => <RangeMenuItems close={close} />}
          </Dropdown>
        </div>
      </div>
      {link === "range" && <LinkPopover viewKey="range" top={rect ? rect.bottom + 4 : top + height + 4} left={left} onClose={() => setLink(null)} />}
    </>
  );
}

/** Mục của menu khi đang bôi đen qua nhiều khối (menu ⋮ và chuột phải trong vùng chọn). */
function RangeMenuItems({ close }: { close(): void }) {
  const { store, ui, labels } = useEditor();
  const info = store.rangeInfo();
  if (!info) return null;
  const removable = [...info.whole, info.last.id].every((id) => store.canRemove(id));
  const copy = async () => {
    const s = serializeBlocks(store.rangeContent());
    try {
      await navigator.clipboard.write([new ClipboardItem({ "text/plain": new Blob([s.text], { type: "text/plain" }), "text/html": new Blob([s.html], { type: "text/html" }) })]);
      return true;
    } catch { return false; }
  };
  const done = (fn: () => void) => () => { close(); fn(); focusCanvas(ui); };
  const marks: Array<[string, typeof Bold, string, string?]> = [["bold", Bold, labels.bold, `${mod}B`], ["italic", Italic, labels.italic, `${mod}I`], ["underline", Underline, labels.underline, `${mod}U`], ["strike", Strikethrough, labels.strike, undefined]];
  return (
    <>
      {removable && <MenuItem icon={Scissors} label={labels.cut} shortcut={`${mod}X`} onClick={done(() => { void copy().then((ok) => { if (ok) store.deleteRange(); }); })} />}
      <MenuItem icon={Copy} label={labels.copy} shortcut={`${mod}C`} onClick={done(() => void copy())} />
      {removable && <MenuItem icon={Trash2} label={labels.remove} danger onClick={() => { close(); store.deleteRange(); }} />}
      {store.formatTargets().length > 0 && <>
        <div className="ecx-menu-sep" role="separator" />
        {marks.map(([name, I, l, k]) => <MenuItem key={name} icon={I} label={store.hasMark(name) ? `✓ ${l}` : l} shortcut={k} onClick={done(() => store.toggleMark(name))} />)}
        <MenuItem icon={Link2} label={labels.link} shortcut={`${mod}K`} onClick={() => { close(); ui.openLink?.("range"); }} />
        <MenuItem icon={RemoveFormatting} label={labels.clearFormats} onClick={done(() => store.clearMarks())} />
      </>}
    </>
  );
}

/** Mục của menu ⋮ trên thanh công cụ khối — dùng chung với menu chuột phải (BlockContextMenu). */
export function BlockMenuItems({ ids, close, onDialog }: { ids: string[]; close(): void; onDialog(kind: "lock" | "rename"): void }) {
  const ctx = useEditor();
  const { store, ui, labels } = ctx;
  const nodes = ids.map((id) => store.block(id)).filter(Boolean) as BNode[];
  const loc = nodes[0] ? store.locate(nodes[0].id) : null;
  if (!loc) return null;
  const first = nodes[0];
  const parent = loc.parent;
  const ordered = topLevelOrdered(store.getState().docs[loc.docId].blocks, ids);
  const movable = ordered.every((id) => store.canMove(id));
  const removable = ordered.every((id) => store.canRemove(id));
  const insertable = store.canInsertInto(parent?.id ?? null);
  const canGroup = canContain(parent?.type ?? null, "group");
  const styleEditable = ordered.every((id) => !store.isContentOnly(id) && store.modeOf(id) !== "disabled");
  const hidden = isHidden(first);
  const copy = async () => {
    const s = serializeBlocks(ordered.map((id) => store.block(id)!));
    try {
      await navigator.clipboard.write([new ClipboardItem({ "text/plain": new Blob([s.text], { type: "text/plain" }), "text/html": new Blob([s.html], { type: "text/html" }) })]);
      return true;
    } catch { return false; /* trình duyệt chặn ghi clipboard: người dùng vẫn chép được bằng Ctrl+C */ }
  };
  /** Tạo mẫu từ các khối đang chọn; mẫu đồng bộ → thay khối bằng tham chiếu tới mẫu. */
  const createPattern = async () => {
    const picked = ordered.map((id) => store.block(id)!).filter(Boolean);
    const res = await ctx.host.createPattern!(contentFromBlocks(picked));
    if (!res?.synced) return;
    const ref = makeBlock("syncedPattern", { ref: res.ref });
    store.batch(() => {
      store.replace(ordered[0], [ref], { select: { ids: [ref.id], editing: null }, caret: null });
      if (ordered.length > 1) store.remove(ordered.slice(1), { focusNeighbor: false });
    });
  };
  // Bảng: chuột phải trong ô / trên vùng ô đang bôi đen → thao tác của bảng (chèn / xoá hàng, cột, gộp, tách ô, hàng tiêu đề)
  const tctx = first.type === "table" ? null : tableContext(store, first.id);
  const cellRange = ids.length > 0 ? selectedCellRect(store, ids) : null;
  const onlyCells = nodes.length > 0 && nodes.every((n) => n.type === "tableCell" || n.type === "tableHeader");
  const tableItems = tctx && (
    <>
      {cellRange && ids.length > 1 && <MenuItem icon={TableCellsMerge} label={labels.mergeCells} onClick={() => { close(); mergeRange(store, cellRange.table, cellRange.docId, cellRange.rect); }} />}
      {cellRange && <MenuItem icon={Eraser} label={labels.clearCells} onClick={() => { close(); clearCells(store, cellRange.table, ids); }} />}
      {!(cellRange && ids.length > 1) && canMerge(tctx, "right") && <MenuItem icon={TableCellsMerge} label={labels.mergeRight} onClick={() => { close(); mergeCells(store, tctx, "right"); }} />}
      {!(cellRange && ids.length > 1) && canMerge(tctx, "down") && <MenuItem icon={TableCellsMerge} label={labels.mergeDown} onClick={() => { close(); mergeCells(store, tctx, "down"); }} />}
      {canSplit(tctx) && <MenuItem icon={TableCellsSplit} label={labels.splitCell} onClick={() => { close(); splitCell(store, tctx); }} />}
      <MenuItem icon={Rows3} label={labels.selectRow} onClick={() => { close(); selectCells(store, tctx, "row"); }} />
      <MenuItem icon={Columns3} label={labels.selectColumn} onClick={() => { close(); selectCells(store, tctx, "column"); }} />
      <MenuItem icon={Table2} label={labels.selectAllCells} onClick={() => { close(); selectCells(store, tctx, "all"); }} />
      <MenuItem icon={ArrowUpToLine} label={labels.rowBefore} onClick={() => { close(); addRow(store, tctx, false); }} />
      <MenuItem icon={ArrowDownToLine} label={labels.rowAfter} onClick={() => { close(); addRow(store, tctx, true); }} />
      <MenuItem icon={ArrowLeftToLine} label={labels.colBefore} onClick={() => { close(); addColumn(store, tctx, false); }} />
      <MenuItem icon={ArrowRightToLine} label={labels.colAfter} onClick={() => { close(); addColumn(store, tctx, true); }} />
      <MenuItem icon={Heading} label={`${labels.headerRow}${hasHeaderRow(tctx.table) ? " ✓" : ""}`} onClick={() => { close(); toggleHeaderRow(store, tctx); }} />
      <MenuItem icon={Trash2} label={labels.deleteRow} danger onClick={() => { close(); deleteRow(store, tctx); }} />
      <MenuItem icon={Trash2} label={labels.deleteColumn} danger onClick={() => { close(); deleteColumn(store, tctx); }} />
    </>
  );
  // Khối con của một phần tử lặp (cột, tab, mục accordion, slide, nút…): chuột phải ngay trong chữ vẫn nhân đôi / xoá được phần tử đó, không phải chọn lên cha trước
  const REPEAT = new Set(["column", "tab", "details", "button", "listItem"]);
  const repeatLoc = REPEAT.has(first.type) ? null : [...loc.ancestors].reverse().map((id) => store.locate(id)).find((l) => l && REPEAT.has(l.block.type) && l.parent && (l.parent.content?.length ?? 0) > 1) ?? null;
  const repeatItems = repeatLoc && !tctx && (
    <>
      <MenuItem icon={CopyPlus} label={`${labels.duplicate}: ${ctx.registry.get(repeatLoc.block.type)?.title ?? repeatLoc.block.type}`} onClick={() => { close(); store.duplicate([repeatLoc.block.id]); }} />
      {store.canRemove(repeatLoc.block.id) && <MenuItem icon={Trash2} label={`${labels.remove}: ${ctx.registry.get(repeatLoc.block.type)?.title ?? repeatLoc.block.type}`} danger onClick={() => { close(); store.remove([repeatLoc.block.id]); }} />}
      <MenuItem icon={ArrowUpLeft} label={labels.selectParent} onClick={() => { close(); store.select([repeatLoc.block.id], { editing: null }); }} />
    </>
  );
  // Đang bôi đen nhiều ô: chỉ có thao tác của bảng (nhân đôi / cắt / xoá "ô" không có nghĩa)
  if (onlyCells && tableItems) return tableItems;
  return (
    <>
      {tableItems && <>{tableItems}<div className="ecx-menu-sep" role="separator" /></>}
      {repeatItems && <>{repeatItems}<div className="ecx-menu-sep" role="separator" /></>}
      {insertable && <>
        <MenuItem icon={CopyPlus} label={labels.duplicate} shortcut={`${mod}⇧D`} onClick={() => { close(); store.duplicate(ordered); }} />
        <MenuItem icon={ArrowUpToLine} label={labels.insertBefore} shortcut={`${mod}⌥T`} onClick={() => { close(); insertSibling(store, ordered[0], 0); }} />
        <MenuItem icon={ArrowDownToLine} label={labels.insertAfter} shortcut={`${mod}⌥Y`} onClick={() => { close(); insertSibling(store, ordered[ordered.length - 1], 1); }} />
      </>}
      <MenuItem icon={Copy} label={labels.copy} shortcut={`${mod}C`} onClick={() => { close(); void copy(); }} />
      {removable && <MenuItem icon={Scissors} label={labels.cut} shortcut={`${mod}X`} onClick={() => { close(); void copy().then((ok) => { if (ok) store.remove(ordered); }); /* chép không được thì không xoá */ }} />}
      <MenuItem icon={Paintbrush} label={labels.copyStyle} onClick={() => { close(); copyStyle(first.attrs); ui.announce(labels.styleCopied); }} />
      {hasCopiedStyle() && styleEditable && <MenuItem icon={ClipboardPaste} label={labels.pasteStyle} onClick={() => { close(); store.setAttrs(ordered, pastedStyle()!); }} />}
      {ctx.host.createPattern && <MenuItem icon={Shapes} label={labels.createPattern} onClick={() => { close(); void createPattern(); }} />}
      {blockActionsFor(nodes.map((n) => n.type)).map((a) => (
        <MenuItem key={a.id} icon={a.icon} label={ctx.host.translate ? ctx.host.translate(a.label) : a.label} onClick={() => {
          close();
          Promise.resolve(a.run({ blocks: nodes.map((b) => ({ id: b.id, type: b.type, attrs: b.attrs })), setAttrs: (x) => store.setAttrs(ordered, x) }))
            .catch((e) => console.warn("[ecomweb-editor] block action", a.id, e));
        }} />
      ))}
      {canGroup && removable && movable && insertable && <MenuItem icon={GroupIcon} label={labels.group} onClick={() => { close(); store.wrap(ordered, "group"); }} />}
      {nodes.length === 1 && first.content && first.type === "group" && removable && <MenuItem icon={Ungroup} label={labels.ungroup} onClick={() => { close(); store.unwrap(first.id); }} />}
      {nodes.length === 1 && !store.isContentOnly(first.id) && <MenuItem icon={Lock} label={labels.lock} onClick={() => { close(); onDialog("lock"); }} />}
      {nodes.length === 1 && <MenuItem icon={PenLine} label={labels.rename} onClick={() => { close(); onDialog("rename"); }} />}
      {styleEditable && <MenuItem icon={hidden ? Eye : EyeOff} label={hidden ? labels.show : labels.hide} onClick={() => { close(); toggleHidden(store, ordered); }} />}
      {removable && <MenuItem icon={Trash2} label={labels.remove} shortcut="⇧⌥Z" danger onClick={() => { close(); store.remove(ordered); }} />}
    </>
  );
}

/**
 * Menu chuột phải trên khối: cùng mục với menu ⋮ (BlockMenuItems). Mở bằng chuột phải, Shift+F10 hoặc phím Menu (khung soạn gọi ui.openContextMenu);
 * ↑/↓/Home/End đi giữa các mục, Esc / Tab / bấm ra ngoài / cuộn thì đóng.
 */
export function BlockContextMenu() {
  const { ui, store, labels } = useEditor();
  useUiTick();
  const at = ui.contextMenu;
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const [dlg, setDlg] = useState<{ kind: "lock" | "rename"; block: BNode } | null>(null);
  // refocus: bàn phím quay về khối (Esc / Tab) hoặc khung soạn (chọn mục xong — khối có thể đã bị xoá / thay)
  const close = (refocus?: "block" | "canvas") => {
    const id = ui.contextMenu?.ids[0];
    ui.openContextMenu(null);
    const root = ui.canvasDoc?.querySelector<HTMLElement>(".ecx-canvas-root");
    if (refocus) ((refocus === "block" && id && ui.blockEl(id)) || root)?.focus({ preventScroll: true });
  };
  useLayoutEffect(() => {
    const m = ref.current;
    if (!at || !m) { setPos(null); return; }
    // Gốc toạ độ của "fixed" có thể là khối cha có transform (như Dropdown): đo rồi trừ ra
    const origin = m.getBoundingClientRect();
    const p = menuPosition(at.x, at.y, m.offsetWidth, m.offsetHeight, window.innerWidth, window.innerHeight);
    setPos({ top: p.top - Math.round(origin.top), left: p.left - Math.round(origin.left) });
  }, [at]);
  useEffect(() => { if (pos) ref.current?.querySelector<HTMLElement>("[role=menuitem]")?.focus(); }, [pos]);
  useEffect(() => {
    if (!at) return;
    const docs = [document, ui.canvasDoc].filter(Boolean) as Document[];
    try { if (window.parent !== window) docs.push(window.parent.document); } catch { /* khác origin */ }
    const outside = (e: Event) => { if (!ref.current?.contains(e.target as Node)) close(); };
    const resize = () => close();
    for (const d of docs) { d.addEventListener("mousedown", outside, true); d.addEventListener("scroll", outside, true); }
    window.addEventListener("resize", resize);
    return () => { for (const d of docs) { d.removeEventListener("mousedown", outside, true); d.removeEventListener("scroll", outside, true); } window.removeEventListener("resize", resize); };
  }, [at, ui]);
  return (
    <>
      {at && (
        <div ref={ref} className="ecx-menu is-floating ecx-context-menu" role="menu" aria-label={labels.blockMenu}
          style={pos ? { top: pos.top, left: pos.left } : { visibility: "hidden", top: 0, left: 0 }}
          onContextMenu={(e) => e.preventDefault()}
          onKeyDown={(e) => {
            const items = Array.from(e.currentTarget.querySelectorAll<HTMLElement>("[role=menuitem]"));
            const i = items.indexOf(document.activeElement as HTMLElement);
            const go = (n: number) => { e.preventDefault(); items[(n + items.length) % items.length]?.focus(); };
            if (e.key === "ArrowDown") go(i + 1);
            else if (e.key === "ArrowUp") go(i < 0 ? -1 : i - 1);
            else if (e.key === "Home") go(0);
            else if (e.key === "End") go(-1);
            else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close("block"); }
            else if (e.key === "Tab") { e.preventDefault(); close("block"); }
          }}>
          {at.range ? <RangeMenuItems close={() => close()} /> : <BlockMenuItems ids={at.ids} close={() => close("canvas")} onDialog={(kind) => { const b = store.block(at.ids[0]); if (b) setDlg({ kind, block: b }); }} />}
        </div>
      )}
      {dlg?.kind === "lock" && <LockDialog block={dlg.block} onClose={() => setDlg(null)} />}
      {dlg?.kind === "rename" && <RenameDialog block={dlg.block} onClose={() => setDlg(null)} />}
    </>
  );
}

/** Hộp sửa liên kết của chữ đang chọn (con trỏ trong liên kết → sửa cả liên kết). */
function LinkPopover({ viewKey, top, left, onClose }: { viewKey: string; top: number; left: number; onClose(): void }) {
  const { labels, host, ui, store } = useEditor();
  // "range": áp cho vùng chữ của store (qua nhiều khối / các khối đang chọn)
  const multi = viewKey === "range";
  const view = multi ? undefined : richViews.get(viewKey);
  const range = view ? linkRange(view) : null;
  const linked = multi ? store.markAttr("link", "href") : null;
  const current = multi ? (linked ? { href: linked, target: store.markAttr("link", "target") ?? undefined } : undefined) : (range?.mark?.attrs as { href?: string; target?: string } | undefined);
  const finish = () => { if (view) focusView(view); else focusCanvas(ui); onClose(); };
  const [href, setHref] = useState(current?.href ?? "");
  const [blank, setBlank] = useState(current?.target === "_blank");
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { input.current?.focus(); input.current?.select(); }, []);
  // Gõ vài ký tự (không phải URL đầy đủ) → gợi ý trang / bài viết của website
  const [hits, setHits] = useState<LinkHit[]>([]);
  const [pick, setPick] = useState(-1);
  const typed = href.trim();
  const isUrl = /^(https?:|mailto:|tel:|#)/i.test(typed);
  useEffect(() => {
    if (!host.searchLinks || isUrl) { setHits([]); setPick(-1); return; }
    let alive = true;
    const h = setTimeout(() => { host.searchLinks!(typed.replace(/^\//, "")).then((r) => { if (alive) { setHits(r); setPick(-1); } }).catch(() => { if (alive) setHits([]); }); }, 220);
    return () => { alive = false; clearTimeout(h); };
  }, [typed, isUrl, host]);
  if (!multi && (!view || !range)) return null;
  // Hộp nằm ngay dưới chữ đang chọn (như WP); không đo được → dùng vị trí thanh công cụ
  let at = { top, left };
  try {
    const fr = ui.canvasFrame?.getBoundingClientRect();
    if (view && range && fr && ui.canvasFrame) {
      const sc = fr.width / (ui.canvasFrame.offsetWidth || 1);
      const a = view.coordsAtPos(range.from), b = view.coordsAtPos(range.to);
      const w = 340;
      at = { top: Math.round(fr.top + Math.max(a.bottom, b.bottom) * sc + 6), left: Math.round(Math.max(8, Math.min(fr.left + a.left * sc, window.innerWidth - w - 8))) };
    }
  } catch { /* giữ vị trí cũ */ }
  const apply = () => {
    const url = href.trim();
    const ok = !!url && /^(https?:|mailto:|tel:|\/|#)/i.test(url);
    if (!view || !range) { store.setMark("link", ok ? { href: url, target: blank ? "_blank" : null, rel: blank ? "noopener" : null } : null); finish(); return; }
    let { from, to } = range;
    const tr = view.state.tr;
    if (from === to) { if (!ok) { finish(); return; } tr.insertText(url, from); to = from + url.length; }
    tr.removeMark(from, to, view.state.schema.marks.link);
    if (ok) tr.addMark(from, to, view.state.schema.marks.link.create({ href: url, target: blank ? "_blank" : null, rel: blank ? "noopener" : null }));
    tr.setSelection(TextSelection.create(tr.doc, to));
    view.dispatch(tr);
    finish();
  };
  return (
    <form className="ecx-popover ecx-link-popover" data-ecx-link-popover style={{ top: at.top, left: at.left }} onSubmit={(e) => { e.preventDefault(); apply(); }} onKeyDown={(e) => { if (e.key === "Escape") { e.preventDefault(); finish(); } }}>
      <input ref={input} className="ecx-search" type="text" inputMode="url" placeholder={host.searchLinks ? labels.linkSearchPlaceholder : "https://…"} value={href} onChange={(e) => setHref(e.target.value)} aria-label={labels.linkUrl}
        role={host.searchLinks ? "combobox" : undefined} aria-expanded={host.searchLinks ? hits.length > 0 : undefined} aria-autocomplete={host.searchLinks ? "list" : undefined}
        onKeyDown={(e) => {
          if (!hits.length) return;
          if (e.key === "ArrowDown") { e.preventDefault(); setPick((i) => (i + 1) % hits.length); }
          else if (e.key === "ArrowUp") { e.preventDefault(); setPick((i) => (i <= 0 ? hits.length - 1 : i - 1)); }
          else if (e.key === "Enter" && pick >= 0) { e.preventDefault(); e.stopPropagation(); setHref(hits[pick].url); setHits([]); setPick(-1); }
        }} />
      {hits.length > 0 && (
        <ul role="listbox" className="ecx-link-hits" style={{ listStyle: "none", margin: "4px 0 0", padding: 0, maxHeight: 220, overflowY: "auto", border: "1px solid var(--ecx-ed-line, #e2e8f0)", borderRadius: 6 }}>
          {hits.map((h, i) => (
            <li key={h.url + i} role="option" aria-selected={i === pick}>
              <button type="button" onMouseDown={(e) => { e.preventDefault(); setHref(h.url); setHits([]); setPick(-1); input.current?.focus(); }}
                style={{ display: "flex", width: "100%", gap: 8, alignItems: "baseline", padding: "6px 8px", textAlign: "left", border: 0, cursor: "pointer", background: i === pick ? "var(--ecx-ed-active, #e6eef3)" : "transparent", color: "inherit", font: "inherit" }}>
                <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{h.title || h.url}<span style={{ display: "block", fontSize: 11, opacity: 0.65 }}>{h.url}</span></span>
                {h.type && <span style={{ fontSize: 11, opacity: 0.7, flex: "none" }}>{h.type}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
      <Checkbox checked={blank} onChange={(e) => setBlank(e.target.checked)} label={labels.openNewTab} />
      <div className="ecx-popover-actions">
        {current && <Button onClick={() => { if (view && range) view.dispatch(view.state.tr.removeMark(range.from, range.to, view.state.schema.marks.link)); else store.setMark("link", null); finish(); }}><Link2Off className="ecx-icon" /> {labels.unlink}</Button>}
        <Button variant="primary" type="submit">{labels.apply}</Button>
      </div>
    </form>
  );
}

/** Đoạn chữ áp liên kết: vùng bôi đen, hoặc cả liên kết đang có con trỏ ở trong. */
function linkRange(view: EditorView) {
  const { from, to, empty, $from } = view.state.selection;
  const type = view.state.schema.marks.link;
  if (!empty) {
    let mark = null as ReturnType<typeof type.create> | null;
    view.state.doc.nodesBetween(from, to, (n) => { const m = type.isInSet(n.marks); if (m) mark = m; });
    return { from, to, mark };
  }
  const mark = type.isInSet($from.marks()) ?? ($from.nodeBefore ? type.isInSet($from.nodeBefore.marks) : null);
  if (!mark) return { from, to: from, mark: null }; // chưa chọn chữ → chèn liên kết mới tại con trỏ
  let start = from, end = from;
  const doc = view.state.doc;
  while (start > 0 && doc.nodeAt(start - 1) && mark.isInSet(doc.nodeAt(start - 1)!.marks)) start--;
  while (end < doc.content.size && doc.nodeAt(end) && mark.isInSet(doc.nodeAt(end)!.marks)) end++;
  return { from: start, to: end, mark };
}

function unionRect(rects: Array<DOMRect | null>): DOMRect | null {
  const list = rects.filter(Boolean) as DOMRect[];
  if (!list.length) return null;
  const l = Math.min(...list.map((r) => r.left)), t = Math.min(...list.map((r) => r.top));
  const r = Math.max(...list.map((x) => x.right)), b = Math.max(...list.map((x) => x.bottom));
  return new DOMRect(l, t, r - l, b - t);
}
const firstText = (b: BNode): string | null => (b.inline ? b.id : (b.content ?? []).map(firstText).find(Boolean) ?? null);

/** Đường thả khi kéo khối. */
export function DropIndicator() {
  const { ui, labels, store, registry } = useEditor();
  useUiTick();
  const t = ui.drag?.target;
  if (!ui.drag) return null;
  return (
    <>
      {/* key theo chỗ thả: sang chỗ mới thì thanh chạy lại từ giữa ra hai đầu (như WordPress) */}
      {t && <div key={`${t.docId}:${t.parentId}:${t.index}`} className="ecx-drop-line" style={{ left: t.rect.left, top: t.rect.top, width: t.rect.width, height: t.rect.height }} data-horizontal={t.horizontal || undefined} />}
      <div className={t ? "ecx-drag-chip" : "ecx-drag-chip is-blocked"} style={{ left: ui.drag.x + 12, top: ui.drag.y + 12 }}>{(() => {
        // Tên khối đang kéo (nhiều khối: số lượng); không có chỗ thả hợp lệ → mờ đi
        const type = registry.get(ui.drag.newType ?? store.block(ui.drag.ids[0] ?? "")?.type ?? "");
        const Icon = type?.icon;
        return <>{ui.drag.copy ? <CopyPlus className="ecx-icon ecx-icon-sm" /> : Icon && <Icon className="ecx-icon ecx-icon-sm" />}{ui.drag.copy && `${labels.duplicate}: `}{ui.drag.ids.length > 1 ? `${ui.drag.ids.length} ${labels.blocks}` : type?.title ?? labels.drag}</>;
      })()}</div>
    </>
  );
}

/** Hộp khoá khối: không cho di chuyển / xoá; khối chứa: khoá bố cục bên trong hoặc chỉ cho sửa nội dung. */
/** Tab / Shift+Tab xoay vòng trong hộp thoại (tự chuyển focus — WebKit mặc định không Tab tới nút nên focus thoát ra ngoài). */
function trapTab(e: ReactKeyboardEvent<HTMLElement>) {
  if (e.key !== "Tab") return;
  const items = [...e.currentTarget.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), select, textarea, a[href], [tabindex]:not([tabindex="-1"])')];
  if (!items.length) return;
  e.preventDefault();
  const i = items.indexOf(e.target as HTMLElement);
  items[(i + (e.shiftKey ? -1 : 1) + items.length) % items.length].focus();
}

function LockDialog({ block, onClose }: { block: BNode; onClose(): void }) {
  const { store, labels } = useEditor();
  const lock = (block.attrs.lock as { move?: boolean; remove?: boolean } | undefined) ?? {};
  const tl = block.attrs.templateLock as string | undefined;
  const setLock = (k: "move" | "remove", v: boolean) => {
    const next = { ...lock, [k]: v || undefined };
    store.setAttrs([block.id], { lock: next.move || next.remove ? next : undefined });
  };
  return (
    <div className="ecx-modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }} onKeyDown={(e) => { if (e.key === "Escape") onClose(); else trapTab(e); }}>
      <div className="ecx-modal" role="dialog" aria-modal="true" aria-label={labels.lockTitle}>
        <header className="ecx-modal-header"><h2>{labels.lockTitle}</h2></header>
        <div className="ecx-lock-body">
          <Checkbox checked={!!lock.move} onChange={(e) => setLock("move", e.target.checked)} autoFocus label={labels.lockMove} />
          <Checkbox checked={!!lock.remove} onChange={(e) => setLock("remove", e.target.checked)} label={labels.lockRemove} />
          {block.content && <>
            <Checkbox checked={tl === "all"} onChange={(e) => store.setAttrs([block.id], { templateLock: e.target.checked ? "all" : undefined })} label={labels.lockInner} />
            <Checkbox checked={tl === "contentOnly"} onChange={(e) => store.setAttrs([block.id], { templateLock: e.target.checked ? "contentOnly" : undefined })} label={labels.lockContentOnly} />
          </>}
          <div className="ecx-popover-actions"><Button variant="primary" onClick={onClose}>{labels.apply2}</Button></div>
        </div>
      </div>
    </div>
  );
}

/** Đổi tên khối (chỉ trong trình soạn: cây khối, bảng cài đặt, đường dẫn khối). Để trống = tên mặc định. */
function RenameDialog({ block, onClose }: { block: BNode; onClose(): void }) {
  const { store, labels, registry } = useEditor();
  const [name, setName] = useState(typeof block.attrs.customName === "string" ? block.attrs.customName : "");
  const save = () => { store.setAttrs([block.id], { customName: name.trim().slice(0, 80) || undefined }); onClose(); };
  return (
    <div className="ecx-modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }} onKeyDown={(e) => { if (e.key === "Escape") onClose(); else trapTab(e); }}>
      <div className="ecx-modal" role="dialog" aria-modal="true" aria-label={labels.renameTitle}>
        <header className="ecx-modal-header"><h2>{labels.renameTitle}</h2></header>
        <form className="ecx-lock-body" onSubmit={(e) => { e.preventDefault(); save(); }}>
          <TextInput value={name} maxLength={80} placeholder={registry.get(block.type)?.title ?? block.type} aria-label={labels.renameTitle} autoFocus onChange={(e) => setName(e.target.value)} />
          <div className="ecx-popover-actions">
            <Button onClick={onClose}>{labels.cancel}</Button>
            <Button variant="primary" type="submit">{labels.save}</Button>
          </div>
        </form>
      </div>
    </div>
  );
}

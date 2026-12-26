import type { RichMark, RichNode } from "@ecomcx/ecomweb-content";
import { cloneBlock, inlineLength, joinInline, kindOf, makeBlock, splitInline, type BNode } from "./model";
import { findBlock, locateBlock, flatten, insertBlocks, mapBlock, moveBlocks, removeBlocks, setAttrs, sibling, topLevelOrdered, type Location } from "./ops";
import { canContain, leavesItem, fixTree } from "./structure";

/**
 * Store của trình soạn: nhiều tài liệu cùng lúc (bài/template đang mở + header, footer, mẫu đồng bộ lồng bên trong),
 * một lịch sử hoàn tác chung xuyên tài liệu, vùng chọn khối, yêu cầu đặt con trỏ cho khối chữ.
 * Không phụ thuộc React — React đọc qua useSyncExternalStore (hooks.ts).
 */
export type EditingMode = "default" | "contentOnly" | "disabled";

export interface DocRecord {
  id: string;
  /** Loại tài liệu của ứng dụng: post, template, part, pattern… */
  kind: string;
  /** Tham chiếu của ứng dụng (slug phần dùng chung, id mẫu…). */
  ref?: unknown;
  title?: string;
  blocks: BNode[];
  /** Bản đã lưu — `blocks !== saved` là có thay đổi chưa lưu. */
  saved: BNode[];
  status: "loading" | "ready" | "error";
  error?: string;
  mode: EditingMode;
}

/** Yêu cầu đặt con trỏ: khối chữ đọc rồi xoá (consumeCaret). */
export interface Caret {
  id: string;
  /** Vị trí ký tự; -1 = cuối. `to` có = chọn đoạn [offset, to]. */
  offset: number;
  to?: number;
}

export interface Selection {
  /** Các khối đang chọn (chọn khối, không phải chọn chữ). Rỗng = không chọn. */
  ids: string[];
  /** Khối đang gõ chữ (chọn ngầm) — thanh công cụ, bảng cài đặt dùng khối này khi ids rỗng. */
  editing: string | null;
}

export interface EditorState {
  docs: Record<string, DocRecord>;
  rootId: string;
  /** Chế độ tập trung: tài liệu đang sửa riêng (đỉnh ngăn xếp), rỗng = tài liệu gốc. */
  focus: string[];
  selection: Selection;
  caret: Caret | null;
  /** Tăng mỗi lần thay đổi nội dung (để UI biết cần đo lại vị trí). */
  revision: number;
  /**
   * Template bao quanh tài liệu gốc (chế độ "sửa trang trong template"): template hiện nhưng khoá,
   * khối "Nội dung bài" trong template là chỗ sửa tài liệu gốc. null = chỉ hiện tài liệu gốc.
   */
  frameId: string | null;
  /** Chọn chữ qua nhiều khối (kéo chuột / Shift+mũi tên ra ngoài khối): điểm neo → điểm đầu, cùng một tài liệu. null = không. */
  range: TextRange | null;
}

export interface TextPoint { id: string; offset: number }
export interface TextRange { anchor: TextPoint; head: TextPoint }

interface Change { docId: string; before: BNode[]; after: BNode[] }
interface HistoryEntry {
  changes: Change[];
  selBefore: Selection;
  selAfter: Selection;
  caretBefore: Caret | null;
  caretAfter: Caret | null;
  key?: string;
  time: number;
  /** Sửa trong lúc giữ vùng bôi đen (định dạng, căn lề, đổi loại): hoàn tác / làm lại giữ nguyên vùng đó. */
  keptRange?: boolean;
}

export interface CommitOptions {
  /** Gộp với lần sửa trước cùng khoá trong 1 giây (gõ chữ liên tục = một lần hoàn tác). */
  merge?: string;
  /** Không ghi lịch sử (nạp tài liệu, đồng bộ từ ngoài). */
  history?: false;
  /** Chỉ đổi chữ / thuộc tính, không đổi cấu trúc → bỏ qua kiểm tra cấu trúc cả cây (gõ phím trong tài liệu dài). */
  structural?: false;
  select?: Partial<Selection>;
  caret?: Caret | null;
}

const MERGE_MS = 1000;
const HISTORY_LIMIT = 300;
const emptySel: Selection = { ids: [], editing: null };

export class EditorStore {
  private state: EditorState;
  private listeners = new Set<() => void>();
  private undoStack: HistoryEntry[] = [];
  private redoStack: HistoryEntry[] = [];
  private batchDepth = 0;
  private pending: HistoryEntry | null = null;
  private keeping = 0;
  /** Yêu cầu chọn chữ có đầu đang kéo ở phía trước (chọn ngược) — ô chữ đặt đúng chiều để Shift+mũi tên đi tiếp. */
  private reversed = new WeakSet<Caret>();
  isReversed(c: Caret) { return this.reversed.has(c); }

  constructor(root: { id?: string; kind?: string; ref?: unknown; title?: string; blocks: BNode[] }) {
    const id = root.id ?? "root";
    const blocks = fixTree(root.blocks);
    this.state = {
      docs: { [id]: { id, kind: root.kind ?? "post", ref: root.ref, title: root.title, blocks, saved: blocks, status: "ready", mode: "default" } },
      rootId: id,
      focus: [],
      selection: emptySel,
      caret: null,
      range: null,
      revision: 0,
      frameId: null,
    };
  }

  /** Đặt / bỏ template bao quanh (tài liệu đã có trong store, thường ở chế độ disabled). */
  setFrame(docId: string | null) { if (this.state.frameId !== docId) this.set({ frameId: docId, selection: emptySel, caret: null }); }

  // -------------------------------------------------------------------------
  // Đọc / theo dõi
  // -------------------------------------------------------------------------
  getState = (): EditorState => this.state;
  subscribe = (l: () => void) => { this.listeners.add(l); return () => { this.listeners.delete(l); }; };
  private emit() { this.listeners.forEach((l) => l()); }
  // Đổi vùng chọn / con trỏ mà không nói gì về dải chữ → bỏ dải chữ
  private set(next: Partial<EditorState>) { this.state = { ...this.state, ...(("selection" in next || "caret" in next) && !("range" in next) ? { range: null } : {}), ...next }; this.emit(); }

  get canUndo() { return this.undoStack.length > 0; }
  get canRedo() { return this.redoStack.length > 0; }

  doc(id: string): DocRecord | undefined { return this.state.docs[id]; }
  /** Tài liệu đang hiện trên khung soạn (chế độ tập trung hoặc gốc). */
  get activeDocId() { return this.state.focus[this.state.focus.length - 1] ?? this.state.rootId; }

  /** Tìm khối trong mọi tài liệu. */
  locate(id: string): (Location & { docId: string }) | null {
    for (const d of Object.values(this.state.docs)) {
      const loc = locateBlock(d.blocks, id);
      if (loc) return { ...loc, docId: d.id };
    }
    return null;
  }
  block(id: string): BNode | null { return this.locate(id)?.block ?? null; }

  /** Khối đang thao tác: chọn khối hoặc khối đang gõ chữ. */
  get currentIds(): string[] {
    const s = this.state.selection;
    return s.ids.length ? s.ids : s.editing ? [s.editing] : [];
  }

  isDirty(docId?: string) {
    const docs = docId ? [this.state.docs[docId]].filter(Boolean) : Object.values(this.state.docs);
    return docs.some((d) => d.blocks !== d.saved);
  }
  dirtyDocs(): DocRecord[] { return Object.values(this.state.docs).filter((d) => d.blocks !== d.saved); }

  /** Khối có sửa được không (theo chế độ của tài liệu chứa nó). */
  modeOf(blockId: string): EditingMode {
    const loc = this.locate(blockId);
    return loc ? this.state.docs[loc.docId].mode : "disabled";
  }

  // -------------------------------------------------------------------------
  // Khoá khối: attrs.lock { move, remove } trên khối; attrs.templateLock trên khối chứa (all | insert | contentOnly),
  // áp cho mọi khối bên trong tới khi gặp khối chứa khác có templateLock riêng.
  // -------------------------------------------------------------------------
  /** templateLock có hiệu lực với khối con của `parentId` (null = cấp cao nhất của tài liệu). */
  templateLockOf(parentId: string | null): "all" | "insert" | "contentOnly" | undefined {
    let id = parentId;
    while (id) {
      const loc = this.locate(id);
      if (!loc) return undefined;
      const tl = loc.block.attrs.templateLock;
      if (tl === "all" || tl === "insert" || tl === "contentOnly") return tl;
      if (tl === false || tl === "none") return undefined;
      id = loc.parent?.id ?? null;
    }
    return undefined;
  }
  private parentOf(id: string): string | null | undefined { const loc = this.locate(id); return loc ? loc.parent?.id ?? null : undefined; }
  canRemove(id: string): boolean {
    const loc = this.locate(id);
    if (!loc || (loc.block.attrs.lock as { remove?: boolean } | undefined)?.remove) return false;
    return !this.templateLockOf(loc.parent?.id ?? null);
  }
  canMove(id: string): boolean {
    const loc = this.locate(id);
    if (!loc || (loc.block.attrs.lock as { move?: boolean } | undefined)?.move) return false;
    const tl = this.templateLockOf(loc.parent?.id ?? null);
    return tl !== "all" && tl !== "contentOnly";
  }
  canInsertInto(parentId: string | null): boolean { return !this.templateLockOf(parentId); }
  /** Khối nằm trong vùng "chỉ sửa nội dung": sửa chữ được, không đổi cấu trúc / kiểu dáng. */
  isContentOnly(id: string): boolean { return this.templateLockOf(this.parentOf(id) ?? null) === "contentOnly" || this.locate(id)?.block.attrs.templateLock === "contentOnly"; }

  // -------------------------------------------------------------------------
  // Tài liệu lồng nhau
  // -------------------------------------------------------------------------
  /** Thêm / thay tài liệu (vd ứng dụng vừa tải xong header). Không ghi lịch sử. */
  putDoc(doc: Partial<DocRecord> & { id: string; kind: string }) {
    const prev = this.state.docs[doc.id];
    const blocks = doc.blocks ? fixTree(doc.blocks) : prev?.blocks ?? [];
    const rec: DocRecord = {
      id: doc.id, kind: doc.kind, ref: doc.ref ?? prev?.ref, title: doc.title ?? prev?.title,
      blocks, saved: doc.blocks ? blocks : prev?.saved ?? blocks,
      status: doc.status ?? "ready", error: doc.error, mode: doc.mode ?? prev?.mode ?? "default",
    };
    this.set({ docs: { ...this.state.docs, [doc.id]: rec }, revision: this.state.revision + 1 });
  }
  setDocMode(docId: string, mode: EditingMode) {
    const d = this.state.docs[docId];
    if (d && d.mode !== mode) this.set({ docs: { ...this.state.docs, [docId]: { ...d, mode } } });
  }
  /** Đánh dấu đã lưu (sau khi ứng dụng lưu xong). `blocks` = bản đã gửi đi — sửa tiếp trong lúc lưu vẫn tính là chưa lưu. */
  markSaved(docId: string, blocks?: BNode[]) {
    const d = this.state.docs[docId];
    if (d) this.set({ docs: { ...this.state.docs, [docId]: { ...d, saved: blocks ?? d.blocks } } });
  }

  enterFocus(docId: string) {
    if (!this.state.docs[docId] || this.activeDocId === docId) return;
    this.set({ focus: [...this.state.focus, docId], selection: emptySel, caret: null });
  }
  exitFocus() {
    if (this.state.focus.length) this.set({ focus: this.state.focus.slice(0, -1), selection: emptySel, caret: null });
  }

  // -------------------------------------------------------------------------
  // Ghi thay đổi + lịch sử
  // -------------------------------------------------------------------------
  /** Gom nhiều thao tác thành một lần hoàn tác. */
  batch<T>(fn: () => T): T {
    this.batchDepth++;
    try { return fn(); } finally {
      if (--this.batchDepth === 0 && this.pending) { this.pushHistory(this.pending); this.pending = null; }
    }
  }

  /** Thay toàn bộ khối của một tài liệu. */
  commit(docId: string, blocks: BNode[], opts: CommitOptions = {}) {
    const d = this.state.docs[docId];
    if (!d || d.mode === "disabled") return;
    const fixed = opts.structural === false ? blocks : fixTree(blocks);
    const selection = opts.select ? { ...this.state.selection, ...opts.select } : this.state.selection;
    const caret = opts.caret !== undefined ? opts.caret : this.state.caret;
    if (fixed === d.blocks) {
      if (selection !== this.state.selection || caret !== this.state.caret) this.set({ selection, caret });
      return;
    }
    if (opts.history !== false) {
      const entry: HistoryEntry = {
        changes: [{ docId, before: d.blocks, after: fixed }], selBefore: this.state.selection, selAfter: selection,
        caretBefore: this.caretFor(this.state.selection), caretAfter: caret, key: opts.merge, time: Date.now(), keptRange: this.keeping > 0 || undefined,
      };
      if (this.batchDepth) {
        if (!this.pending) this.pending = entry;
        else this.mergeInto(this.pending, entry);
      } else this.pushHistory(entry);
    }
    const docs = { ...this.state.docs, [docId]: { ...d, blocks: fixed } };
    this.set({ docs, selection: pruneSelection(docs, selection), caret, revision: this.state.revision + 1 });
  }

  private caretFor(sel: Selection): Caret | null {
    return sel.editing ? (this.lastCaret?.id === sel.editing ? this.lastCaret : { id: sel.editing, offset: -1 }) : null;
  }
  /** Vị trí con trỏ gần nhất do khối chữ báo lên (để hoàn tác trả con trỏ về đúng chỗ). */
  private lastCaret: Caret | null = null;
  reportCaret(c: Caret | null) {
    const before = this.lastCaret;
    this.lastCaret = c;
    if (c && this.state.caret?.id === c.id) this.set({ caret: null, range: this.state.range });
    else if (before?.id !== c?.id || before?.offset !== c?.offset || before?.to !== c?.to) this.set({});
  }

  /** UTF-16 positions, including one position for each inline image or line break. */
  selectedText(): Array<{ id: string; from: number; to: number; text: string }> {
    const info = this.rangeInfo();
    const caret = this.state.caret ?? this.lastCaret;
    const active = caret && caret.id === this.state.selection.editing ? this.block(caret.id) : null;
    const blocks = info?.texts ?? (active ? [active] : []);
    return blocks.flatMap((block) => {
      const length = inlineLength(block.inline);
      const ends = info ? null : [caret!.offset, caret!.to ?? caret!.offset];
      const from = Math.max(0, info ? block.id === info.from.id ? info.from.offset : 0 : Math.min(...ends!));
      const to = Math.min(length, info ? block.id === info.to.id ? info.to.offset : length : Math.max(...ends!));
      if (to <= from) return [];
      const text = (block.inline ?? []).map(node => node.type === "text" ? node.text ?? ""
        : node.type === "hardBreak" ? "\n" : "\ufffc").join("").slice(from, to);
      return [{ id: block.id, from, to, text }];
    });
  }

  private mergeInto(into: HistoryEntry, e: HistoryEntry) {
    for (const c of e.changes) {
      const same = into.changes.find((x) => x.docId === c.docId);
      if (same) same.after = c.after;
      else into.changes.push(c);
    }
    into.selAfter = e.selAfter;
    into.caretAfter = e.caretAfter;
    into.time = e.time;
  }

  private pushHistory(e: HistoryEntry) {
    const last = this.undoStack[this.undoStack.length - 1];
    if (e.key && last && last.key === e.key && e.time - last.time < MERGE_MS) this.mergeInto(last, e);
    else {
      this.undoStack.push(e);
      if (this.undoStack.length > HISTORY_LIMIT) this.undoStack.shift();
    }
    this.redoStack = [];
  }

  /** Đánh dấu điểm trong lịch sử, rồi gộp mọi bước từ đó thành một (cả đợt AI = một lần hoàn tác). */
  historyMark() { return this.undoStack.length; }
  collapseHistory(mark: number) {
    const m = Math.min(mark, this.undoStack.length);
    if (this.undoStack.length - m < 2) { const only = this.undoStack[m]; if (only) only.key = undefined; return; }
    const group = this.undoStack.splice(m);
    const first = group[0];
    for (const e of group.slice(1)) this.mergeInto(first, e);
    first.key = undefined;
    this.undoStack.push(first);
  }

  /** Ngắt gộp: lần sửa sau thành một bước hoàn tác mới (vd sau khi di chuyển con trỏ). */
  breakMerge() { const last = this.undoStack[this.undoStack.length - 1]; if (last) last.key = undefined; }

  undo() { this.travel(this.undoStack, this.redoStack, "before"); }
  redo() { this.travel(this.redoStack, this.undoStack, "after"); }
  private travel(from: HistoryEntry[], to: HistoryEntry[], side: "before" | "after") {
    const e = from.pop();
    if (!e) return;
    to.push(e);
    if (e.keptRange && this.state.range) return this.keepRange(() => this.apply(e, side));
    this.apply(e, side);
  }
  private apply(e: HistoryEntry, side: "before" | "after") {
    const docs = { ...this.state.docs };
    for (const c of e.changes) if (docs[c.docId]) docs[c.docId] = { ...docs[c.docId], blocks: side === "before" ? c.before : c.after };
    this.state = {
      ...this.state, docs, range: null,
      selection: pruneSelection(docs, side === "before" ? e.selBefore : e.selAfter),
      caret: side === "before" ? e.caretBefore : e.caretAfter,
      revision: this.state.revision + 1,
    };
    this.emit();
  }

  // -------------------------------------------------------------------------
  // Vùng chọn + con trỏ
  // -------------------------------------------------------------------------
  select(ids: string[], opts: { editing?: string | null } = {}) {
    const selection: Selection = { ids, editing: opts.editing !== undefined ? opts.editing : ids.length ? null : this.state.selection.editing };
    if (sameSel(selection, this.state.selection)) return;
    this.lastCaret = null;
    this.set({ selection, caret: null });
  }
  /** Khối chữ báo đang được gõ (focus). */
  setEditing(id: string | null) {
    const s = this.state.selection;
    if (s.editing === id && !s.ids.length) return;
    this.lastCaret = null;
    this.set({ selection: { ids: [], editing: id }, caret: null });
  }
  clearSelection() { if (this.state.selection.ids.length || this.state.selection.editing || this.state.range) this.set({ selection: emptySel, caret: null }); }
  /** Shift+bấm: chọn dải khối cùng cha từ khối đang chọn tới `id`. */
  selectRange(id: string) {
    const anchor = this.currentIds[0];
    if (!anchor) return this.select([id]);
    const a = this.locate(anchor), b = this.locate(id);
    if (!a || !b || a.docId !== b.docId) return this.select([id]);
    // Đưa về cùng cấp: leo lên tổ tiên chung
    const pa = [...a.ancestors, a.block.id], pb = [...b.ancestors, b.block.id];
    let i = 0;
    while (i < pa.length && i < pb.length && pa[i] === pb[i]) i++;
    if (i >= pa.length || i >= pb.length) return this.select([pa[Math.min(i, pa.length) - 1] ?? id]);
    const ia = this.locate(pa[i])!, ib = this.locate(pb[i])!;
    const list = ia.parent ? ia.parent.content! : this.state.docs[a.docId].blocks;
    const [lo, hi] = ia.index <= ib.index ? [ia.index, ib.index] : [ib.index, ia.index];
    this.select(list.slice(lo, hi + 1).map((x) => x.id));
  }
  // -------------------------------------------------------------------------
  // Chọn chữ qua nhiều khối
  // -------------------------------------------------------------------------
  /** Chọn chữ từ `anchor` tới `head` (khối chữ cùng tài liệu). Cùng một khối → chọn chữ trong khối đó. */
  selectText(anchor: TextPoint, head: TextPoint) {
    const a = this.locate(anchor.id), h = this.locate(head.id);
    if (!a || !h || a.docId !== h.docId || !a.block.inline || !h.block.inline) return;
    // Giữ chiều chọn (offset = điểm neo, to = đầu đang kéo) để Shift+mũi tên tiếp tục đúng phía
    if (anchor.id === head.id) {
      const caret = { id: anchor.id, offset: Math.min(anchor.offset, head.offset), to: Math.max(anchor.offset, head.offset) };
      if (head.offset < anchor.offset) this.reversed.add(caret);
      return this.set({ caret, selection: { ids: [], editing: anchor.id } });
    }
    const r = this.state.range;
    if (r && r.anchor.id === anchor.id && r.anchor.offset === anchor.offset && r.head.id === head.id && r.head.offset === head.offset) return;
    this.set({ range: { anchor, head }, selection: emptySel, caret: null });
  }
  /** Dải chữ theo thứ tự tài liệu: điểm đầu / cuối, khối chữ nằm trong, khối bị bỏ trọn (giữa hai đầu). */
  rangeInfo() {
    const r = this.state.range;
    if (!r) return null;
    const loc = this.locate(r.anchor.id);
    if (!loc) return null;
    const blocks = this.state.docs[loc.docId].blocks;
    const all = flatten(blocks);
    const ia = all.findIndex((b) => b.id === r.anchor.id), ih = all.findIndex((b) => b.id === r.head.id);
    if (ia < 0 || ih < 0) return null;
    const [from, to] = ia <= ih ? [r.anchor, r.head] : [r.head, r.anchor];
    const fi = Math.min(ia, ih), li = Math.max(ia, ih);
    const first = all[fi], last = all[li];
    const lastLoc = this.locate(last.id)!;
    const between = all.slice(fi + 1, li).filter((b) => !lastLoc.ancestors.includes(b.id));
    const whole = topLevelOrdered(blocks, between.map((b) => b.id));
    const texts = all.slice(fi, li + 1).filter((b) => b.inline);
    return { docId: loc.docId, from, to, first, last, whole, texts };
  }
  /** Bản sao phần đã chọn (chép / cắt): đầu, khối giữa nguyên vẹn, cuối. */
  rangeContent(): BNode[] {
    const info = this.rangeInfo();
    if (!info) return [];
    const blocks = this.state.docs[info.docId].blocks;
    const head = { ...cloneBlock(info.first), inline: splitInline(info.first.inline!, info.from.offset)[1] };
    const tail = { ...cloneBlock(info.last), inline: splitInline(info.last.inline!, info.to.offset)[0] };
    return [head, ...info.whole.map((id) => cloneBlock(findBlock(blocks, id)!.block)), tail];
  }
  // -------------------------------------------------------------------------
  // Định dạng trên vùng chữ (nhiều khối) hoặc trên các khối đang chọn
  // -------------------------------------------------------------------------
  /** Chạy thao tác sửa mà vẫn giữ vùng bôi đen; khối bị thay mới (đổi loại, thành danh sách) thì vùng chuyển sang khối ở cùng thứ tự chữ. */
  keepRange<T>(fn: () => T): T {
    const range = this.state.range;
    const loc = range && this.locate(range.anchor.id);
    if (!range || !loc) return fn();
    const textIds = () => flatten(this.state.docs[loc.docId].blocks).filter((b) => b.inline).map((b) => b.id);
    const before = textIds();
    this.keeping++;
    let out: T;
    try { out = fn(); } finally { this.keeping--; }
    const after = textIds();
    const point = (p: TextPoint): TextPoint | null => {
      const id = this.locate(p.id)?.block.inline ? p.id : after.length === before.length ? after[before.indexOf(p.id)] : undefined;
      return id ? { id, offset: Math.min(p.offset, inlineLength(this.block(id)!.inline)) } : null;
    };
    const anchor = point(range.anchor), head = point(range.head);
    this.set({ range: anchor && head ? { anchor, head } : null, selection: emptySel, caret: null });
    return out;
  }

  /** Khối chữ chạm vùng bôi đen (khối chỉ chạm mép, không có ký tự nào được chọn, thì không tính). */
  rangeBlockIds(): string[] {
    const info = this.rangeInfo();
    if (!info) return [];
    return info.texts.filter((b) => !(b.id === info.last.id && info.to.offset === 0) && !(b.id === info.first.id && info.from.offset >= inlineLength(b.inline))).map((b) => b.id);
  }

  /** Đoạn chữ nhận định dạng: phần đã bôi đen; đang chọn khối thì mọi chữ trong các khối đó. Mã nguồn và tài liệu khoá bỏ qua. */
  formatTargets(): Array<{ id: string; from: number; to: number }> {
    const info = this.rangeInfo();
    const list = info
      ? info.texts.map((b) => ({ b, from: b.id === info.from.id ? info.from.offset : 0, to: b.id === info.to.id ? info.to.offset : inlineLength(b.inline) }))
      : this.state.selection.ids.flatMap((id) => { const b = this.block(id); return b ? flatten([b]) : []; }).filter((b) => b.inline).map((b) => ({ b, from: 0, to: inlineLength(b.inline) }));
    return list.filter(({ b, from, to }) => to > from && b.type !== "codeBlock" && this.modeOf(b.id) !== "disabled").map(({ b, from, to }) => ({ id: b.id, from, to }));
  }

  /** Các mẩu chữ (và nút trong dòng) nằm trong đoạn nhận định dạng. */
  private targetNodes(): RichNode[] {
    return this.formatTargets().flatMap(({ id, from, to }) => splitInline(splitInline(this.block(id)!.inline!, from)[1], to - from)[0].filter((n) => n.type !== "hardBreak"));
  }
  /** Mọi chữ đã chọn (nhận được định dạng này) đều đang có nó. */
  hasMark(name: string): boolean {
    const nodes = this.targetNodes().filter((n) => !(n.marks ?? []).some((m) => m.type !== name && EXCLUSIVE.has(m.type)));
    return nodes.length > 0 && nodes.every((n) => (n.marks ?? []).some((m) => m.type === name));
  }
  /** Thuộc tính của định dạng ở đầu vùng chọn (màu, liên kết…) — như khi chọn trong một đoạn. */
  markAttr(name: string, key: string): string | null {
    return (this.targetNodes()[0]?.marks?.find((m) => m.type === name)?.attrs?.[key] as string | undefined) ?? null;
  }

  /** Đổi định dạng của mọi chữ đã chọn trong một lần hoàn tác, vùng chọn giữ nguyên. */
  private formatText(fn: (marks: RichMark[]) => RichMark[], merge?: string) {
    const targets = this.formatTargets();
    if (!targets.length) return;
    this.keepRange(() => this.batch(() => {
      for (const { id, from, to } of targets) {
        const loc = this.locate(id)!;
        const [before, rest] = splitInline(loc.block.inline!, from);
        const [middle, after] = splitInline(rest, to - from);
        const next = middle.map((n) => {
          if (n.type === "hardBreak") return n;
          const { marks = [], ...node } = n;
          const out = fn(marks).sort((a, b) => markRank(a.type) - markRank(b.type));
          return out.length ? { ...node, marks: out } : node;
        });
        const inline = joinInline(joinInline(before, next), after);
        if (JSON.stringify(inline) === JSON.stringify(loc.block.inline)) continue;
        this.commit(loc.docId, mapBlock(this.state.docs[loc.docId].blocks, id, (b) => ({ ...b, inline })), { structural: false, merge });
      }
    }));
  }
  /** Đặt (thay) một định dạng; attrs = null → bỏ. `merge`: gộp các lần đổi liên tục (kéo ô chọn màu) thành một lần hoàn tác. */
  setMark(name: string, attrs: Record<string, unknown> | null, merge?: string) {
    this.formatText((marks) => {
      const rest = marks.filter((m) => m.type !== name);
      return attrs ? addMark(rest, clean({ type: name, attrs })) : rest;
    }, merge);
  }
  /** Chỗ có chỗ không → bật cho tất cả; đang có ở mọi chữ → tắt. */
  toggleMark(name: string) { this.setMark(name, this.hasMark(name) ? null : {}); }
  /** Sửa MỘT thuộc tính của textStyle (màu / cỡ / kiểu chữ), giữ các thuộc tính kia của từng mẩu chữ. */
  patchTextStyle(key: "color" | "size" | "transform", value: string | null, merge?: string) {
    this.formatText((marks) => {
      const current = marks.find((m) => m.type === "textStyle")?.attrs ?? {};
      const next = clean({ type: "textStyle", attrs: { ...current, [key]: value } });
      const rest = marks.filter((m) => m.type !== "textStyle");
      return next.attrs ? addMark(rest, next) : rest;
    }, merge);
  }
  /** Xoá mọi định dạng chữ; giữ liên kết. */
  clearMarks() { this.formatText((marks) => marks.filter((m) => m.type === "link" || !(m.type in MARK_ORDER))); }

  /** Xoá phần đã chọn (thay bằng `text` nếu có): nối phần còn lại của khối cuối vào khối đầu. Khối bị khoá → không làm gì. */
  deleteRange(text = ""): boolean {
    const info = this.rangeInfo();
    if (!info) return false;
    const { docId, from, to, first, last, whole } = info;
    if (![...whole, last.id].every((id) => this.canRemove(id))) return false;
    const blocks = this.state.docs[docId].blocks;
    const lastLoc = this.locate(last.id)!, firstLoc = this.locate(first.id)!;
    const keep = splitInline(first.inline!, from.offset)[0];
    const rest = splitInline(last.inline!, to.offset)[1];
    const typed: RichNode[] = text ? [{ type: "text", text }] : [];
    let next = mapBlock(blocks, first.id, (b) => ({ ...b, inline: joinInline(joinInline(keep, typed), rest) }));
    next = removeBlocks(next, [...whole, last.id]);
    // Khối chứa khối cuối (mục danh sách, trích dẫn…) trống sau khi xoá → bỏ luôn
    for (const anc of [...lastLoc.ancestors].reverse()) {
      if (firstLoc.ancestors.includes(anc)) break;
      const n = findBlock(next, anc)?.block;
      if (!n?.content || n.content.length) break;
      next = removeBlocks(next, [anc]);
    }
    const at = inlineLength(keep) + text.length;
    this.commit(docId, next, { select: { ids: [], editing: first.id }, caret: { id: first.id, offset: at } });
    return true;
  }
  /** Kéo đầu dải sang khối chữ kế (xuống: tới cuối khối, lên: tới đầu khối). `r` = vùng chọn trong một khối làm chỗ bắt đầu. */
  extendRange(dir: -1 | 1, r: { anchor: TextPoint; head: TextPoint } | null = this.state.range) {
    const loc = r && this.locate(r.head.id);
    if (!r || !loc) return;
    const order = flatten(this.state.docs[loc.docId].blocks).filter((b) => b.inline);
    const i = order.findIndex((b) => b.id === r.head.id);
    const next = order[i + dir];
    if (!next) return this.selectText(r.anchor, { id: r.head.id, offset: dir > 0 ? inlineLength(loc.block.inline) : 0 });
    this.selectText(r.anchor, { id: next.id, offset: dir > 0 ? inlineLength(next.inline) : 0 });
  }
  focusText(id: string, offset = -1, to?: number) { this.set({ caret: { id, offset, to }, selection: { ids: [], editing: id } }); }
  consumeCaret(id: string): Caret | null {
    const c = this.state.caret;
    if (!c || c.id !== id) return null;
    this.lastCaret = c;
    this.state = { ...this.state, caret: null };
    return c;
  }

  // -------------------------------------------------------------------------
  // Thao tác khối
  // -------------------------------------------------------------------------
  private edit(blockId: string, fn: (blocks: BNode[], loc: Location) => BNode[] | null, opts: CommitOptions = {}) {
    const loc = this.locate(blockId);
    if (!loc || this.state.docs[loc.docId].mode === "disabled") return false;
    const next = fn(this.state.docs[loc.docId].blocks, loc);
    if (!next) return false;
    this.commit(loc.docId, next, opts);
    return true;
  }

  setInline(id: string, inline: RichNode[], caret?: Caret, merge = true) {
    if (caret) this.lastCaret = caret;
    this.edit(id, (blocks) => mapBlock(blocks, id, (b) => ({ ...b, inline })), { merge: merge ? `text:${id}` : undefined, structural: false });
  }

  setAttrs(ids: string[], attrs: Record<string, unknown>) {
    this.batch(() => { for (const id of ids) this.edit(id, (blocks) => setAttrs(blocks, id, attrs), { merge: `attrs:${id}:${Object.keys(attrs).join(",")}`, structural: false }); });
  }

  /** Đổi loại khối (đoạn ↔ tiêu đề…), giữ nội dung. */
  setType(ids: string[], type: string, attrs: Record<string, unknown> = {}) {
    ids = ids.filter((id) => !this.isContentOnly(id));
    this.batch(() => {
      for (const id of ids) this.edit(id, (blocks) => mapBlock(blocks, id, (b) => ({ ...b, type, attrs: { ...keepCommon(b.attrs), ...attrs } })));
    });
  }

  replace(id: string, nodes: BNode[], opts: CommitOptions = {}) {
    if (!this.canRemove(id)) return false;
    return this.edit(id, (blocks) => mapBlock(blocks, id, () => nodes), opts);
  }

  insert(docId: string, parentId: string | null, index: number, nodes: BNode[], opts: { select?: boolean; focus?: boolean } = {}) {
    const d = this.state.docs[docId];
    if (!d || d.mode === "disabled" || !nodes.length || !this.canInsertInto(parentId)) return;
    const first = nodes[0];
    const focusId = opts.focus !== false ? firstText(first) : null;
    this.commit(docId, insertBlocks(d.blocks, parentId, index, nodes), {
      select: focusId ? { ids: [], editing: focusId } : opts.select !== false ? { ids: nodes.map((n) => n.id), editing: null } : undefined,
      caret: focusId ? { id: focusId, offset: 0 } : null,
    });
  }

  /** Chèn sau khối `afterId` (cùng cha); khối rỗng là đoạn văn trống thì thay luôn đoạn đó. */
  insertAfter(afterId: string, nodes: BNode[], opts: { replaceEmpty?: boolean; select?: boolean; focus?: boolean } = {}) {
    const loc = this.locate(afterId);
    if (!loc) return;
    const target = loc.block;
    if (opts.replaceEmpty !== false && target.type === "paragraph" && !inlineLength(target.inline) && canContain(loc.parent?.type ?? null, nodes[0].type) && !leavesItem(loc.parent?.type, nodes[0].type) && this.canRemove(afterId)) {
      const focusId = opts.focus !== false ? firstText(nodes[0]) : null;
      this.commit(loc.docId, mapBlock(this.state.docs[loc.docId].blocks, afterId, () => nodes), {
        select: focusId ? { ids: [], editing: focusId } : { ids: nodes.map((n) => n.id), editing: null },
        caret: focusId ? { id: focusId, offset: 0 } : null,
      });
      return;
    }
    // Khối không đặt được ở cấp này (vd chèn nhóm sau một listItem): leo lên tới cấp đặt được
    let at: Location & { docId: string } = loc;
    while (at.parent && (!canContain(at.parent.type, nodes[0].type) || leavesItem(at.parent.type, nodes[0].type))) {
      const up = this.locate(at.parent.id);
      if (!up) break;
      at = up;
    }
    this.insert(loc.docId, at.parent?.id ?? null, at.index + 1, nodes, opts);
  }

  remove(ids: string[], opts: { focusNeighbor?: boolean } = {}) {
    ids = ids.filter((id) => this.canRemove(id));
    if (!ids.length) return;
    const loc = this.locate(ids[0]);
    if (!loc) return;
    const doc = this.state.docs[loc.docId];
    if (doc.mode === "disabled") return;
    const ordered = topLevelOrdered(doc.blocks, ids);
    // Sau khi xoá: con trỏ về cuối khối chữ ngay trước (hoặc đầu khối sau)
    const order = flatten(doc.blocks).filter((b) => b.inline && !ordered.some((id) => id === b.id || this.locate(b.id)?.ancestors.includes(id)));
    const firstIdx = flatten(doc.blocks).findIndex((b) => b.id === ordered[0]);
    const all = flatten(doc.blocks);
    const before = order.filter((b) => all.indexOf(b) < firstIdx).pop();
    const after = order.find((b) => all.indexOf(b) > firstIdx);
    const target = before ?? after;
    const next = removeBlocks(doc.blocks, ordered);
    this.commit(loc.docId, next, opts.focusNeighbor !== false && target
      ? { select: { ids: [], editing: target.id }, caret: { id: target.id, offset: before ? -1 : 0 } }
      : { select: emptySel, caret: null });
  }

  duplicate(ids: string[]) {
    const loc = this.locate(ids[0]);
    if (!loc) return;
    const doc = this.state.docs[loc.docId];
    const ordered = topLevelOrdered(doc.blocks, ids);
    const last = this.locate(ordered[ordered.length - 1])!;
    if (!this.canInsertInto(last.parent?.id ?? null)) return;
    const copies = ordered.map((id) => cloneBlock(this.locate(id)!.block));
    this.commit(loc.docId, insertBlocks(doc.blocks, last.parent?.id ?? null, last.index + 1, copies), { select: { ids: copies.map((c) => c.id), editing: null }, caret: null });
  }

  /** Lên / xuống một bậc trong cùng cha. */
  moveBy(ids: string[], dir: -1 | 1) {
    const loc = this.locate(ids[0]);
    if (!loc) return false;
    const doc = this.state.docs[loc.docId];
    const ordered = topLevelOrdered(doc.blocks, ids);
    if (!ordered.every((id) => this.canMove(id))) return false;
    const locs = ordered.map((id) => this.locate(id)!);
    const parentId = locs[0].parent?.id ?? null;
    if (locs.some((l) => (l.parent?.id ?? null) !== parentId)) return false;
    const list = locs[0].parent ? locs[0].parent.content! : doc.blocks;
    const lo = Math.min(...locs.map((l) => l.index)), hi = Math.max(...locs.map((l) => l.index));
    if ((dir < 0 && lo === 0) || (dir > 0 && hi === list.length - 1)) return false;
    const next = moveBlocks(doc.blocks, ordered, parentId, dir < 0 ? lo - 1 : hi + 2);
    this.commit(loc.docId, next, { caret: this.state.selection.editing ? this.lastCaret : null });
    return true;
  }

  /** Kéo thả: di chuyển tới (parentId, index) — có thể sang tài liệu khác. */
  moveTo(ids: string[], docId: string, parentId: string | null, index: number) {
    const src = this.locate(ids[0]);
    if (!src) return;
    const target = this.state.docs[docId];
    if (!target || target.mode === "disabled") return;
    if (!ids.every((id) => this.canMove(id))) return;
    // Sang khối cha khác = bỏ khỏi cha cũ + thêm vào cha mới: cần cả hai bên cho phép
    const leaving = ids.some((id) => (this.locate(id)?.parent?.id ?? null) !== parentId || this.locate(id)?.docId !== docId);
    if (leaving && (!this.canInsertInto(parentId) || !ids.every((id) => this.canRemove(id)))) return;
    if (src.docId === docId) {
      this.commit(docId, moveBlocks(target.blocks, ids, parentId, index), { select: { ids: topLevelOrdered(target.blocks, ids), editing: null }, caret: null });
      return;
    }
    const srcDoc = this.state.docs[src.docId];
    const ordered = topLevelOrdered(srcDoc.blocks, ids);
    const nodes = ordered.map((id) => this.locate(id)!.block);
    this.batch(() => {
      this.commit(src.docId, removeBlocks(srcDoc.blocks, ordered));
      this.commit(docId, insertBlocks(this.state.docs[docId].blocks, parentId, index, nodes), { select: { ids: ordered, editing: null }, caret: null });
    });
  }

  /** Kéo thả giữ Alt: đặt bản sao tại (parentId, index), khối gốc giữ nguyên. */
  copyTo(ids: string[], docId: string, parentId: string | null, index: number) {
    const src = this.locate(ids[0]);
    if (!src) return;
    const copies = topLevelOrdered(this.state.docs[src.docId].blocks, ids).map((id) => cloneBlock(this.locate(id)!.block));
    this.insert(docId, parentId, index, copies, { focus: false });
  }

  /** Bọc các khối vào một khối chứa (nhóm, cột…). */
  wrap(ids: string[], type: string, attrs: Record<string, unknown> = {}) {
    const loc = this.locate(ids[0]);
    if (!loc) return;
    const doc = this.state.docs[loc.docId];
    const ordered = topLevelOrdered(doc.blocks, ids);
    const first = this.locate(ordered[0])!;
    if (!ordered.every((id) => this.canRemove(id) && this.canMove(id)) || !this.canInsertInto(first.parent?.id ?? null)) return;
    const nodes = ordered.map((id) => this.locate(id)!.block);
    const wrapper = makeBlock(type, attrs, nodes);
    const next = insertBlocks(removeBlocks(doc.blocks, ordered), first.parent?.id ?? null, first.index, [wrapper]);
    this.commit(loc.docId, next, { select: { ids: [wrapper.id], editing: null }, caret: null });
  }

  /** Bỏ vỏ: đưa con ra thay chỗ khối chứa. */
  unwrap(id: string) {
    if (!this.canRemove(id)) return;
    this.edit(id, (blocks, loc) => (loc.block.content ? mapBlock(blocks, id, (b) => b.content ?? []) : null), {
      select: { ids: this.block(id)?.content?.map((c) => c.id) ?? [], editing: null }, caret: null,
    });
  }

  // -------------------------------------------------------------------------
  // Gõ chữ: Enter, Backspace, Delete
  // -------------------------------------------------------------------------
  /** Enter trong khối chữ tại vị trí `offset`. */
  splitText(id: string, offset: number, selectionEnd = offset) {
    const loc = this.locate(id);
    if (!loc || !loc.block.inline) return;
    const b = loc.block;
    const docId = loc.docId;
    // Khối chứa bị khoá thêm khối: Enter không tạo khối mới
    const newParent = loc.parent && (loc.parent.type === "listItem") && loc.index === 0 ? this.locate(loc.parent.id)?.parent?.id ?? null : loc.parent?.id ?? null;
    if (!this.canInsertInto(newParent)) return;
    let inline = b.inline!;
    if (selectionEnd > offset) inline = joinInline(splitInline(inline, offset)[0], splitInline(inline, selectionEnd)[1]);
    const len = inlineLength(inline);
    const item = loc.parent && (loc.parent.type === "listItem") && loc.index === 0 ? this.locate(loc.parent.id) : null;

    if (item) {
      // Mục danh sách trống: thụt ra (lồng) hoặc thoát khỏi danh sách
      if (!len && item.block.content!.length === 1) return this.outdentItem(item.block.id, true);
      const [before, after] = splitInline(inline, offset);
      const para = makeBlock("paragraph", {}, after);
      const newItem = makeBlock(item.block.type, {}, [para]);
      const blocks = this.state.docs[docId].blocks;
      let next = mapBlock(blocks, id, (x) => ({ ...x, inline: before }));
      next = insertBlocks(next, item.parent!.id, item.index + 1, [newItem]);
      this.commit(docId, next, { select: { ids: [], editing: para.id }, caret: { id: para.id, offset: 0 } });
      return;
    }

    // Đoạn trống trong khối chứa (trích dẫn, nhóm) ở cuối: Enter lần nữa thì thoát ra ngoài khối chứa
    if (!len && loc.parent && ESCAPE_CONTAINERS.has(loc.parent.type) && loc.index === loc.parent.content!.length - 1 && loc.index > 0) {
      const parent = this.locate(loc.parent.id)!;
      const blocks = removeBlocks(this.state.docs[docId].blocks, [id]);
      const p = makeBlock("paragraph");
      this.commit(docId, insertBlocks(blocks, parent.parent?.id ?? null, parent.index + 1, [p]), { select: { ids: [], editing: p.id }, caret: { id: p.id, offset: 0 } });
      return;
    }

    const [before, after] = splitInline(inline, offset);
    const atEnd = !inlineLength(after);
    const nextType = atEnd ? SPLIT_AS[b.type] ?? "paragraph" : b.type;
    const nextAttrs = nextType === b.type ? keepOnSplit(b.attrs) : {};
    const created = makeBlock(nextType, nextAttrs, after);
    let blocks = mapBlock(this.state.docs[docId].blocks, id, (x) => ({ ...x, inline: before }));
    blocks = insertBlocks(blocks, loc.parent?.id ?? null, loc.index + 1, [created]);
    this.commit(docId, blocks, { select: { ids: [], editing: created.id }, caret: { id: created.id, offset: 0 } });
  }

  /** Backspace ở đầu khối chữ. */
  mergeBackward(id: string) {
    const loc = this.locate(id);
    if (!loc || !loc.block.inline) return;
    const docId = loc.docId;
    const blocks = this.state.docs[docId].blocks;
    const b = loc.block;
    // Khối không xoá được (khoá): Backspace ở đầu chỉ đưa con trỏ về khối chữ trước
    if (!this.canRemove(id) || (loc.parent && (loc.parent.type === "listItem") && loc.index === 0 && !this.canRemove(loc.parent.id))) {
      const order = flatten(blocks).filter((x) => x.inline);
      const prev = order[order.findIndex((x) => x.id === id) - 1];
      if (prev) this.focusText(prev.id, -1);
      return;
    }

    // Đầu mục danh sách: nối vào mục trước, hoặc (mục đầu) thụt ra
    if (loc.parent && (loc.parent.type === "listItem") && loc.index === 0) {
      const item = this.locate(loc.parent.id)!;
      const prevItem = item.index > 0 ? item.parent!.content![item.index - 1] : null;
      if (!prevItem) return this.outdentItem(item.block.id, true);
      const target = lastText(prevItem);
      if (!target) return;
      const at = inlineLength(target.inline);
      let next = mapBlock(blocks, target.id, (t) => ({ ...t, inline: joinInline(t.inline ?? [], b.inline!) }));
      const rest = item.block.content!.slice(1);
      next = removeBlocks(next, [item.block.id]);
      if (rest.length) next = mapBlock(next, prevItem.id, (pi) => ({ ...pi, content: [...pi.content!, ...rest] }));
      this.commit(docId, next, { select: { ids: [], editing: target.id }, caret: { id: target.id, offset: at } });
      return;
    }

    // Khối chữ khác đoạn văn, trống → đổi thành đoạn văn trước (tiêu đề trống + Backspace = đoạn văn)
    if (b.type !== "paragraph" && !inlineLength(b.inline)) {
      this.commit(docId, mapBlock(blocks, id, (x) => ({ ...x, type: "paragraph", attrs: keepCommon(x.attrs) })), { caret: { id, offset: 0 } });
      return;
    }

    const prev = sibling(blocks, id, -1);
    if (!prev) {
      // Đầu khối chứa: trống và khối chứa còn khối khác → xoá; không thì đưa ra khỏi trích dẫn
      if (loc.parent && !inlineLength(b.inline) && loc.parent.content!.length > 1) return this.remove([id]);
      if (loc.parent && ESCAPE_CONTAINERS.has(loc.parent.type)) {
        const parent = this.locate(loc.parent.id)!;
        let next = removeBlocks(blocks, [id]);
        next = insertBlocks(next, parent.parent?.id ?? null, parent.index, [b]);
        this.commit(docId, next, { caret: { id, offset: 0 } });
      }
      return;
    }
    const target = kindOf(prev.type) === "text" ? prev : prev.content ? lastText(prev) : null;
    if (target && target.inline) {
      const at = inlineLength(target.inline);
      let next = mapBlock(blocks, target.id, (t) => ({ ...t, inline: joinInline(t.inline!, b.inline!) }));
      next = removeBlocks(next, [id]);
      this.commit(docId, next, { select: { ids: [], editing: target.id }, caret: { id: target.id, offset: at } });
      return;
    }
    // Trước là khối nguyên (ảnh…): khối hiện tại trống → xoá; rồi chọn khối nguyên đó
    if (!inlineLength(b.inline)) this.commit(docId, removeBlocks(blocks, [id]), { select: { ids: [prev.id], editing: null }, caret: null });
    else this.select([prev.id], { editing: null });
  }

  /** Delete ở cuối khối chữ. */
  mergeForward(id: string) {
    const loc = this.locate(id);
    if (!loc || !loc.block.inline) return;
    const docId = loc.docId;
    const blocks = this.state.docs[docId].blocks;
    const b = loc.block;
    const order = flatten(blocks);
    const i = order.findIndex((x) => x.id === id);
    // Khối kế tiếp theo thứ tự tài liệu không nằm trong khối hiện tại
    const next = order.slice(i + 1).find((x) => !this.locate(x.id)?.ancestors.includes(id));
    if (!next) return;
    const target = next.inline ? next : firstTextDeep(next);
    if (target && !this.canRemove(target.id)) { this.focusText(target.id, 0); return; }
    if (target) {
      const at = inlineLength(b.inline);
      let res = mapBlock(blocks, id, (x) => ({ ...x, inline: joinInline(x.inline!, target.inline!) }));
      res = removeBlocks(res, [target.id]);
      this.commit(docId, res, { caret: { id, offset: at } });
      return;
    }
    if (!inlineLength(b.inline)) this.remove([id], { focusNeighbor: false });
    this.select([next.id], { editing: null });
  }

  /** Tab trong danh sách: lồng mục vào mục trước. */
  indentItem(itemId: string) {
    const loc = this.locate(itemId);
    if (!loc || !loc.parent || loc.index === 0 || !this.canMove(itemId) || !this.canRemove(itemId)) return false;
    const prev = loc.parent.content![loc.index - 1];
    const listType = loc.parent.type;
    const caret = this.lastCaret;
    let blocks = removeBlocks(this.state.docs[loc.docId].blocks, [itemId]);
    blocks = mapBlock(blocks, prev.id, (pi) => {
      const kids = pi.content ?? [];
      const last = kids[kids.length - 1];
      if (last && (last.type === "bulletList" || last.type === "orderedList")) {
        return { ...pi, content: [...kids.slice(0, -1), { ...last, content: [...last.content!, loc.block] }] };
      }
      return { ...pi, content: [...kids, makeBlock(listType, {}, [loc.block])] };
    });
    this.commit(loc.docId, blocks, { caret });
    return true;
  }

  /** Shift+Tab (hoặc Enter ở mục trống): đưa mục ra một cấp; ở cấp ngoài cùng thì thành đoạn văn. */
  outdentItem(itemId: string, toParagraph = false) {
    const loc = this.locate(itemId);
    if (!loc || !loc.parent || !this.canMove(itemId) || !this.canRemove(itemId)) return false;
    const list = this.locate(loc.parent.id)!;
    const outerItem = list.parent && (list.parent.type === "listItem") ? this.locate(list.parent.id) : null;
    const docId = loc.docId;
    const firstId = loc.block.content![0].id;
    const caret: Caret = this.lastCaret && this.lastCaret.id === firstId ? this.lastCaret : { id: firstId, offset: 0 };
    let blocks = this.state.docs[docId].blocks;
    // Các mục sau mục này trong cùng danh sách đi theo (thành danh sách con của nó / danh sách mới)
    const siblingsAfter = list.block.content!.slice(loc.index + 1);
    blocks = mapBlock(blocks, list.block.id, (l) => ({ ...l, content: l.content!.slice(0, loc.index) }));
    if (outerItem) {
      const moved: BNode = siblingsAfter.length ? { ...loc.block, content: [...loc.block.content!, { ...makeBlock(list.block.type, list.block.attrs, siblingsAfter) }] } : loc.block;
      blocks = insertBlocks(blocks, outerItem.parent!.id, outerItem.index + 1, [moved]);
    } else if (toParagraph) {
      const tail = siblingsAfter.length ? [makeBlock(list.block.type, list.block.attrs, siblingsAfter)] : [];
      blocks = insertBlocks(blocks, list.parent?.id ?? null, list.index + 1, [...loc.block.content!, ...tail]);
    } else return false;
    this.commit(docId, blocks, { select: { ids: [], editing: caret.id }, caret });
    return true;
  }
}

/** Khối chứa thoát ra được bằng Enter ở đoạn trống cuối / Backspace ở đầu. */
const ESCAPE_CONTAINERS = new Set(["blockquote", "details"]);
/** Enter ở cuối khối này tạo khối gì. */
const SPLIT_AS: Record<string, string> = { heading: "paragraph", codeBlock: "paragraph" };

const firstText = (b: BNode): string | null => (b.inline ? b.id : b.content ? (b.content.map(firstText).find(Boolean) ?? null) : null);
const firstTextDeep = (b: BNode): BNode | null => {
  if (b.inline) return b;
  for (const c of b.content ?? []) { const t = firstTextDeep(c); if (t) return t; }
  return null;
};
function lastText(b: BNode): BNode | null {
  if (b.inline) return b;
  for (let i = (b.content?.length ?? 0) - 1; i >= 0; i--) { const t = lastText(b.content![i]); if (t) return t; }
  return null;
}

/** Thuộc tính chung giữ lại khi đổi loại khối. */
/** Thứ tự và luật loại trừ định dạng — khớp schema ProseMirror của ô gõ (rich-schema), để dữ liệu ghi ra giống hệt khi sửa trong một đoạn. */
const MARK_ORDER = Object.fromEntries(["link", "bold", "italic", "underline", "strike", "code", "footnote", "kbd", "subscript", "superscript", "highlight", "textStyle"].map((n, i) => [n, i]));
const markRank = (name: string) => MARK_ORDER[name] ?? 99;
const EXCLUSIVE = new Set(["code", "kbd"]);
const OPPOSITE: Record<string, string> = { subscript: "superscript", superscript: "subscript" };
function addMark(marks: RichMark[], mark: RichMark): RichMark[] {
  if (EXCLUSIVE.has(mark.type)) return [mark];
  if (marks.some((m) => EXCLUSIVE.has(m.type))) return marks;
  return [...marks.filter((m) => m.type !== OPPOSITE[mark.type]), mark];
}
/** Bỏ thuộc tính rỗng (như khi ghi từ ProseMirror). */
function clean(mark: RichMark): RichMark {
  const attrs = Object.fromEntries(Object.entries(mark.attrs ?? {}).filter(([, v]) => v !== null && v !== undefined && v !== ""));
  return Object.keys(attrs).length ? { type: mark.type, attrs } : { type: mark.type };
}

function keepCommon(attrs: Record<string, unknown>) {
  const out: Record<string, unknown> = {};
  // Khoá, gắn dữ liệu đi theo khối khi đổi loại (đổi đoạn → tiêu đề không được làm mất khoá)
  for (const k of ["textAlign", "style", "className", "anchor", "lock", "templateLock", "bindings", "blockStyle"]) if (attrs[k] !== undefined) out[k] = attrs[k];
  return out;
}
/** Tách khối: khối mới giữ kiểu dáng, không giữ neo (id phải duy nhất). */
function keepOnSplit(attrs: Record<string, unknown>) {
  const { id: _id, anchor: _a, ...rest } = attrs;
  return rest;
}
/** Bỏ khỏi vùng chọn những khối không còn (vừa bị xoá / gộp) — thanh công cụ, bảng cài đặt không trỏ vào khối ma. */
function pruneSelection(docs: Record<string, DocRecord>, sel: Selection): Selection {
  if (!sel.ids.length && !sel.editing) return sel;
  const exists = (id: string) => Object.values(docs).some((d) => findBlock(d.blocks, id));
  const ids = sel.ids.filter(exists);
  const editing = sel.editing && exists(sel.editing) ? sel.editing : null;
  return ids.length === sel.ids.length && editing === sel.editing ? sel : { ids, editing };
}
const sameSel = (a: Selection, b: Selection) => a.editing === b.editing && a.ids.length === b.ids.length && a.ids.every((x, i) => x === b.ids[i]);

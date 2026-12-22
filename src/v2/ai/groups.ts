import type { RichNode } from "@ecomcx/ecomweb-content";
import { findBlock, mapBlock } from "../core/ops";
import type { BNode } from "../core/model";
import type { BlockTypeRegistry } from "../core/registry";
import type { EditorStore } from "../core/store";
import { diffWords } from "../text/ai-diff";
import { changeRows, readable, type ChangeRow } from "./describe";
import type { AiChange, AiSession } from "./run-ops";

/**
 * Gom thay đổi của AI theo cách người dùng nghĩ: một dòng mỗi khối ngoài cùng (bảng, đoạn, nút…), khối giống nhau đổi giống nhau gộp một dòng,
 * trong bảng gọi đúng "Cột Giá" / "Hàng tiêu đề" thay vì từng ô. Luôn so trước khi AI sửa với bây giờ, không cộng dồn các lần chat.
 */
export interface ReviewItem {
  id: string;
  /** Ô thiết lập tương ứng; rỗng = không có ô (chữ, định dạng cụm chữ, thêm / xoá hàng). */
  key: string;
  tab: ChangeRow["tab"];
  label: string;
  /** "Cột Giá", "Hàng tiêu đề", "Cả bảng"…; rỗng = cả khối. */
  place: string;
  before: string;
  after: string;
  colors?: ChangeRow["colors"];
  text?: ChangeRow["text"];
  /** Khối mang giá trị (chọn khối đầu để mở ô thiết lập). */
  blockIds: string[];
  /** Phần tử cần sáng trên bài: ô bảng hoặc chính khối. */
  spots: string[];
  /** Các ô liền nhau thành một vùng (cả cột / hàng / bảng) → một khung bao. */
  whole: boolean;
  /** Đoạn chữ đổi trong khối: [từ, đến). */
  ranges?: Record<string, Array<[number, number]>>;
  changes: AiChange[];
  /** Hàng / cột / chữ trong bảng: cách trả lại riêng chỗ đó. */
  undo?: Undo[];
}
type Undo = (table: BNode) => BNode;
export interface ReviewGroup { id: string; kind: AiChange["kind"]; name: string; blockIds: string[]; latest: boolean; items: ReviewItem[]; changes: AiChange[] }
interface Ctx { store: EditorStore; registry: BlockTypeRegistry; lang?: string }

/** Khối cha chứa ô / mục: thay đổi bên trong kể vào cả bảng / cả danh sách. */
const INNER_OF = new Set(["table", "tableRow", "tableCell", "tableHeader", "bulletList", "orderedList", "listItem"]);
const plain = (inline?: RichNode[]) => (inline ?? []).map((n) => (n.type === "text" ? n.text ?? "" : "\n")).join("");
const textOf = (b?: BNode | null): string => (!b ? "" : b.inline ? plain(b.inline) : typeof b.attrs?.text === "string" ? b.attrs.text : (b.content ?? []).map(textOf).filter(Boolean).join(" · "));
const cut = (s: string, n = 28) => { const t = s.replace(/\s+/g, " ").trim(); return t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t; };
const flat = (b: BNode): BNode[] => [b, ...(b.content ?? []).flatMap(flat)];

/** Khối ngoài cùng của một thay đổi. */
function outerOf(blocks: BNode[], c: AiChange, changed: Set<string>): string {
  let id = c.blockId;
  let cur = findBlock(blocks, id);
  if (!cur && c.from?.parentId) { cur = findBlock(blocks, c.from.parentId); if (!cur || !INNER_OF.has(cur.block.type)) return id; id = cur.block.id; }
  while (cur?.parent) { if (changed.has(cur.parent.id) || INNER_OF.has(cur.parent.type)) id = cur.parent.id; cur = findBlock(blocks, cur.parent.id); }
  return id;
}

// ---------------------------------------------------------------- định dạng cụm chữ
const MARKS: Record<string, [string, string]> = {
  color: ["Màu chữ", "Text colour"], highlight: ["Tô nền chữ", "Highlight"], bold: ["In đậm", "Bold"], italic: ["In nghiêng", "Italic"], underline: ["Gạch chân", "Underline"],
  strike: ["Gạch ngang", "Strikethrough"], code: ["Kiểu mã", "Code"], link: ["Liên kết", "Link"], fontSize: ["Cỡ chữ", "Font size"], fontFamily: ["Phông chữ", "Font"],
};
export function marksAt(inline?: RichNode[]): Array<Record<string, unknown>> {
  return (inline ?? []).flatMap((n) => {
    const m: Record<string, unknown> = {};
    for (const mark of n.marks ?? []) {
      if (mark.type === "textStyle") Object.assign(m, mark.attrs);
      else m[mark.type] = mark.attrs?.color ?? mark.attrs?.href ?? true;
    }
    return Array.from({ length: n.type === "text" ? (n.text ?? "").length : 1 }, () => m);
  });
}
/** Định dạng nào đổi, ở những chữ nào: một dòng mỗi loại. */
function markRows(before: BNode | undefined, now: BNode, lang: string): Array<ChangeRow & { ranges: Array<[number, number]> }> {
  const a = marksAt(before?.inline), b = marksAt(now.inline);
  const kinds = new Set([...a, ...b].flatMap((m) => Object.keys(m).filter((k) => MARKS[k])));
  return [...kinds].flatMap((kind) => {
    const ranges: Array<[number, number]> = [];
    const was = new Set<unknown>(), is = new Set<unknown>();
    b.forEach((m, i) => {
      if ((a[i]?.[kind] ?? null) === (m[kind] ?? null)) return;
      was.add(a[i]?.[kind]); is.add(m[kind]);
      const last = ranges.at(-1);
      if (last && last[1] === i) last[1] = i + 1; else ranges.push([i, i + 1]);
    });
    if (!ranges.length) return [];
    const one = (s: Set<unknown>) => (s.size === 1 ? readable([...s][0] ?? null, kind, lang) : lang.startsWith("en") ? `${s.size} values` : `${s.size} kiểu`);
    const hue = (s: Set<unknown>) => (s.size === 1 && /^#/.test(String([...s][0] ?? "")) ? String([...s][0]) : undefined);
    const colors = { before: hue(was), after: hue(is) };
    return [{ key: `marks.${kind}`, label: MARKS[kind][lang.startsWith("en") ? 1 : 0], tab: "style" as const, before: one(was), after: one(is), ranges, ...(colors.before || colors.after ? { colors } : {}) }];
  });
}

type Row = ChangeRow & { change: AiChange; block: string; spot: string; ranges?: Array<[number, number]>; undo?: Undo };

function rowsOf(ctx: Ctx, c: AiChange, blocks: BNode[]): Row[] {
  const now = findBlock(blocks, c.blockId)?.block;
  const at = { change: c, block: c.blockId, spot: c.blockId };
  if (c.kind !== "attrs" || !now) return changeRows(ctx, c).map((r) => ({ ...r, ...at }));
  const sameText = plain(c.before?.inline) === plain(now.inline);
  const rows: Row[] = changeRows(ctx, { ...c, keys: c.keys.filter((k) => k !== "marks") }).map((r) => ({ ...r, ...at,
    ...(r.key === "text" && now.inline ? { ranges: diffWords(plain(c.before?.inline), plain(now.inline)).filter((d) => d.after.to > d.after.from).map((d): [number, number] => [d.after.from, d.after.to]) } : {}) }));
  if (now.inline && sameText) rows.push(...markRows(c.before, now, ctx.lang ?? "vi").map((r) => ({ ...r, ...at })));
  return rows;
}

/** Hàng / cột AI thêm hoặc xoá trong bảng, và chữ của các ô vốn có đã đổi. */
function tableRows(own: AiChange, now: BNode, vi: boolean): Row[] {
  const was = own.before!, base = { change: own, block: now.id, key: "", tab: "settings" as const, before: "—" };
  const cells = (b: BNode) => (b.content ?? []).flatMap((r) => r.content ?? []);
  const rowIds = (b: BNode) => new Set((b.content ?? []).map((r) => r.id)), oldRows = rowIds(was), newRows = rowIds(now);
  const oldCells = new Map(cells(was).map((c) => [c.id, c])), newCells = new Set(cells(now).map((c) => c.id));
  const out: Row[] = [];
  const eachRow = (t: BNode, f: (cells: BNode[], r: number) => BNode[]) => ({ ...t, content: (t.content ?? []).map((row, r) => ({ ...row, content: f(row.content ?? [], r) })) });
  const putAt = <T,>(list: T[], at: number, x: T) => [...list.slice(0, at), x, ...list.slice(at)];
  for (const r of now.content ?? []) if (!oldRows.has(r.id)) out.push({ ...base, spot: r.id, undo: (t) => ({ ...t, content: t.content?.filter((x) => x.id !== r.id) }), label: vi ? "Thêm hàng" : "Row added", after: cut(textOf(r), 40) || "—" });
  for (const [at, r] of (was.content ?? []).entries()) if (!newRows.has(r.id)) out.push({ ...base, spot: now.id, undo: (t) => ({ ...t, content: putAt(t.content ?? [], at, r) }), label: vi ? "Xoá hàng" : "Row removed", after: cut(textOf(r), 40) || "—" });
  const kept = (now.content ?? []).find((r) => oldRows.has(r.id)), old = kept && was.content!.find((r) => r.id === kept.id);
  for (const [at, c] of (kept?.content ?? []).entries()) if (!oldCells.has(c.id)) out.push({ ...base, spot: c.id, undo: (t) => eachRow(t, (list) => list.filter((_, k) => k !== at)), label: vi ? "Thêm cột" : "Column added", after: cut(textOf(c)) || "—" });
  for (const [at, c] of (old?.content ?? []).entries()) if (!newCells.has(c.id)) out.push({ ...base, spot: now.id, undo: (t) => eachRow(t, (list, r) => { const cell = was.content?.find((x) => x.id === t.content?.[r].id)?.content?.[at]; return cell ? putAt(list, at, cell) : list; }), label: vi ? "Xoá cột" : "Column removed", after: cut(textOf(c)) || "—" });
  for (const c of cells(now)) { const b = oldCells.get(c.id); if (b && textOf(b) !== textOf(c)) out.push({ ...base, spot: c.id, key: "text", undo: (t) => eachRow(t, (list) => list.map((x) => (x.id === c.id ? { ...x, content: b.content } : x))), label: vi ? "Chữ" : "Text", before: textOf(b), after: textOf(c) }); }
  const common = (b: BNode, other: Set<string>) => (b.content ?? []).filter((r) => other.has(r.id)).map((r) => r.id).join(" ");
  if (common(was, newRows) !== common(now, oldRows)) {
    const order = new Map((was.content ?? []).map((r, i) => [r.id, i]));
    // hàng mới thêm giữ chỗ cuối; hàng cũ về đúng thứ tự trước
    out.push({ ...base, spot: now.id, label: vi ? "Đổi thứ tự hàng" : "Rows reordered", after: (now.content ?? []).map((r) => cut(textOf(r.content?.[0]), 14)).slice(1, 5).join(", "),
      undo: (t) => ({ ...t, content: [...(t.content ?? [])].sort((a, b) => (order.get(a.id) ?? 1e6) - (order.get(b.id) ?? 1e6)) }) });
  }
  return out;
}

/** Tên vùng của một tập ô trong bảng. Hàng AI vừa thêm không tính vào "cả cột". */
function tablePlace(table: BNode, cells: Set<string>, vi: boolean, oldRows?: Set<string>): { place: string; whole: boolean } {
  const rows = (table.content ?? []).filter((r) => !oldRows || oldRows.has(r.id));
  const grid = rows.map((r) => (r.content ?? []).map((c) => c.id));
  const all = grid.flat();
  if (all.every((id) => cells.has(id))) return { place: vi ? "Cả bảng" : "Whole table", whole: true };
  const head = rows[0]?.content?.some((c) => c.type === "tableHeader") ? 1 : 0;
  for (let r = 0; r < grid.length; r++) if (grid[r].length === cells.size && grid[r].every((id) => cells.has(id)))
    return { place: r < head ? (vi ? "Hàng tiêu đề" : "Header row") : `${vi ? "Hàng" : "Row"} ${cut(textOf(rows[r].content?.[0]), 20) || r + 1}`, whole: true };
  for (let c = 0; c < (grid[0]?.length ?? 0); c++) {
    const col = grid.map((r) => r[c]).filter(Boolean), body = col.slice(head);
    const name = `${vi ? "Cột" : "Column"} ${cut(textOf(rows[0].content?.[c]), 20) || c + 1}`;
    if (col.length === cells.size && col.every((id) => cells.has(id))) return { place: name, whole: true };
    if (body.length === cells.size && body.length > 1 && body.every((id) => cells.has(id))) return { place: name, whole: true };
  }
  const body = grid.slice(head).flat();
  if (body.length === cells.size && body.every((id) => cells.has(id))) return { place: vi ? "Các ô dữ liệu" : "Body cells", whole: true };
  if (cells.size === 1) { const cell = rows.flatMap((r) => r.content ?? []).find((c) => cells.has(c.id)); return { place: `${vi ? "Ô" : "Cell"} ${cut(textOf(cell), 20)}`.trim(), whole: true }; }
  return { place: vi ? `${cells.size} ô` : `${cells.size} cells`, whole: false };
}

function common(values: string[], vi: boolean): string {
  const set = [...new Set(values)];
  if (set.length === 1) return set[0];
  const px = set.map((v) => /^(-?[\d.]+)px$/.exec(v)?.[1]).filter((v) => v !== undefined).map(Number);
  if (px.length === set.length) return vi ? `${Math.min(...px)} đến ${Math.max(...px)}px` : `${Math.min(...px)} to ${Math.max(...px)}px`;
  return vi ? `${set.length} giá trị` : `${set.length} values`;
}

function merge(rows: Row[], id: string, place: string, whole: boolean, vi: boolean): ReviewItem {
  const r = rows[0], ranges = Object.fromEntries(rows.flatMap((x) => (x.ranges ? [[x.block, x.ranges]] : [])));
  const same = rows.every((x) => x.after === r.after && x.before === r.before);
  return { id, key: r.key.startsWith("marks.") || r.key === "text" || r.key === "content" || r.key === "type" ? "" : r.key, tab: r.tab, label: r.label, place,
    before: common(rows.map((x) => x.before), vi), after: common(rows.map((x) => x.after), vi),
    ...(r.colors && same ? { colors: r.colors } : {}), ...(r.text && rows.length === 1 ? { text: r.text } : {}),
    blockIds: [...new Set(rows.map((x) => x.block))], spots: [...new Set(rows.map((x) => x.spot))], whole,
    ...(Object.keys(ranges).length ? { ranges } : {}), changes: [...new Set(rows.map((x) => x.change))], ...(r.undo ? { undo: rows.flatMap((x) => x.undo ?? []) } : {}) };
}

/** Khối mới: ngoài "mới thêm" còn nói rõ AI đã đặt những thiết lập nào, ở đâu (khối giống nhau gộp một dòng). */
function styledItems(ctx: Ctx, own: AiChange, block: BNode, vi: boolean): ReviewItem[] {
  const by = new Map<string, Array<{ row: Row; name: string }>>();
  const visit = (b: BNode, parent?: BNode) => {
    if (b.attrs.style) {
      const { style: _, ...attrs } = b.attrs;
      const change: AiChange = { ...own, kind: "attrs", blockId: b.id, before: { ...b, attrs }, keys: ["style"] };
      const title = ctx.registry.get(b.type)?.title ?? b.type, at = parent?.content?.indexOf(b) ?? 0;
      const name = b === block ? "" : b.type === "column" ? `${vi ? "Cột" : "Column"} ${at + 1}` : `${title} ${cut(textOf(b), 16)}`.trim();
      for (const r of changeRows(ctx, change)) { const k = `${r.label}|${r.after}`; by.set(k, [...(by.get(k) ?? []), { row: { ...r, change, block: b.id, spot: b.id }, name }]); }
    }
    b.content?.forEach((c) => visit(c, b));
  };
  visit(block);
  return [...by].map(([k, list]) => merge(list.map((x) => x.row), `${block.id}/${k}`, list.length > 3 ? (vi ? `${list.length} khối` : `${list.length} blocks`) : list.map((x) => x.name).filter(Boolean).join(", "), true, vi));
}

export function reviewGroups(ctx: Ctx, session: AiSession | null | undefined): ReviewGroup[] {
  const pending = session?.pending ?? [];
  if (!pending.length) return [];
  const vi = !(ctx.lang ?? "vi").startsWith("en");
  const docs = ctx.store.getState().docs;
  const changed = new Set(pending.map((c) => c.blockId));
  const outers = new Map<string, AiChange[]>();
  for (const c of pending) {
    const id = outerOf(docs[c.docId]?.blocks ?? [], c, changed);
    outers.set(id, [...(outers.get(id) ?? []), c]);
  }
  const single: Array<ReviewGroup & { type: string }> = [];
  for (const [id, changes] of outers) {
    const blocks = docs[changes[0].docId]?.blocks ?? [];
    const block = findBlock(blocks, id)?.block;
    const own = changes.find((c) => c.blockId === id);
    const type = block?.type ?? own?.before?.type ?? "";
    const title = ctx.registry.get(type)?.title ?? type, shown = block ?? own?.before;
    const words = cut(textOf(shown?.type === "table" ? shown.content?.[0] : shown));
    const base = { id, type, name: words ? `${title} “${words}”` : title, blockIds: [id], latest: changes.some((c) => c.turn === session!.turn), changes };
    if (own?.kind === "remove") { single.push({ ...base, kind: own.kind, items: [] }); continue; }
    if (own?.kind === "insert") { single.push({ ...base, kind: own.kind, items: block ? styledItems(ctx, own, block, vi) : [] }); continue; }
    const fresh = new Set(changes.filter((c) => c.kind === "insert").flatMap((c) => { const b = findBlock(blocks, c.blockId)?.block; return b ? flat(b).slice(1).map((x) => x.id) : []; }));
    let rows = changes.filter((c) => !fresh.has(c.blockId)).flatMap((c) => rowsOf(ctx, c, blocks));
    const items: ReviewItem[] = [];
    if (block?.type === "table") {
      const cellOf = new Map((block.content ?? []).flatMap((r) => (r.content ?? []).flatMap((c) => flat(c).map((x) => [x.id, c.id] as const))));
      rows = rows.map((r) => ({ ...r, spot: cellOf.get(r.block) ?? r.block }));
      if (own?.kind === "attrs" && own.keys.includes("content") && own.before) {
        const said = new Set(rows.filter((r) => r.key === "text" && r.block !== id).map((r) => r.spot));
        rows = [...rows.filter((r) => r.block !== id || (r.key !== "text" && r.key !== "content")), ...tableRows(own, block, vi).filter((r) => r.key !== "text" || !said.has(r.spot))];
      }
      const oldRows = own?.before?.content ? new Set(own.before.content.map((r) => r.id)) : undefined;
      const inCell = rows.filter((r) => (cellOf.has(r.block) && r.change.kind === "attrs") || (r.block === id && r.key === "text"));
      const by = new Map<string, Row[]>();
      // Chữ: gộp mọi ô sửa chữ một dòng; kiểu: gộp ô cùng thiết lập, cùng giá trị mới
      for (const r of inCell) { const k = r.key === "text" ? "text" : `${r.key}|${r.after}`; by.set(k, [...(by.get(k) ?? []), r]); }
      for (const [k, list] of by) { const p = tablePlace(block, new Set(list.map((r) => r.spot)), vi, oldRows); items.push(merge(list, `${id}/${k}`, p.place, p.whole, vi)); }
      rows = rows.filter((r) => !inCell.includes(r));
    }
    rows.forEach((r, i) => {
      const inner = r.block !== id ? findBlock(blocks, r.block)?.block : null;
      items.push(merge([r], `${id}/${r.block}/${r.key || `${r.label}/${r.spot}` || i}`, inner ? `${ctx.registry.get(inner.type)?.title ?? ""} ${cut(textOf(inner), 20)}`.trim() : "", true, vi));
    });
    if (items.length) single.push({ ...base, kind: own?.kind ?? "attrs", items });
  }
  // Khối cùng loại đổi cùng những ô đó → một dòng "24 đoạn văn"
  const out: ReviewGroup[] = [];
  const alike = new Map<string, ReviewGroup & { type: string }>();
  for (const g of single) {
    const plainStyle = g.kind === "attrs" && g.items.every((x) => !x.place && !x.text);
    const sig = plainStyle ? `${g.type}|${g.items.map((x) => x.label).sort().join("|")}` : "";
    const hit = sig ? alike.get(sig) : undefined;
    if (!hit) { const { ...copy } = g; if (sig) alike.set(sig, copy); out.push(copy); continue; }
    hit.blockIds.push(...g.blockIds); hit.changes.push(...g.changes); hit.latest ||= g.latest;
    const title = ctx.registry.get(g.type)?.title ?? g.type;
    hit.name = `${hit.blockIds.length} ${title.toLowerCase()}`;
    hit.items = hit.items.map((x) => {
      const y = g.items.find((z) => z.label === x.label)!;
      return { ...x, colors: x.colors?.after === y.colors?.after && x.colors?.before === y.colors?.before ? x.colors : undefined,
        blockIds: [...x.blockIds, ...y.blockIds], spots: [...x.spots, ...y.spots], ranges: x.ranges || y.ranges ? { ...x.ranges, ...y.ranges } : undefined, changes: [...x.changes, ...y.changes] };
    });
  }
  // Giá trị của nhóm: tính lại một lần từ các dòng gốc
  for (const g of out) if (g.blockIds.length > 1) for (const item of g.items) {
    const parts = single.filter((s) => g.blockIds.includes(s.id)).map((s) => s.items.find((z) => z.label === item.label)!);
    item.before = common(parts.map((p) => p.before), vi); item.after = common(parts.map((p) => p.after), vi);
  }
  return out;
}

const setPath = (o: Record<string, unknown> | undefined, path: string[], value: unknown): Record<string, unknown> | undefined => {
  const [k, ...rest] = path, next = { ...o };
  const v = rest.length ? setPath(next[k] as Record<string, unknown> | undefined, rest, value) : value;
  if (v === undefined) delete next[k]; else next[k] = v;
  return Object.keys(next).length ? next : undefined;
};
const getPath = (o: unknown, path: string[]) => path.reduce<unknown>((x, k) => (x && typeof x === "object" ? (x as Record<string, unknown>)[k] : undefined), o);

/** Trả lại đúng một thiết lập ở các khối của dòng đó, giữ các thay đổi khác. null = dòng này chỉ trả được cả khối. */
export function revertItem(blocks: BNode[], item: ReviewItem): BNode[] | null {
  if (item.undo?.length) return mapBlock(blocks, item.blockIds[0], (t) => item.undo!.reduce((x, f) => f(x), t));
  if (item.changes.some((c) => c.kind !== "attrs" || !c.before)) return null;
  if (!item.key && !item.ranges) return null;
  let next = blocks;
  for (const c of item.changes) {
    const before = c.before!, parts = item.key.split(".");
    const path = item.key.startsWith("parts.") ? ["parts", parts[1], ...(["hover", "active"].includes(parts[2]) ? parts.slice(2) : ["style", ...parts.slice(2)])]
      : Object.hasOwn(before.attrs ?? {}, item.key) || Object.hasOwn(findBlock(next, c.blockId)?.block.attrs ?? {}, item.key) ? [item.key] : ["style", ...parts];
    next = mapBlock(next, c.blockId, (b) => (item.key ? { ...b, attrs: setPath(b.attrs, path, getPath(before.attrs, path)) ?? {} } : { ...b, inline: before.inline }));
  }
  return next;
}

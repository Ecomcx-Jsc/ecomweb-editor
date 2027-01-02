import { colorCss, DEVICES, deviceValue, isSafeUrl, resolveIcon, sizedImage, normalizeStyle, scopeCustomCss, TEXT_SIZES, TEXT_TRANSFORMS, withDevice, type Device, type RichNode } from "@ecomcx/ecomweb-content";
import { inlineNodeText, kindOf, makeBlock, type BNode } from "../core/model";
import { isPictureSlot } from "../../shared/patterns";
import { patternBlocks, registeredPatterns } from "../core/patterns";
import { blockActionsFor } from "../../shared/panel-store";
import { flatten, mapBlock } from "../core/ops";
import { canContain, ruleOf, PAGE_THEME_BLOCKS } from "../core/structure";
import { sampleBlock } from "./samples";
import type { EditorStore } from "../core/store";
import type { BlockTypeRegistry } from "../core/registry";
import { addColumn, addRow, canMerge, canSplit, cellAt, cellRect, cellsInRect, clearCells, deleteColumn, deleteRow, hasHeaderRow, mergeCells, mergeRange, splitCell, tableSize, toggleHeaderRow } from "../core/tables";
import { pathGet, pathSet } from "../ui/device-style";
import { aiControls, findControl, needsOptionalIcon, type AiControl } from "./controls";
import { COMPANIONS, COVERED_BY, HOMES } from "./fields";
import { DEVICE_WORDS, GRADIENT_RE, fold as foldText, iconName, isClear, isObjLike, normalizeValue, str } from "./values";
import type { Node as ProseMirrorNode } from "prosemirror-model";
import { Transform } from "prosemirror-transform";
import { docToInline, inlineSchema, inlineToDoc } from "../text/rich-schema";
import { ownCssProps } from "./effective";
import { marksAt } from "./groups";
import { columnWidth, isColorValue } from "./values";
import type { AiTreeSpec } from "./run-ops";

/**
 * Lệnh ý định cho AI: đúng những gì người dùng bấm trong trình soạn — thêm / xoá dòng, cột, ô bảng (core/tables.ts),
 * mục danh sách (store.indentItem…), khối (chèn / xoá / chuyển / nhân bản), chữ, và ô điều khiển của tab Cài đặt / Kiểu dáng / Nâng cao
 * gọi theo nhãn tiếng Việt hoặc khoá. Trình soạn dựng cấu trúc; AI chỉ nói ý. Mỗi lệnh trả kết quả thật (ok / lý do cụ thể).
 */
/** Ô chữ chính của khối không có thân chữ: tên quen thuộc trước, không có thì ô chữ thường đầu tiên khối khai (khối của plugin đặt tên tuỳ ý). */
export function mainTextKey(registry: BlockTypeRegistry, type: string): string | undefined {
  const attributes = registry.get(type)?.attributes ?? {};
  const plainText = (key: string) => { const s = attributes[key]; return !!s && (s.type ?? "string") === "string" && !s.enum && !s.pattern && (!s.control || ["text", "textarea"].includes(s.control)); };
  return ["text", "heading", "title", "label", "content", "caption", "summary"].find(plainText)
    ?? Object.keys(attributes).find((key) => plainText(key) && !/(^|_)(id|class|classname|anchor|icon|color|colour)$|(Id|Class|ClassName|Icon|Color)$/.test(key));
}
/** Các ô khối nhận, để lệnh sai được sửa đúng ngay lượt sau. */
export const attrNames = (registry: BlockTypeRegistry, type: string) =>
  Object.entries(registry.get(type)?.attributes ?? {}).filter(([, s]) => s.control !== "hidden").map(([k]) => k).slice(0, 40).join(", ") || "—";

export const AI_COMMAND_NAMES = [
  "pattern.insert", "pattern.create", "block.action", "block.insert", "block.content", "block.remove", "block.move", "block.duplicate", "block.transform", "block.set", "block.rename", "block.copy_style", "block.lock", "block.unwrap",
  "block.wrap", "block.insert_all", "change.undo", "view", "text.set", "text.replace", "text.image", "mark.apply", "table.mark", "doc.write", "section.write",
  "table.add_row", "table.remove_row", "table.sort", "table.add_column", "table.rename_column", "table.remove_column", "table.set_cell", "table.clear_cells", "table.merge", "table.split", "table.header_row", "table.paint", "table.row_height", "table.fill_empty", "table.insert",
  "list.add_item", "list.remove_item", "list.set_item", "list.paint", "list.indent", "list.outdent",
] as const;

export { aiControls, aiStyleFields, type AiControl, type AiControlKind } from "./controls";
export { colorFromWords, normalizeValue, isClear } from "./values";

const fold = (v: string) => foldText(v);

const MARK_ALIASES: Record<string, string> = {
  background: "highlight", backgroundcolor: "highlight", bg: "highlight", bgcolor: "highlight", highlightcolor: "highlight", mark: "highlight", tonen: "highlight", nen: "highlight",
  textcolor: "color", fontcolor: "color", foreground: "color", colour: "color", mauchu: "color",
  b: "bold", strong: "bold", i: "italic", em: "italic", u: "underline", strikethrough: "strike", linethrough: "strike", s: "strike", href: "link", url: "link",
};
/** Khổ màn hình của lệnh: "all" (mọi khổ), "desktop" (chỉ máy tính: tablet / điện thoại giữ như đang hiện), "tablet", "mobile". */
export function deviceOf(raw: unknown): "all" | "desktop" | "tablet" | "mobile" {
  const f = fold(str(raw));
  if (!f || f === "all" || f === "base" || f === "moi kho" || f === "tat ca") return "all";
  return (DEVICE_WORDS[f] as "desktop" | "tablet" | "mobile" | undefined) ?? "all";
}
/** Giá trị trung tính cho khổ nhỏ khi chỉ đặt cho máy tính mà chưa có giá trị cũ (khổ nhỏ kế thừa máy tính nếu bỏ trống). */
const NEUTRAL: Record<string, string> = { textAlign: "left", maxWidth: "none", textMaxWidth: "none", width: "auto", height: "auto", minHeight: "0", textTransform: "none", textDecoration: "none", fontStyle: "normal", letterSpacing: "normal", lineHeight: "normal" };
const DEVICE_VI: Record<string, string> = { tablet: "máy tính bảng", mobile: "điện thoại", desktop: "máy tính" };
const STYLE_HOVER = new Set(["color.text", "color.background", "border.color", "shadow"]);

// ---------------------------------------------------------------- bộ chạy lệnh
export interface CommandKit {
  /** Lệnh mang onlyEmpty: dừng nếu khối / ô đã có dữ liệu từ trước. */
  keepFilled(o: Record<string, unknown>, id: string): void;
  store: EditorStore;
  registry: BlockTypeRegistry;
  lang: string;
  brand: Record<string, string>;
  err(reason: string, code?: string): never;
  docOf(id: string): NonNullable<ReturnType<EditorStore["locate"]>>;
  editable(id: string, structural: boolean): NonNullable<ReturnType<EditorStore["locate"]>>;
  attrsChange(id: string, before: BNode, keys: string[], label: string, opIndex: number): void;
  ops: Record<string, (o: any, i: number, label: string) => CommandApplied>;
  createPattern?: (blocks: BNode[]) => Promise<{ ref: number; synced: boolean } | null>;
}
export interface CommandApplied { ids: string[]; kind: "insert" | "move" | "attrs" | "remove"; note?: string; warnings?: string[]; keys?: string[]; tab?: "settings" | "style" | "advanced"; [k: string]: unknown }

export const textOfBlock = (b: BNode | undefined): string => {
  if (!b) return "";
  if (b.inline) return b.inline.map((c) => inlineNodeText(c, " ")).join("");
  if (typeof b.attrs.text === "string") return b.attrs.text;
  return (b.content ?? []).map(textOfBlock).filter(Boolean).join(" ");
};
/** Chữ AI viết → nội dung khối. Thẻ thông tin tự bịa thì từ chối: gửi đi sẽ thành chỗ trống. */
export function readInline(registry: BlockTypeRegistry, md: string, err: (reason: string, code?: string) => never): RichNode[] {
  // A line break the model wrote is a real line of the block (each line of a list, of an address…), as Shift+Enter is for a person.
  const written = md.replace(/\r\n?/g, "\n").replace(/[^\S\n]*\n[^\S\n]*/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  const nodes = registry.inlineNodes(written).flatMap((node): RichNode[] => node.type !== "text" || !node.text?.includes("\n") ? [node]
    : node.text.split("\n").flatMap((line, at) => [...(at ? [{ type: "hardBreak" }] : []), ...(line ? [{ ...node, text: line }] : [])]));
  const unknown = nodes.find((node) => !registry.knowsToken(node));
  return unknown ? err(`tài liệu này không có thẻ ${inlineNodeText(unknown)}; chỉ dùng thẻ đã có`, "invalid_value") : nodes;
}
/** Màu nền nhạt khác nhau (góc vàng) — chữ đậm đọc được trên mọi màu. */
const hsl = (h: number, s: number, l: number) => {
  const f = (n: number) => { const k = (n + h / 30) % 12; return Math.round(255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, "0"); };
  return `#${f(0)}${f(8)}${f(4)}`;
};
const pastel = (n: number) => hsl((n * 137.508) % 360, 0.75, 0.88 - (Math.floor(n / 24) % 3) * 0.04);
const contrast = (a: string, b: string) => {
  const lum = (x: string) => /^#[0-9a-f]{6}$/i.test(x) ? [1, 3, 5].map((i) => parseInt(x.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)).reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0) : 0;
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
const leaves = (b: BNode): BNode[] => (b.inline ? [b] : (b.content ?? []).flatMap(leaves));
const hexColor = (value: string) => /^#[0-9a-f]{3}$/i.test(value)
  ? "#" + [...value.slice(1)].map(c => c + c).join("").toLowerCase() : value.toLowerCase();

function distinctColor(preferred: string | null, fits: (color: string) => boolean, index: number): string | undefined {
  if (preferred && fits(preferred)) return preferred;
  if (preferred && /^#[0-9a-f]{6}$/.test(preferred)) {
    const rgb = [1, 3, 5].map(i => parseInt(preferred.slice(i, i + 2), 16));
    for (let amount = 1; amount <= 255; amount++) for (const end of [0, 255]) {
      const mixed = "#" + rgb.map(c => Math.round(c + (end - c) * amount / 255).toString(16).padStart(2, "0")).join("");
      if (fits(mixed)) return mixed;
    }
  }
  for (const light of [0.30, 0.75, 0.19, 0.86, 0.09, 0.94, 0.02, 0.98]) {
    for (let step = 0; step < 360; step++) {
      const color = hsl((index * 137.508 + step * 29) % 360, 0.75, light);
      if (fits(color)) return color;
    }
  }
  return ["#000000", "#ffffff"].find(fits);
}
const short = (s: string, n = 60) => (s.length > n ? s.slice(0, n - 1) + "…" : s);

/** Markdown khối (đoạn, ## tiêu đề, "- " / "1. " danh sách, "> " trích) → mô tả khối cho block.insert. */
export function markdownSpecs(md: string): any[] {
  const out: any[] = [];
  let para: string[] = [];
  let list: { type: string; items: string[] } | null = null;
  const flush = () => {
    if (para.length) out.push({ type: "paragraph", text: para.join(" ") });
    if (list) out.push({ type: list.type, items: list.items });
    para = []; list = null;
  };
  for (const raw of md.replace(/\r\n?/g, "\n").split("\n")) {
    const line = raw.trim();
    if (!line) { flush(); continue; }
    const h = /^(#{1,6})\s+(.+)$/.exec(line);
    if (h) { flush(); out.push({ type: "heading", level: Math.max(2, Math.min(6, h[1].length)), text: h[2].replace(/\s*#+$/, "") }); continue; }
    const b = /^[-*+•]\s+(.+)$/.exec(line), n = /^\d+[.)]\s+(.+)$/.exec(line);
    if (b || n) {
      const type = b ? "bulletList" : "orderedList";
      if (para.length || (list && list.type !== type)) flush();
      list ??= { type, items: [] };
      list.items.push((b ?? n)![1]);
      continue;
    }
    if (list) flush();
    para.push(line.replace(/^>\s?/, ""));
  }
  flush();
  return out;
}
/** Khối chữ (bài viết lại thay được); ảnh, bảng, nút, khối plugin… giữ nguyên. */
const PROSE = new Set(["paragraph", "heading", "bulletList", "orderedList", "quote", "blockquote", "listItem"]);

/** Select a snapshot in document order (or preserve the order of explicit IDs). */
export function blockSetTargets(o: Record<string, unknown>, roots: BNode[], registry?: BlockTypeRegistry): string[] {
  const is = (row: BNode, type: unknown) => row.type === type || registry?.roleOf(row.type) === type;
  const selectors = ["id", "ids", "range", "all"].filter((key) => Object.hasOwn(o, key));
  if (selectors.length !== 1) throw new Error("block.set requires exactly one of id, ids, range or all");
  if ("id" in o || "ids" in o) {
    const list = "id" in o ? [o.id] : o.ids;
    if (!Array.isArray(list) || !list.length || list.some((id) => typeof id !== "string" || !id) || new Set(list).size !== list.length)
      throw new Error("block.set requires distinct block IDs");
    return list;
  }
  const rows: BNode[] = [];
  const walk = (nodes: BNode[]) => { for (const node of nodes) { rows.push(node); if (node.content) walk(node.content); } };
  walk(roots);
  if (typeof o.all === "string" && o.all) return rows.filter((row) => is(row, o.all)).map((row) => row.id);
  const range = o.range as { from?: unknown; to?: unknown; type?: unknown } | undefined;
  const start = rows.findIndex((row) => row.id === range?.from);
  const end = rows.findIndex((row) => row.id === range?.to);
  if (start < 0 || end < start || (range?.type !== undefined && typeof range.type !== "string"))
    throw new Error("block.set requires range endpoints in document order");
  return rows.slice(start, end + 1).filter((row) => range?.type === undefined || is(row, range.type)).map((row) => row.id);
}

function blockSetValues(o: Record<string, unknown>, count: number): unknown[] {
  const modes = ["value", "values", "cycle", "ramp"].filter((key) => Object.hasOwn(o, key));
  if (modes.length > 1) throw new Error("block.set accepts one value, values, cycle or ramp");
  if (!modes.length || modes[0] === "value") return Array(count).fill(o.value);
  if (modes[0] !== "ramp") {
    const sequence = o[modes[0]];
    if (!Array.isArray(sequence) || !sequence.length) throw new Error("block.set requires a non-empty sequence");
    return Array.from({ length: count }, (_, index) => sequence[index % sequence.length]);
  }
  const { from, to, step } = (o.ramp ?? {}) as { from?: number; to?: number; step?: number };
  if (typeof from !== "number" || typeof to !== "number" || !Number.isFinite(from) || !Number.isFinite(to)
    || (step !== undefined && (typeof step !== "number" || !Number.isFinite(step) || step <= 0)))
    throw new Error("block.set ramp requires finite numeric endpoints and a positive step when supplied");
  const distance = Math.abs(to - from);
  const spread = step === undefined || step * (count - 2) >= distance;
  return Array.from({ length: count }, (_, index) => {
    if (index === 0) return from;
    if (spread) return index === count - 1 ? to : from * (1 - index / (count - 1)) + to * (index / (count - 1));
    const offset = step! * index;
    return offset >= distance ? to : Number((from + Math.sign(to - from) * offset).toPrecision(15));
  });
}

export function commandHandlers(k: CommandKit): Record<string, (o: any, i: number, label: string) => CommandApplied> {
  const { store, registry, err } = k;
  const block = (id: unknown, what = "khối"): BNode => (typeof id === "string" && id ? k.docOf(id).block : err(`thiếu id ${what}`));
  /** Khối vừa thêm ở lệnh trước trong cùng lượt: mô hình gọi "__PREV__" / "$prev" khi chưa biết id mới. */

  /** Vị trí chèn: after / before (id khối), parent + index, to: "start" | "end". */
  const place = (o1: any): { parent: string | null; index: number } => {
    // Chỗ chèn gộp trong position ({position:{to:"start"}}) đọc như viết thẳng; chỗ không hiểu thì báo, không tự rơi xuống cuối
    let o0 = isObjLike(o1.position) ? { ...o1, position: undefined, ...o1.position } : o1;
    if (isObjLike(o1.position) && !["after", "before", "parent", "inside", "to", "index", "at", "position"].some((key) => o1.position[key] !== undefined)) err("không hiểu chỗ chèn: dùng after, before, inside hoặc to:start / end");
    const EDGE: Record<string, string> = { top: "start", first: "start", beginning: "start", bottom: "end", last: "end" };
    for (const key of ["position", "to"]) if (typeof o0[key] === "string" && EDGE[o0[key]]) o0 = { ...o0, [key]: EDGE[o0[key]] };
    for (const key of ["position", "to"]) if (o0[key] != null && !["start", "end", "after", "before"].includes(o0[key]) && !["after", "before", "parent", "inside", "index", "target", "anchor"].some((x) => o0[x] != null))
      err(`${key}: không hiểu chỗ chèn “${str(o0[key])}”, dùng after, before, inside hoặc to:start / end`);
    // Cách nói khác của mô hình: {position:"after", id|target|anchor} / {position:"end"}
    // …hoặc {to:"before", anchor}
    const anchor = o0.target ?? o0.anchor ?? o0.id;
    const side = o0.position === "after" || o0.position === "before" ? o0.position : o0.to === "after" || o0.to === "before" ? o0.to : null;
    if (side && !o0.after && !o0.before && typeof anchor !== "string") err(`${side} cần id khối đích`);
    const o = side ? (o0.after || o0.before ? o0 : { ...o0, [side]: anchor })
      : (o0.position === "start" || o0.position === "end") && !o0.to ? { ...o0, to: o0.position } : o0;
    const at = typeof o.after === "string" && o.after ? (() => { const l = k.docOf(o.after); return { parent: l.parent?.id ?? null, index: l.index + 1 }; })() : null;
    const bf = typeof o.before === "string" && o.before ? (() => { const l = k.docOf(o.before); return { parent: l.parent?.id ?? null, index: l.index }; })() : null;
    // Cả after lẫn before mà chỉ hai chỗ khác nhau: không đoán, trả lý do để AI chọn một
    if (at && bf && (at.parent !== bf.parent || at.index !== bf.index)) err(`“after” (${o.after}) và “before” (${o.before}) chỉ hai chỗ khác nhau: chỉ dùng một`);
    if (o.inside !== undefined) {
      const id = typeof o.inside === "string" && o.inside ? o.inside : err("inside cần id khối chứa");
      if (kindOf(block(id).type) !== "container") err("inside cần id khối chứa");
      if (o.parent !== undefined && o.parent !== id) err("inside và parent chỉ hai khối khác nhau");
      if (o.at !== undefined && (o.at !== "start" && o.at !== "end" || o.to !== undefined || o.index !== undefined))
        err("at chỉ nhận start hoặc end và là vị trí duy nhất");
      if (o.after !== undefined && o.before !== undefined) err("chỉ dùng một before hoặc after");
      if (o.after !== undefined && !at || o.before !== undefined && !bf) err("before/after cần id khối con");
      const near = at ?? bf;
      if (near && (near.parent !== id || o.at !== undefined || o.to !== undefined || o.index !== undefined))
        err("before/after phải chỉ một khối con trực tiếp của inside và là vị trí duy nhất");
      if (near) return near;
      return { parent: id, index: (o.at ?? o.to) === "start" ? 0 : block(id).content?.length ?? 0 };
    }
    if (o.at !== undefined) err("at cần đi cùng inside");
    if (at) return at;
    if (bf) return bf;
    const parent = typeof o.parent === "string" && o.parent ? o.parent : null;
    const list = parent ? block(parent).content ?? [] : store.getState().docs[store.activeDocId].blocks;
    if (o.to === "start" || o.index === 0) return { parent, index: 0 };
    return { parent, index: Number.isInteger(o.index) ? Math.min(o.index, list.length) : list.length };
  };

  /** Vỏ tự bọc trong đợt lệnh này. */
  const shells = new Set<string>();
  const ONLY_CHILD: Record<string, string> = { accordion: "details", tabs: "tab", columns: "column", bulletList: "listItem", orderedList: "listItem", buttons: "button", table: "tableRow" };
  const roleOf = (b: BNode | null | undefined): string | undefined => b ? registry.roleOf(b.type) : undefined;
  const typeName = (raw: unknown, parent?: string): string => {
    const s = str(raw).trim();
    if (registry.get(registry.typeFor(s))) return registry.typeFor(s);
    const f = fold(s);
    const hit = registry.all().find((t) => fold(t.name) === f || fold(t.title ?? "") === f);
    // "accordionItem", "faq_item", "tabPanel"…: khối chứa chỉ nhận đúng một loại con thì tên lạ chính là loại đó
    const only = !hit && parent ? registry.typeFor(ONLY_CHILD[parent] ?? "") : "";
    if (registry.get(only)) return only;
    return hit ? hit.name : err(`không có loại khối “${s}”`);
  };

  const widthsOf = (raw: unknown, count: number): number[] => {
    raw = widthValues(raw);
    if (!Array.isArray(raw) || !count || raw.length !== count)
      err(say(`widths cần đúng ${count} tỉ lệ, một số dương cho mỗi cột.`,
        `widths needs exactly ${count} ratios, one positive number per column.`), "invalid_value");
    const weights = (raw as unknown[]).map((x) => typeof x === "number" || typeof x === "string" ? Number(String(x).trim().replace(/%$/, "")) : NaN);
    const total = weights.reduce((a, b) => a + b, 0);
    if (!Number.isFinite(total) || weights.some((x) => !Number.isFinite(x) || x <= 0))
      err("widths chỉ nhận số dương hoặc phần trăm", "invalid_value");
    return weights.map((x) => 100 * (x / total));
  };

  /**
   * Một dòng bảng viết kiểu nào cũng ra danh sách ô: ["a","b"], {cells:[…]}, {type:"row",children:["a","b"]}, {"Tên":"a","Giá":"b"}.
   * null = không phải một dòng.
   */
  const rowCells = (row: any, names?: string[]): unknown[] | null => {
    if (Array.isArray(row)) return row;
    if (!isObjLike(row)) return null;
    const cells = ["cells", "children", "columns", "items", "values"].map((key) => row[key]).find((x) => Array.isArray(x));
    if (cells) return cells.length === 1 && isObjLike(cells[0]) && Array.isArray((cells[0] as any).cells) ? (cells[0] as any).cells : cells;
    if (["type", "text", "id", "attrs"].some((key) => key in row)) return null;
    const values = Object.values(row);
    if (!values.length || values.some((x) => typeof x !== "string" && typeof x !== "number")) return null;
    return names?.every((name) => name in row) ? names.map((name) => row[name]) : values;
  };
  const isRow = (row: any): boolean => isObjLike(row) && Array.isArray(row.children) && row.cells === undefined
    && row.children.every((cell: any) => isObjLike(cell) && typeof cell.type === "string" && cell.cells === undefined);
  /** Phần thân / đầu bảng bọc nhiều dòng (tableBody, thead…) thì lấy các dòng bên trong. */
  const tableRows = (list: any[]): any[] => list.flatMap((row) => isObjLike(row) && /^(table)?(head|body|foot|header|t(head|body|foot))$/.test(fold(str(row.type)))
    ? tableRows([row.rows, row.children, row.cells].find(Array.isArray) ?? [row]) : [row]);
  const hasWords = (value: unknown): boolean => typeof value === "string" ? !!value.trim()
    : Array.isArray(value) ? value.some((x) => hasWords(x) || typeof x === "number") : isObjLike(value) && Object.values(value as object).some(hasWords);

  /** Chuẩn hóa mọi cách viết tắt thành cùng một cây trước khi kiểm cấu trúc. */
  /** Khung trang cho AI: dải nền rộng và lưới, để AI không phải viết lại kiểu dáng ở mỗi phần. Người dùng dựng bằng khối Nhóm sẵn có nên không hiện thành mẫu. */
  /** Ảnh và biểu tượng của chủ shop vào mẫu theo thứ tự đọc. Ô ảnh là khối ảnh, hoặc nhóm màu chỉ chứa một biểu tượng. */
  const fillTemplate = (nodes: any[], images: unknown, icons: unknown): string[] => {
    const pictures = (Array.isArray(images) ? images : []).map((x: any) => isObjLike(x) ? { src: str(x.src), alt: str(x.alt) } : { src: str(x), alt: "" }).filter((x) => x.src && isSafeUrl(x.src));
    const names = (Array.isArray(icons) ? icons : []).map((x) => iconName(str(x)));
    const warnings = names.some((x) => !x) ? ["icons: có tên biểu tượng không dùng được nên giữ biểu tượng của mẫu"] : [];
    const walk = (list: any[]) => { for (const n of list) {
      if (n.type === "image" && isPictureSlot(n) && pictures.length) { const { src, alt } = pictures.shift()!; n.attrs = { ...n.attrs, src, alt }; }
      else if (n.type === "group" && isPictureSlot(n) && pictures.length) {
        const { gradient: _g, ...style } = n.attrs.style;
        n.attrs = { ...n.attrs, style: { ...style, background: { image: { base: pictures.shift()!.src }, size: { base: "cover" } } } }; n.content = [];
        names.shift();
      } else if (n.type === "icon" && names.length) { const name = names.shift(); if (name) n.attrs = { ...n.attrs, name }; }
      if (Array.isArray(n.content)) walk(n.content);
    } };
    walk(nodes);
    if (pictures.length) warnings.push(`images: mẫu không còn ô cho ${pictures.length} ảnh cuối`);
    return warnings;
  };
  const SECTION_TITLE = { fontSize: { base: "52px", tablet: "42px", mobile: "34px" }, lineHeight: { base: 1.12 }, letterSpacing: { base: "-0.02em" }, maxWidth: { base: "18em" }, margin: { base: { bottom: "md" } } };
  const BIG_TITLE = { ...SECTION_TITLE, fontSize: { base: "80px", tablet: "58px", mobile: "42px" }, lineHeight: { base: 1.08 }, maxWidth: { base: "13em" } };
  const brightness = (hex: unknown) => /^#[0-9a-f]{6}$/i.test(str(hex)) ? [1, 3, 5].reduce((sum, at, i) => sum + parseInt(str(hex).slice(at, at + 2), 16) * [0.299, 0.587, 0.114][i]!, 0) : NaN;
  const corner = (shape: unknown) => fold(str(shape)) === "square" ? "4px" : "24px";
  /** Dáng thẻ và bước: chữ canh trái, thẻ đầu đậm màu để cả hàng có điểm nhấn; bước là số lớn trên đường kẻ, không đóng hộp. */
  const cardLook = (kind: string, on: string, radius: string, i: number, photo = false): Record<string, unknown> => {
    // Màu chủ đạo nhạt (vàng, be…) không đỡ nổi chữ trắng: thẻ đầu giữ nền như các thẻ khác
    const dark = on === "dark", strong = !dark && i === 0 && !(brightness(k.brand?.primary) >= 150);
    const words = (color: string, style: object = {}) => ({ style: { ...style, color: { text: color } } });
    if (kind === "steps") return { iconStyle: "plain", style: { textAlign: "left" }, parts: {
      box: { style: { color: { background: "#ffffff00" }, border: { width: { top: "3px", right: "0", bottom: "0", left: "0" }, style: "solid", color: dark ? "#ffffff" : "primary" }, padding: { base: { top: "lg", right: "md", bottom: "0", left: "0" } }, radius: "0" } },
      icon: words(dark ? "#ffffff" : "primary", { fontSize: "72px", fontFamily: "heading", fontWeight: "800", lineHeight: { base: 1 }, margin: { base: { bottom: "xl" } } }),
      title: words(dark ? "#ffffff" : "text", { fontSize: "xl" }), text: words(dark ? "#ffffff" : "muted") } };
    if (photo) return { media: "image", width: "100%", height: 240, fullHeight: true, style: { textAlign: "left" }, parts: {
      box: { style: { color: { background: dark ? "#ffffff1a" : on === "surface" ? "background" : "surface" }, padding: { base: { top: "14px", right: "14px", bottom: "28px", left: "14px" } }, radius } },
      icon: { style: { radius: radius === "4px" ? "2px" : "16px", margin: { base: { bottom: "20px" } } } },
      title: words(dark ? "#ffffff" : "text", { fontSize: "xl" }), text: words(dark ? "#ffffff" : "muted") } };
    return { iconStyle: "plain", fullHeight: true, style: { textAlign: "left" }, parts: {
      box: { style: { color: { background: strong ? "primary" : dark ? "#ffffff1a" : on === "surface" ? "background" : "surface" }, padding: { base: "32px", mobile: "24px" }, radius } },
      icon: words(strong || dark ? "#ffffff" : k.brand && !k.brand.accent ? "primary" : "accent", { fontSize: "44px", margin: { base: { bottom: "64px", mobile: "32px" } } }),
      title: words(strong || dark ? "#ffffff" : "text", { fontSize: "xl" }), text: words(strong || dark ? "#ffffff" : "muted") } };
  };
  /** Không nêu dáng thì theo góc của trang đang có: mẫu mở đầu vuông cạnh thì các phần sau cũng vuông. */
  const pageShape = (): string | undefined => {
    const first = (list: readonly BNode[]): number | undefined => { for (const b of list) { const r = /^(\d+)px$/.exec(str((b.attrs.style as any)?.radius)); const at = r ? Number(r[1]) : first(b.content ?? []); if (at !== undefined) return at; } return undefined; };
    const at = first(store.getState().docs.root.blocks);
    return at !== undefined && at <= 8 ? "square" : undefined;
  };
  const FRAMES = ["band", "grid", "cards", "steps"];
  const isPlain = (x: any, type: string) => isObjLike(x) && fold(str(x.type)) === type && !x.attrs?.style && !!str(x.text).trim();
  const isCardRow = (x: any) => isObjLike(x) && fold(str(x.type)) === "group" && ["cards", "steps"].includes(fold(str(x.preset)));
  /** Tiêu đề và lời dẫn viết tay ở đầu phần, hay lẫn trong hàng thẻ (chiếm mất một ô), thành tiêu đề và lời dẫn của phần. */
  const hoist = (o: any): any => {
    let out = o, kids: any[] = Array.isArray(o.children) ? o.children : [];
    const band = fold(str(o.preset)) === "band";
    if (band && !str(o.title).trim() && isCardRow(kids[0])) {
      const { title, text, eyebrow, level, ...row } = hoist(kids[0]);
      if (str(title).trim()) { out = { ...out, title, ...(level ? { level } : {}), ...(str(out.text).trim() ? {} : { text }), ...(str(out.eyebrow).trim() ? {} : { eyebrow }) }; kids = [row, ...kids.slice(1)]; }
    }
    if (!str(out.title).trim() && isPlain(kids[0], "heading")) { out = { ...out, title: kids[0].text, level: kids[0].level ?? kids[0].attrs?.level }; kids = kids.slice(1); }
    if (str(out.title).trim() && !str(out.text).trim() && kids.length > 1 && isPlain(kids[0], "paragraph")) { out = { ...out, text: kids[0].text }; kids = kids.slice(1); }
    if (!band && str(out.title).trim() && !str(out.text).trim() && isPlain(kids[0], "paragraph")) { out = { ...out, text: kids[0].text }; kids = kids.slice(1); }
    return out === o ? o : { ...out, children: kids };
  };
  const frame = (raw: any, warnings: string[], here: string, parent?: string, inserting = true): AiTreeSpec => {
    const o = hoist(raw);
    const { preset, background, columns, items, title, text, level, center, buttons, eyebrow, children, attrs, on, shape: wanted, ...rest } = o;
    const shape = wanted ?? pageShape();
    const own = isObjLike(attrs) ? attrs : {};
    const merge = (style: Record<string, unknown>, more: Record<string, unknown> = {}) => ({ ...rest, type: "group", attrs: { ...more, ...own, style: { ...style, ...(isObjLike(own.style) ? own.style : {}) } } });
    const kids: any[] = Array.isArray(children) ? children : [];
    const kind = fold(str(preset));
    if (kind !== "band") {
      const cards = (Array.isArray(items) ? items : []).map((x: any, i: number) => {
        const { type: _t, attrs: a, ...rest } = isObjLike(x) ? x : { title: str(x) } as any;
        // Chữ trong thẻ là chữ thường: dấu đậm kiểu markdown sẽ hiện nguyên trên trang
        for (const box of [rest, a]) for (const key of ["title", "text"]) if (typeof box?.[key] === "string") box[key] = box[key].replace(/\*\*(.+?)\*\*/g, "$1");
        return { type: "iconBox", attrs: { ...cardLook(kind, str(on), corner(shape), i, kind === "cards" && !!str(rest.src)), ...(kind === "steps" ? { media: "number", number: String(i + 1) } : {}), ...(str(rest.href) ? { linkMode: "box" } : {}), ...rest, ...(isObjLike(a) ? a : {}) } };
      });
      // Cả hàng thẻ cùng một biểu tượng (hay không nêu) là hình trang trí vô nghĩa lặp lại: bỏ hẳn, để chữ nói
      if (cards.length > 1 && new Set(cards.map((c) => c.attrs.icon)).size === 1) for (const c of cards) if (!c.attrs.media && !c.attrs.src && !c.attrs.number) c.attrs.media = "none";
      const all = [...cards, ...kids];
      if (!all.length) err(`${here}.items: cần danh sách nội dung của từng thẻ`);
      const n = Math.min(6, Math.max(1, Math.round(Number(columns)) || (all.length % 3 === 0 || all.length > 4 ? 3 : all.length)));
      if ([title, text, eyebrow].some((x) => str(x).trim()) || (Array.isArray(buttons) && buttons.length)) {
        const { eyebrow: _e, title: _t, text: _x, buttons: _b, ...grid } = o;
        return spec({ ...rest, type: "group", children: [...(str(title).trim() ? [{ type: "heading", attrs: { level: Number(level) || 2 }, text: title }] : []),
          ...(str(text).trim() ? [{ type: "paragraph", text }] : []), { ...grid, type: "group" }, ...(Array.isArray(buttons) && buttons.length ? [{ type: "buttons", children: buttons.map((b: any) => ({ type: "button", ...b })) }] : [])] }, warnings, here, parent, inserting);
      }
      return spec({ ...merge({ layout: { type: "grid", columns: { base: n, tablet: Math.min(n, 2), mobile: 1 } }, gap: { base: "lg" } }), children: all }, warnings, here, parent, inserting);
    }
    // Màu ngoài bộ dạy cho AI: biết mã màu thì chọn chữ theo độ sáng, tên lạ ("success"…) thì về nền xám cho chữ luôn đọc được
    const wish = str(background).trim(), hex = /^#[0-9a-f]{6}$/i.exec(/^#/.test(wish) ? wish : k.brand?.[wish] ?? "")?.[0];
    const asked = !wish || ["primary", "dark", "surface", "background"].includes(wish) || hex ? wish : "surface";
    const luma = hex ? brightness(hex) : 255;
    const dark = asked === "primary" || asked === "dark" || (!["surface", "background"].includes(asked) && luma < 150);
    // Theme không có màu "dark" thì chữ trắng nằm trên nền trắng: dùng nền tối của mẫu
    const tone = asked === "dark" && !k.brand?.dark ? "#16262f" : asked;
    const light = !dark, radius = corner(shape);
    // Hàng thẻ / bước bên trong biết nền và dáng của dải
    const asCards = (x: any): any => {
      const boxes: any[] = Array.isArray(x.children) ? x.children : [];
      // Hàng hộp viết tay, không có kiểu riêng: cùng dáng với hàng thẻ
      if (fold(str(x.type)) !== "group" || x.preset || boxes.length < 2 || !boxes.every((b) => isObjLike(b) && fold(str(b.type)) === "iconbox" && !b.attrs?.parts && !b.attrs?.style)) return x;
      const { children: _c, attrs, ...rest } = x;
      const n = Number(attrs?.style?.layout?.columns?.base);
      const order = (b: any) => b.attrs?.media === "number" || b.attrs?.number !== undefined;
      return { ...rest, preset: boxes.every(order) ? "steps" : "cards", ...(n ? { columns: n } : {}), items: boxes };
    };
    // Tiêu đề viết tay trong cột: cỡ chữ của phần, không phải cỡ chữ bài viết
    const sized = (x: any): any => fold(str(x.type)) === "heading" && !x.attrs?.style && [1, 2].includes(Number(x.level ?? x.attrs?.level))
      ? { ...x, attrs: { ...x.attrs, style: Number(x.level ?? x.attrs?.level) === 1 ? { ...BIG_TITLE, fontSize: { base: "60px", tablet: "48px", mobile: "40px" } } : { ...SECTION_TITLE, fontSize: { base: "40px", tablet: "34px", mobile: "30px" } } } } : x;
    const settle = (raw: any): any => !isObjLike(raw) ? raw : ((x) => ({ ...x, ...(fold(str(x.type)) === "group" && ["cards", "steps"].includes(fold(str(x.preset))) ? { on: dark ? "dark" : tone || "background", shape: x.shape ?? shape } : {}),
      ...(Array.isArray(x.children) ? { children: x.children.map(settle) } : {}) }))(sized(asCards(raw)));
    const body = kids.map(settle), isMain = Number(level) === 1;
    const head = [...(str(eyebrow).trim() ? [{ type: "paragraph", text: eyebrow, attrs: { style: { fontSize: "sm", fontWeight: "700", letterSpacing: "0.08em", textTransform: "uppercase", margin: { bottom: "sm" }, ...(light ? { color: { text: "primary" } } : {}) } } }] : []),
      ...(str(title).trim() ? [{ type: "heading", attrs: { level: Number(level) || 2, style: isMain ? BIG_TITLE : SECTION_TITLE }, text: title }] : [])];
    const lead = str(text).trim() ? [{ type: "paragraph", text, attrs: { style: { fontSize: "lg", maxWidth: "36rem", margin: { bottom: "lg" }, ...(light ? { color: { text: "muted" } } : {}) } } }] : [];
    const actions = Array.isArray(buttons) && buttons.length ? [{ type: "buttons", ...(center === true ? { attrs: { align: "center" } } : {}), children: buttons.map((b: any, i: number) => ({ type: "button", variant: i ? "outline" : "primary", ...(isObjLike(b) ? b : { text: str(b) }) })) }] : [];
    // Biểu mẫu, hỏi đáp: lời dẫn đứng yên một bên, khối ở bên kia. Trải hết bề ngang thì ô nhập dài và trống
    const tall = body.filter((x) => isObjLike(x) && ["form", "accordion"].includes(fold(str(x.type))));
    const split = center !== true && head.length > 0 && tall.length === 1 && !body.some((x) => isObjLike(x) && fold(str(x.type)) === "columns");
    const side = split ? { type: "columns", widths: fold(str(tall[0].type)) === "form" ? [45, 55] : [40, 60], children: [
      { type: "column", children: [{ type: "group", attrs: { style: { position: { type: "sticky", top: "110px" } } }, children: [...head, ...lead, ...body.filter((x) => x !== tall[0]), ...actions] }] },
      { type: "column", children: [fold(str(tall[0].type)) === "form" ? { type: "group", attrs: { style: { color: { background: "background", text: "text" }, padding: { base: "40px", mobile: "24px" }, radius, shadow: "xl" } }, children: [tall[0]] } : tall[0]] }] } : undefined;
    // Có lời dẫn lẫn nội dung: tiêu đề một bên, lời dẫn một bên, cùng chân dòng
    const opening = !center && !isMain && head.length && lead.length && body.length
      ? [{ type: "columns", widths: [58, 42], attrs: { verticalAlign: "bottom", style: { margin: { bottom: "xl" } } }, children: [{ type: "column", children: head }, { type: "column", children: lead }] }]
      // Chữ có bề rộng riêng đứng thẳng trong dải sẽ bị canh giữa: gom lại để nằm sát lề trái
      : center === true || !(head.length + lead.length) ? [...head, ...lead] : [{ type: "group", children: [...head, ...lead] }];
    // Thẻ trên nền xám cần nền sáng riêng, không thì chìm vào dải (màu thẻ nằm ở phần "box" của khối)
    const box = (registry.get("iconBox")?.create?.() as BNode | undefined)?.attrs.parts as Record<string, any> | undefined;
    const bright = { ...box, box: { ...box?.box, style: { ...box?.box?.style, color: { background: "background" } } } };
    const lift = (x: any) => { if (x.type === "iconBox" && !x.attrs?.parts && !x.attrs?.style?.color?.background) x.attrs = { ...x.attrs, parts: bright }; x.children?.forEach(lift); };
    const made = spec({ ...merge({ padding: { base: { top: "3xl", bottom: "3xl" }, mobile: { top: "2xl", bottom: "2xl" } },
      ...(tone ? { color: { background: tone, ...(dark ? { text: "#ffffff" } : {}) } } : {}), ...(center === true ? { textAlign: "center" } : {}) }, { align: "full", blockStyle: "section" }),
      children: side ? [side] : [...opening, ...body, ...actions] }, warnings, here, parent, inserting);
    // Chữ phụ màu nhạt của mẫu con chìm hẳn trên dải đậm: để nó theo màu chữ của dải
    const plain = (x: any) => { if (x.attrs?.style?.color?.background === "background") return; if (x.attrs?.style?.color?.text === "muted") { const { text: _m, ...color } = x.attrs.style.color; x.attrs = { ...x.attrs, style: { ...x.attrs.style, color } }; } x.children?.forEach(plain); };
    if (dark) plain(made);
    // Mẫu biểu mẫu có khung riêng: khung của dải đã đủ, không lồng hai lớp viền
    const bare = (x: any, inCard = false) => {
      const style = x.attrs?.style;
      if (inCard && style && x.type === "group") { const { border: _b, radius: _r, padding: _p, color: _c, maxWidth: _w, margin: _m, ...keep } = style; x.attrs = { ...x.attrs, style: keep }; }
      x.children?.forEach((c: any) => bare(c, !inCard && x.type === "group" && style?.shadow === "xl"));
    };
    if (split) bare(made);
    if (tone && tone !== "background" && !dark) lift(made);
    return made;
  };

  /** Mẫu dựng sẵn: AI chỉ nêu tên mẫu + chữ, ảnh; bố cục và kiểu dáng do mẫu lo. */
  const fromPreset = (o: any, type: string, warnings: string[], here: string, parent?: string, inserting = true): AiTreeSpec => {
    if (type === "group" && FRAMES.includes(fold(str(o.preset)))) return frame(o, warnings, here, parent, inserting);
    const list = registry.get(type)?.layouts ?? [];
    const layout = list.find((l) => l.id === fold(str(o.preset)));
    if (!layout) return err(list.length ? `${here}: không có mẫu "${str(o.preset)}"; mẫu có: ${list.map((l) => l.id).join(", ")}` : `${here}: khối này không có mẫu dựng sẵn`, "invalid_value");
    const { preset: _preset, attrs, ...rest } = o;
    const own = isObjLike(attrs) ? attrs : {};
    if (!layout.create) return spec({ ...rest, attrs: { ...layout.attrs, ...own } }, warnings, here, parent, inserting);
    const given = { ...own, ...rest } as Record<string, unknown>;
    const text = (v: unknown) => typeof v === "string" && v.trim() ? v.trim() : undefined;
    const link = (v: unknown) => text(v) && isSafeUrl(v) ? text(v) : undefined;
    const list_ = (v: unknown) => Array.isArray(v) ? v.map((x) => isObjLike(x) ? { ...(isObjLike(x.attrs) ? x.attrs : {}), ...x } as Record<string, unknown> : { title: str(x), text: str(x) } as Record<string, unknown>) : undefined;
    const one = (x: Record<string, unknown>) => ({ title: text(x.title), text: text(x.text), src: link(x.src), alt: text(x.alt) });
    const known = ["type", "eyebrow", "title", "text", "src", "alt", "submitText", "triggerText", "buttons", "items", "level", ...PRESET_ROOT];
    for (const key of Object.keys(given)) if (!known.includes(key)) warnings.push(`${here}.${key}: mẫu không nhận trường này; chỉnh sau bằng block.set`);
    const made = layout.create({ ...one(given), eyebrow: text(given.eyebrow), submitText: text(given.submitText), triggerText: text(given.triggerText),
      buttons: list_(given.buttons)?.flatMap((b) => text(b.text) ? [{ text: text(b.text)!, href: link(b.href) }] : []),
      items: list_(given.items)?.map((x) => ({ ...one(x), button: text(x.button), href: link(x.href) })) ?? (type === "carousel" ? err(`${here}.items: cần danh sách nội dung của từng slide`) : undefined) });
    // Phần mở đầu trang: tiêu đề của mẫu là tiêu đề chính
    const first = (node: any): any => node.type === "heading" ? node : node.children?.map(first).find(Boolean);
    const main = first(made), level = Number(given.level);
    if (main && level >= 1 && level <= 6) main.attrs = { ...main.attrs, level };
    return { ...made, attrs: { ...made.attrs, ...Object.fromEntries(PRESET_ROOT.filter((key) => given[key] !== undefined).map((key) => [key, given[key]])) } } as AiTreeSpec;
  };
  const spec = (o: any, warnings: string[] = [], path = "", parent?: string, inserting = true): AiTreeSpec => {
    if (typeof o === "string") {
      if (parent === "column" && /^\s*\{[\s\S]*"type"[\s\S]*\}\s*$/.test(o)) {
        let parsed: unknown;
        try { parsed = JSON.parse(o); } catch { /* Giữ nguyên chữ nếu không phải JSON. */ }
        if (isObjLike(parsed)) return spec(parsed, warnings, path, parent, inserting);
      }
      if (parent === "column" && store.block(o)) return { ref: o };
      if (parent === "column" && registry.get(o) && o !== "text") return spec({ type: o }, warnings, path, parent, inserting);
      if (parent === "column") {
        const image = /^\s*!\[([^\]]*)\]\(\s*([^)\s]+)\s*\)\s*$/.exec(o);
        if (image) return spec({ type: "image", attrs: { src: image[2], alt: image[1] } }, warnings, path, parent, inserting);
        const parsed = markdownSpecs(o);
        if (parsed.length === 1 && parsed[0].type !== "paragraph") return spec(parsed[0], warnings, path, parent, inserting);
      }
      return { type: registry.typeFor("paragraph"), text: o };
    }
    if (!isObjLike(o)) return err(`${path}: cần mô tả khối`);
    if (typeof o.id === "string" && (Object.keys(o).length === 1 || isRefTo(o, store.block(o.id)?.type))) return { ref: o.id };
    const line = /^(divider|separator|hr|line|horizontal rule|duong ke|duong phan cach|duong ngan cach|ke ngang)$/.test(fold(str(o.type)));
    const type = line && !registry.get(registry.typeFor("divider")) ? "spacer" : typeName(line ? "divider" : o.type, parent);
    const role = registry.roleOf(type);
    // Bảng nêu tên cột riêng (columns / headers + rows): tên cột là hàng tiêu đề
    const names = role === "table" ? [o.columns, o.headers, o.header].find((x) => Array.isArray(x) && x.length && x.every((v: unknown) => typeof v === "string")) : undefined;
    if (names && (o.rows === undefined || Array.isArray(o.rows))) {
      const { columns: _c, headers: _h, header: _r, ...rest } = o;
      const same = Array.isArray(o.rows?.[0]) && o.rows[0].length === names.length && names.every((x: string, at: number) => fold(str(o.rows[0][at])) === fold(x));
      o = { ...rest, rows: same ? o.rows : [names, ...(o.rows ?? [names.map(() => "")])] };
    }
    // Dòng bảng viết theo cách khác: đưa hết về rows, không để rơi chữ trong ô
    if (role === "table") for (const key of ["rows", "children"]) if (Array.isArray(o[key])) {
      const rows = tableRows(o[key]);
      o = key === "children" && !rows.every(isRow) && o.rows === undefined
        ? { ...o, children: undefined, rows: rows.map((row) => rowCells(row, names) ?? [row]) }
        : { ...o, [key]: key === "rows" ? rows.map((row) => rowCells(row, names) ?? row) : rows };
    }
    if (role === "table" && Array.isArray(o.rows) && Array.isArray(o.children) && !(o.rows.length && o.children.length))
      o = { ...o, [o.rows.length ? "children" : "rows"]: undefined };
    const here = path || type;
    if (o.preset !== undefined) return fromPreset(o, type, warnings, here, parent, inserting);
    o = liftTreeAttrs(o, type, registry);
    const kind = kindOf(type);
    if (role === "table" && inserting && o.header !== false && (o.rows ?? o.children)?.length === 1) warnings.push(`${here}: bảng mới chỉ có hàng tiêu đề, chưa có dòng nào để điền; thêm dòng bằng table.add_row`);
    if (parent === "column" && role === "paragraph" && Object.keys(o).every((key) => key === "type" || key === "text")
        && typeof o.text === "string" && /^\s*(?:[-*•]|\d+[.)])\s+/.test(o.text)) {
      const parsed = markdownSpecs(o.text);
      if (parsed.length === 1 && parsed[0].type !== "paragraph") return spec(parsed[0], warnings, here, parent, inserting);
    }
    const attrs = isObjLike(o.attrs) ? { ...o.attrs } : {};
    if (o.attrs !== undefined && !isObjLike(o.attrs)) err(`${here}.attrs: cần đối tượng`);
    if (line && role === "spacer" && registry.get("spacer")?.attributes?.line) attrs.line = true;
    const used = new Set(["type", "attrs"]);
    const attributes = registry.get(type)?.attributes ?? {};
    const childKeys = ["children", ...(
      role === "columns" ? ["columns"] : role === "tabs" ? ["tabs"] : role === "table" ? ["rows"]
        : role === "buttons" ? ["buttons", "items"]
        : ["accordion", "bulletList", "orderedList"].includes(role) ? ["items"] : []
    )];
    for (const key of Object.keys(attributes)) {
      if (o[key] === undefined || key === "text" || childKeys.includes(key)) continue;
      if (!Object.hasOwn(attrs, key)) attrs[key] = o[key];
      used.add(key);
    }
    for (const key of ["title", "name"]) {
      const target = ["summary", "title"].find((k) => attributes[k] && attrs[k] === undefined);
      if (!used.has(key) && target && typeof o[key] === "string") {
        attrs[target] = o[key];
        used.add(key);
      }
    }
    // Mục có tên (câu hỏi, tab) mà tên nằm ở "text" hoặc ở tiêu đề đầu phần con: đó chính là tên mục, không để tên trống
    const nameKey = kind !== "container" ? undefined
      : ["summary", ...(ruleOf(type)?.parents ? ["title"] : [])].find((k) => attributes[k] && attrs[k] === undefined);
    const kidsKey = ["children", "content", "blocks"].find((k) => Array.isArray(o[k]) && o[k].length);
    if (nameKey && kidsKey) {
      const first = o[kidsKey][0];
      if (typeof o.text === "string" && o.text.trim()) {
        attrs[nameKey] = o.text.replace(/^\s*#{1,6}\s+/, "").trim();
        o = { ...o, text: undefined };
      } else if (o[kidsKey].length > 1 && isObjLike(first) && first.type === "heading" && typeof first.text === "string" && first.text.trim()) {
        attrs[nameKey] = first.text.trim();
        o = { ...o, [kidsKey]: o[kidsKey].slice(1) };
      }
    }
    const text: string | undefined = typeof o.text === "string" ? o.text : undefined;
    // Danh sách con mang tên lạ (cells, blocks, content, questions…): chỉ có một danh sách thì đó chính là phần con
    if (kind === "container" && !TREE_KEYS.some((key) => o[key] !== undefined && !used.has(key))) {
      const lists = Object.keys(o).filter((key) => !used.has(key) && Array.isArray(o[key]) && o[key].length && key !== "widths");
      if (lists.length === 1) { const { [lists[0]]: list, ...rest } = o; o = { ...rest, [childKeys[1] ?? "children"]: list }; }
    }
    const childFields = TREE_KEYS.filter((key) => o[key] !== undefined && !used.has(key));
    if (childFields.length > 1) err(`${here}: chỉ gửi một trong ${childFields.join(", ")}`);
    const field = childFields[0];
    const single = (value: any, childType: string, title = false) =>
      isObjLike(value) ? { ...value, type: value.type ?? childType }
        : { type: childType, ...(title && typeof value === "string" ? { title: value } : Array.isArray(value) ? { children: value } : { text: typeof value === "number" ? String(value) : value }) };
    let children: any[] | undefined;
    if (field === "children") {
      if (kind !== "container") err(`${here}: khối này không chứa khối con; điền chữ vào attrs: ${attrNames(registry, type)}`);
      if (!Array.isArray(o.children)) err(`${here}.children: cần danh sách khối con của khối chứa`);
      // Chữ trần trong khối chỉ nhận một loại con: chữ của chính loại con đó
      const only = role === "tableRow" ? "tableCell" : role === "columns" || role === "table" ? undefined : ONLY_CHILD[role];
      children = only ? o.children.map((x: any) => typeof x === "string" && !store.block(x) || typeof x === "number" ? single(x, only, only === "tab" || only === "details") : x) : o.children;
      // Bảng dựng bằng từng ô: dòng đầu là hàng tiêu đề như khi gửi rows, trừ khi nói rõ là không
      const top = role === "table" && o.header !== false && o.children.length > 1 ? o.children[0] : null;
      if (top && Array.isArray(top.children) && top.children.every((c: any) => isObjLike(c) && typeName(c.type, "tableRow") === "tableCell"))
        children = [{ ...top, children: top.children.map((c: any) => ({ ...c, type: "tableHeader" })) }, ...o.children.slice(1)];
      if (role === "table") used.add("header");
    } else if (role === "columns" && (field === "columns" || !field)) {
      if (Array.isArray(o.columns)) children = o.columns.map((x: any) => isObjLike(x) && x.type === "column" ? x : { type: "column", children: Array.isArray(x) ? x : [x] });
      else {
        const count = o.count ?? o.columns ?? attrs.columns ?? (widthValues(o.widths)?.length ?? 2);
        if (!Number.isInteger(Number(count)) || Number(count) < 1 || Number(count) > 6) err(`${here}: cần số cột từ 1 đến 6`);
        children = Array.from({ length: Number(count) }, () => ({ type: "column" }));
        used.add("count");
        delete attrs.columns;
      }
    } else if ((role === "tabs" && field === "tabs") || (role === "accordion" && field === "items")) {
      if (!Array.isArray(o[field])) err(`${here}.${field}: cần danh sách`);
      children = o[field].map((x: any) => single(x, role === "tabs" ? "tab" : "details", true));
    } else if ((role === "bulletList" || role === "orderedList") && (!field || field === "items")) {
      if (field && !Array.isArray(o.items)) err(`${here}.items: cần danh sách`);
      const items = o.items ?? (text ? text.split(/\n+/).map((x) => x.replace(/^\s*([-*•]|\d+[.)])\s*/, "")).filter(Boolean) : [""]);
      children = items.map((x: any) => single(x, "listItem"));
      if (!field && text !== undefined) used.add("text");
    } else if (role === "table" && (!field || field === "rows")) {
      if (field && !Array.isArray(o.rows)) err(`${here}.rows: cần danh sách`);
      const rows: unknown[][] = (o.rows ?? [["", ""], ["", ""]]).map((r: unknown) => Array.isArray(r) ? r : [r]);
      const width = Math.max(...rows.map((r) => r.length));
      const header = o.header !== false && rows.length > 1;
      used.add("header");
      children = rows.map((r, ri) => ({ type: "tableRow", children: Array.from({ length: width }, (_, ci) =>
        single(r[ci] ?? "", header && ri === 0 ? "tableHeader" : "tableCell")) }));
    } else if (role === "buttons" && (!field || field === "buttons" || field === "items")) {
      if (field && !Array.isArray(o[field])) err(`${here}.${field}: cần danh sách`);
      children = (field ? o[field] : [{ text: text ?? "", href: o.href }]).map((x: any) => single(x, "button"));
      if (!field) { used.add("text"); used.add("href"); }
    } else if (!field && kind === "container" && text !== undefined) {
      children = text.split(/\n{2,}/).map((x) => ({ type: "paragraph", text: x }));
      used.add("text");
    }
    if (field && children !== undefined) used.add(field);
    if (field && children === undefined) err(`${here}.${field}: khối này không nhận trường đó`);
    if (children && field && !children.length && (text?.trim() || ruleOf(type)?.removeWhenEmpty || field !== "children"))
      err(`${here}.${field}: khối chứa rỗng`);
    if (kind === "text" && text !== undefined) used.add("text");
    if (kind === "atom" && text !== undefined) {
      const key = mainTextKey(registry, type);
      if (key && attrs[key] === undefined) { attrs[key] = text; used.add("text"); }
    }
    if (role === "column" && attrs.width != null) attrs.width = columnWidth(attrs.width) ?? err(`${here}.attrs.width: cần phần trăm từ 0 đến 100`);
    if (role === "columns" && field === "children" && o.widths !== undefined && children?.length) {
      const isType = (child: unknown, want: string) => {
        if (typeof child !== "object" || child === null || !("type" in child)) return false;
        const name = fold(str(child.type));
        return name === want || !!name && typeName(child.type, role) === registry.typeFor(want);
      };
      const explicit = children.filter((child) => isType(child, "column")).length;
      if (explicit !== children.length) {
        const count = widthValues(o.widths)?.length ?? 0;
        if (count < 1 || count > 6) err(say(
          `${here}.widths: cần từ 1 đến 6 tỉ lệ dương.`,
          `${here}.widths: provide 1 to 6 positive ratios.`), "invalid_value");
        const groups: unknown[][] = [];
        if (!explicit) {
          let group: unknown[] = [];
          for (const child of children) {
            if (group.length === 0) groups.push(group);
            group.push(child);
            if (count !== 1 && (children.length === count || !isType(child, "heading"))) group = [];
          }
        }
        if (groups.length !== count) err(say(
          `${here}.widths: không xác định được cách chia khối con thành ${count} cột. Hãy gửi đúng ${count} khối column, mỗi cột có children riêng.`,
          `${here}.widths: cannot group the children into ${count} columns. Send exactly ${count} explicit column blocks with their own children.`), "invalid_value");
        children = groups.map((group) => ({ type: "column", children: group }));
      }
    }
    let kids = children?.map((child, i) => {
      const parsed = spec(child, warnings, `${here}.children[${i}]`, role, inserting);
      // Nút đứng riêng được bọc bằng vỏ của chính loại khối, giống thao tác chèn trên canvas.
      if (parsed.type && registry.roleOf(parsed.type) === "button" && !canContain(type, parsed.type) && canContain(type, "buttons"))
        return { type: "buttons", children: [parsed] };
      return parsed;
    });
    if (role === "columns" && o.widths !== undefined) {
      const count = kids?.length ?? 0;
      const ratios = widthValues(o.widths);
      const mismatch = inserting && count > 0 && ratios !== undefined && ratios.length !== count;
      if (mismatch) warnings.push(say(
        `${here}.widths: có ${ratios.length} tỉ lệ cho ${count} cột. Đã chèn các cột bằng nhau. Nếu cần tỉ lệ khác, dùng block.set widths với đúng ${count} số.`,
        `${here}.widths: got ${ratios.length} ratios for ${count} columns. Inserted equal columns. If needed, use block.set widths with exactly ${count} numbers.`));
      const widths = widthsOf(mismatch ? Array.from({ length: count }, () => 1) : ratios, count);
      if (widths.some((width) => columnWidth(width) === undefined)) err(`${here}.widths: mỗi cột cần từ 1% đến 100%`);
      kids = kids!.map((child, i) => {
        if (!child.type || registry.roleOf(child.type) !== "column") return err(`${here}.widths: chỉ đặt bề rộng cho column mới`);
        if (child.attrs?.width !== undefined) warnings.push(`${here}.children[${i}].attrs.width: bị widths ghi đè`);
        return { ...child, attrs: { ...child.attrs, width: widths[i] } };
      });
      used.add("widths");
    }
    if (path === "") for (const key of ["label", "because", "requiresAliases"]) used.add(key); // lời dẫn của lệnh, không phải nội dung
    for (const key of Object.keys(o)) if (!used.has(key) && o[key] !== undefined) {
      // Có chữ mà không biết đặt vào đâu: dừng cả lệnh, không chèn khối thiếu nội dung rồi coi như xong
      if ((typeof o[key] === "object" || ["text", "content", "html", "markdown"].includes(key)) && hasWords(o[key]))
        err(`${here}.${key}: chưa đặt được nội dung này nên chưa chèn gì; ${kind === "container" ? `dùng ${childKeys.join(" hoặc ")}` : kind === "text" ? "dùng text" : `điền vào attrs: ${attrNames(registry, type)}`}`);
      warnings.push(`${here}.${key}: trường không dùng được`);
    }
    return { type, attrs, ...(kind === "text" && text !== undefined ? { text } : {}), ...(kids ? { children: kids } : {}) };
  };

  /** Thẻ thông tin còn trong tài liệu, viết bằng chữ. */
  const tokensIn = (nodes: BNode[]): string[] => flatten(nodes).flatMap((b) => (b.inline ?? []).filter((n) => registry.isToken(n.type)).map((n) => inlineNodeText(n)));
  /** Viết lại chữ mà rơi mất thẻ thông tin (mã đơn, tên khách…): báo để AI thêm lại hoặc nói cho người dùng. */
  const keepTokens = (run: () => CommandApplied): CommandApplied => {
    const all = () => tokensIn(store.getState().docs[store.activeDocId].blocks);
    const before = all(), r = run(), after = new Set(all());
    const lost = [...new Set(before)].filter((token) => !after.has(token));
    return lost.length ? { ...r, warnings: [...(r.warnings ?? []), say(
      `nội dung mới không còn thẻ ${lost.join(", ")}; nếu người dùng không nhờ bỏ thì viết lại kèm đúng thẻ đó`,
      `the new text no longer has ${lost.join(", ")}; unless the user asked to drop it, write it again with that exact tag`)] } : r;
  };

  // ---------------- chữ
  const setInline = (b: BNode, inline: RichNode[], label: string, i: number, key = "text") => {
    const loc = k.editable(b.id, false);
    store.commit(loc.docId, mapBlock(store.getState().docs[loc.docId].blocks, b.id, (x) => ({ ...x, inline })), { structural: false, select: undefined });
    k.attrsChange(b.id, b, [key], label, i);
  };
  /** Khối chữ đầu tiên bên trong (ô bảng, mục danh sách, cột…): chỗ chữ của khối chứa. */
  const firstText = (b: BNode): BNode | null => {
    if (kindOf(b.type) === "text") return b;
    for (const c of b.content ?? []) { const t = firstText(c); if (t) return t; }
    return null;
  };
  const writeText = (b: BNode, text: string, label: string, i: number): string => {
    if (kindOf(b.type) === "text") { setInline(b, readInline(registry, text, err), label, i); return b.id; }
    const key = kindOf(b.type) === "atom" ? mainTextKey(registry, b.type) : undefined;
    if (key) { k.ops.set({ id: b.id, attrs: { [key]: text } }, i, label); return b.id; }
    const t = firstText(b);
    if (t) return writeText(t, text, label, i);
    if (kindOf(b.type) === "container") { const r = k.ops.insert({ parent: b.id, index: 0, block: { type: "paragraph", text } }, i, label); return r.ids[0]; }
    return err("khối này không có chữ để sửa");
  };

  const textSpans = (doc: ProseMirrorNode, find: string, range: any, all: boolean, ignoreCase = false): Array<[number, number]> => {
    // Thẻ thông tin trong cụm cần tìm: so như một ký tự, rồi đối chiếu đúng thẻ đó
    const tokens: RichNode[] = [];
    find = registry.tokenText(find).map((n) => n.type === "text" ? n.text ?? "" : (tokens.push(n), "\ufffc")).join("");
    const sameTokens = (from: number, to: number) => {
      let at = 0;
      doc.nodesBetween(from, to, (node) => {
        if (node.type.name !== "inlineAtom") return;
        const want = tokens[at], got = node.attrs.json as RichNode | null;
        if (want && got?.type === want.type && Object.entries(want.attrs ?? {}).every(([key, value]) => got.attrs?.[key] === value)) at++;
        else at = NaN;
      });
      return at === tokens.length;
    };
    const text = doc.textBetween(0, doc.content.size, "", node => node.type.name === "hardBreak" ? "\n" : "\ufffc");
    const equal = (part: string) => ignoreCase ? part.toLowerCase() === find.toLowerCase() : part === find;
    if (range !== undefined) {
      const { from, to } = range ?? {};
      if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to <= from) err("phạm vi chữ không hợp lệ");
      if (to <= text.length && (!find || equal(text.slice(from, to)) && (!tokens.length || sameTokens(from, to)))) return [[from, to]];
      if (!find) err("đoạn chữ nằm ngoài khối");
    } else if (!find) return [[0, text.length]];

    const spans: Array<[number, number]> = [];
    for (let at = 0; at + find.length <= text.length;) {
      if (!ignoreCase) at = text.indexOf(find, at);
      if (at < 0) break;
      if ((!ignoreCase || equal(text.slice(at, at + find.length))) && (!tokens.length || sameTokens(at, at + find.length))) {
        spans.push([at, at + find.length]);
        if (range === undefined && !all) break;
        at += range === undefined ? find.length : 1;
      } else at++;
    }
    if (range === undefined || !spans.length) return spans;
    return [spans.reduce((best, span) => Math.abs(span[0] - range.from) < Math.abs(best[0] - range.from) ? span : best)];
  };
  const replaceIn = (inline: RichNode[], find: string, by: string, all: boolean, range: unknown): { inline: RichNode[]; count: number } => {
    const doc = inlineToDoc(inline);
    const spans = textSpans(doc, find, range, all, range === undefined);
    const tr = new Transform(doc);
    // Cùng cách viết với text.set (**đậm**, ~~gạch~~, [chữ](link)); định dạng sẵn có của chỗ được thay vẫn giữ
    const words = by ? inlineToDoc(readInline(registry, by, err)).content : undefined;
    const literal = !words || words.content.every((node) => node.isText && !node.marks.length);
    for (const [from, to] of spans.reverse()) {
      const kept = doc.nodeAt(from)?.marks ?? [];
      if (!by) tr.delete(from, to);
      else if (literal) tr.replaceWith(from, to, doc.type.schema.text(by, kept));
      else tr.replaceWith(from, to, words!.content.map((node) => node.mark(node.marks.reduce((all, m) => m.addToSet(all), kept))));
    }
    return { inline: docToInline(tr.doc), count: spans.length };
  };

  // ---------------- bảng
  const tableOf = (o: any): BNode => {
    const id = o.table ?? o.id;
    const loc = k.docOf(typeof id === "string" && id ? id : err("thiếu id bảng"));
    if (loc.block.type === "table") return loc.block;
    for (const a of [...loc.ancestors].reverse()) { const b = store.block(a); if (b?.type === "table") return b; }
    return err("khối này không phải bảng");
  };
  const fresh = (id: string) => store.block(id) ?? err("bảng đã bị xoá");
  const cellText = (c: BNode) => textOfBlock(c);
  /** Dòng (đếm từ 1 như người nhìn, "last", "header", id dòng) → chỉ số từ 0. */
  const rowIndex = (t: BNode, v: unknown, def: number): number => {
    const rows = t.content ?? [];
    if (v === undefined || v === null || v === "") return def;
    if (v === "last" || v === "end" || v === "cuối") return rows.length - 1;
    if (v === "header" || v === "first" || v === "đầu") return 0;
    if (typeof v === "string" && rows.some((r) => r.id === v)) return rows.findIndex((r) => r.id === v);
    const n = Number(v);
    if (Number.isInteger(n)) { if (n < 0 || n > rows.length) err(`bảng có ${rows.length} dòng, không có dòng ${n}`); return n - 1; }
    const f = fold(str(v));
    const hit = rows.findIndex((r) => fold(cellText(r.content?.[0] ?? r)) === f || fold(textOfBlock(r)).includes(f));
    return hit >= 0 ? hit : err(`không thấy dòng “${str(v)}”`);
  };
  const colIndex = (t: BNode, v: unknown, def: number): number => {
    const { cols } = tableSize(t);
    if (v === undefined || v === null || v === "") return def;
    if (v === "last" || v === "end") return cols - 1;
    const n = Number(v);
    if (Number.isInteger(n)) { if (n < 0 || n > cols) err(`bảng có ${cols} cột, không có cột ${n}`); return n - 1; }
    const head = (t.content?.[0]?.content ?? []).map(cellText);
    const f = fold(str(v));
    const hit = head.findIndex((h) => fold(h) === f);
    const loose = hit >= 0 ? hit : head.findIndex((h) => f.length > 1 && fold(h).includes(f));
    if (loose >= 0) return loose;
    // AI gửi chữ của một ô ("Bạc xỉu", "30.000 ₫") thay cho tiêu đề cột: dùng cột chứa ô đó nếu chỉ có một cột như vậy
    const byCell = new Set((t.content ?? []).flatMap((_, r) => Array.from({ length: cols }, (_, c) => c)
      .filter((c) => { const x = cellAt(t, r, c); return !!x && x.col === c && fold(cellText(x.node)) === f; })));
    return byCell.size === 1 ? [...byCell][0] : err(`không thấy cột “${str(v)}” (cột: ${head.join(" | ")})`);
  };
  /** Chữ thật của khối để AI sửa lại lệnh: đoạn dài thì đủ cả đầu lẫn cuối, vì "thêm vào cuối" cần đúng chữ cuối. */
  const seen = (text: string) => text.length <= 340 ? `chữ đang có: “${text}”` : `chữ đang có, đầu: “${text.slice(0, 160)}”, cuối: “${text.slice(-160)}”`;
  /** Ô nêu đích danh: "cells":[{row,column}] hoặc id ô. Cách chỉ chỗ lạ thì báo lỗi, không hiểu ngầm là cả bảng. */
  const pickedCells = (t: BNode, o: any): Set<string> | null => {
    const odd = ["where", "only", "at", "find", "text", "range", "match"].find((key) => o[key] !== undefined);
    if (odd) err(`chưa đổi gì: lệnh này không nhận "${odd}"; chỉ chỗ bằng "rows", "columns" hoặc "cells":[{"row","column"}]`, "invalid_value");
    const list = o.cells ?? (o.cell === undefined ? undefined : [o.cell]);
    if (list === undefined) return null;
    if (!Array.isArray(list) || !list.length) err("danh sách ô không hợp lệ", "invalid_value");
    return new Set<string>(list.map((c: unknown): string => typeof c === "string" ? c : isObjLike(c)
      ? cellAt(t, rowIndex(t, (c as any).row, -1), colIndex(t, (c as any).column ?? (c as any).col, -1))?.node.id ?? err("không có ô này")
      : err("danh sách ô không hợp lệ", "invalid_value")));
  };
  const tableEdit = (o: any, i: number, label: string, run: (t: BNode, docId: string) => string | void): CommandApplied => {
    const t = tableOf(o);
    const loc = k.editable(t.id, true);
    const note = run(t, loc.docId) ?? undefined;
    k.attrsChange(t.id, t, ["content"], label, i);
    return { ids: [t.id], kind: "attrs", keys: ["content"], tab: "settings", note };
  };
  const selectedCells = (t: BNode, o: any) => {
    const r = rowIndex(t, o.row, -1), c = colIndex(t, o.column, -1);
    const start = cellAt(t, r, c) ?? err("thiếu ô đầu vùng");
    const end = cellAt(t, rowIndex(t, o.endRow, r), colIndex(t, o.endColumn, c)) ?? err("không có ô cuối vùng");
    const rect = cellRect(t, start.node.id, end.node.id) ?? err("không xác định được vùng ô");
    return { rect, cells: cellsInRect(t, rect) };
  };
  const fill = (cells: BNode[], texts: unknown[]): string[] => {
    const notes: string[] = [];
    if (!cells.length) return notes;
    const t = fresh(cells[0] ? (store.locate(cells[0].id)?.ancestors.find((a) => store.block(a)?.type === "table") ?? "") : "");
    let blocks = store.getState().docs[store.locate(t.id)!.docId].blocks;
    cells.forEach((cell, n) => {
      if (n >= texts.length) return;
      const p = (store.block(cell.id)?.content ?? [])[0];
      const inline = readInline(registry, str(texts[n]).trim(), err);
      blocks = p && kindOf(p.type) === "text" ? mapBlock(blocks, p.id, (x) => ({ ...x, inline }))
        : mapBlock(blocks, cell.id, (x) => ({ ...x, content: [makeBlock("paragraph", {}, inline), ...(x.content ?? [])] }));
    });
    store.commit(store.locate(t.id)!.docId, blocks, { structural: false, select: undefined });
    if (texts.length > cells.length) notes.push(`bỏ ${texts.length - cells.length} ô thừa (bảng có ${cells.length} cột)`);
    if (texts.length && texts.length < cells.length) notes.push(`${cells.length - texts.length} ô để trống`);
    return notes;
  };
  const rowLine = (t: BNode, r: number) => (t.content?.[r]?.content ?? []).map(cellText).join(" | ");

  // ---------------- danh sách
  const listOf = (o: any): BNode => {
    const id = o.list ?? o.id;
    const loc = k.docOf(typeof id === "string" && id ? id : err("thiếu id danh sách"));
    if (["bulletList", "orderedList", "iconList"].includes(loc.block.type)) return loc.block;
    for (const a of [...loc.ancestors].reverse()) { const b = store.block(a); if (b && ["bulletList", "orderedList"].includes(b.type)) return b; }
    return err("khối này không phải danh sách");
  };
  const subList = (item: BNode) => (item.content ?? []).find((c) => c.type === "bulletList" || c.type === "orderedList");
  /** Mục: số (1-based), "2.1" (mục con), "last", id mục, hoặc chữ của mục. Trả mục + danh sách chứa + vị trí. */
  const itemOf = (list: BNode, v0: unknown): { item: BNode; list: BNode; index: number } => {
    // 2.1 gửi dạng số → "2.1" (mục con)
    const v = typeof v0 === "number" && !Number.isInteger(v0) ? String(v0) : v0;
    if (typeof v === "string" && /^\d+(\.\d+)+$/.test(v)) {
      const path = v.split(".").map(Number);
      let cur = list;
      for (let d = 0; d < path.length; d++) {
        const idx = path[d] - 1;
        const item = cur.content?.[idx];
        if (!item) err(`danh sách không có mục ${v}`);
        if (d === path.length - 1) return { item: item!, list: cur, index: idx };
        cur = subList(item!) ?? err(`mục ${path.slice(0, d + 1).join(".")} không có mục con`);
      }
    }
    const items = list.content ?? [];
    if (v === "last" || v === "end") { if (!items.length) err("danh sách trống"); return { item: items[items.length - 1], list, index: items.length - 1 }; }
    if (typeof v === "string") {
      const loc = store.locate(v);
      if (loc?.block.type === "listItem" && loc.parent) return { item: loc.block, list: loc.parent, index: loc.index };
    }
    const n = Number(v);
    if (Number.isInteger(n)) { if (n < 1 || n > items.length) err(`danh sách có ${items.length} mục, không có mục ${n}`); return { item: items[n - 1], list, index: n - 1 }; }
    // Theo chữ: mục đúng chữ (kể cả mục con), rồi mục có chứa chữ đó
    const f = fold(str(v));
    const own = (x: BNode) => fold(textOfBlock({ ...x, content: (x.content ?? []).filter((c) => c.type !== "bulletList" && c.type !== "orderedList") }));
    const find = (l: BNode, test: (x: BNode) => boolean): { item: BNode; list: BNode; index: number } | null => {
      for (const [index, x] of (l.content ?? []).entries()) {
        if (test(x)) return { item: x, list: l, index };
        const sub = subList(x);
        const deep = sub && find(sub, test);
        if (deep) return deep;
      }
      return null;
    };
    // Mô hình hay ghi kèm số thứ tự của dàn bài ("1.2. Thạch", "2) Trà"): bỏ số ở đầu rồi tìm theo chữ
    const bare = fold(str(v).replace(/^\s*(\d+(?:\.\d+)*)[.)]?\s+/, ""));
    return find(list, (x) => own(x) === f) ?? (bare !== f && bare ? find(list, (x) => own(x) === bare) : null)
      ?? (f.length > 2 ? find(list, (x) => own(x).includes(f)) : null) ?? (bare.length > 2 && bare !== f ? find(list, (x) => own(x).includes(bare)) : null)
      ?? err(`không thấy mục “${str(v)}”`);
  };
  const listRoot = (id: string) => { const loc = k.docOf(id); const top = [...loc.ancestors, id].map((a) => store.block(a)).find((b) => b && (b.type === "bulletList" || b.type === "orderedList")); return top ?? loc.block; };
  const say = (vi: string, en: string) => k.lang === "en" ? en : vi;
  const iconItems = (b: BNode): Array<Record<string, unknown>> => (Array.isArray(b.attrs.items) ? b.attrs.items as Array<Record<string, unknown>> : []);

  // ---------------- ô điều khiển
  type Slot = "style" | "hover" | "active";
  interface Loc { attr?: string; part?: string; slot: Slot; path: string }
  const parseLoc = (x: string): Loc => {
    const [kind, ...rest] = x.split(":");
    if (kind === "attr") return { attr: rest[0], slot: "style", path: rest[0] };
    const path = rest[rest.length - 1];
    const slot = path.startsWith("hover.") && path !== "hover.lift" ? "hover" : kind === "part" && path.startsWith("active.") ? "active" : "style";
    return { ...(kind === "part" ? { part: rest[0] } : {}), slot, path: slot === "style" ? path : path.slice(slot.length + 1) };
  };
  const locKey = (l: Loc) => (l.attr ? `attr:${l.attr}` : `${l.part ? `part:${l.part}` : "style"}:${l.slot === "style" ? "" : `${l.slot}.`}${l.path}`);
  /** Kiểu của phần này cũng là kiểu của cả khối (nút, khung ảnh…). */
  const coversBlock = (type: string, l: Loc) => !l.part || !!homeOf(type, locKey(l))?.some((x) => x.startsWith("style:") && !x.startsWith("style:_"));
  const homeOf = (type: string, key: string) => (HOMES[type] ?? []).find((g) => g.includes(key));
  const deviceKeys = (v: unknown) => isObjLike(v) && Object.keys(v as object).length > 0 && Object.keys(v as object).every((d) => d === "base" || d === "tablet" || d === "mobile");

  /** Đối tượng kiểu dáng (của khối, hoặc của một phần + trạng thái) và cách ghi lại vào attrs. */
  const styleOwner = (attrs: Record<string, unknown>, l: Loc) => {
    const style = (l.part ? (attrs.parts as any)?.[l.part]?.[l.slot] : attrs.style) as Record<string, unknown> | undefined;
    const root = !l.part && l.slot === "hover" ? `hover.${l.path}` : l.path;
    const put = (next: Record<string, unknown> | undefined) => {
      const value = next && Object.keys(next).length ? next : undefined;
      if (!l.part) return { ...attrs, style: value };
      const parts = pathSet(attrs.parts, `${l.part}.${l.slot}`, value);
      return { ...attrs, parts };
    };
    return { style: isObjLike(style) ? style! : {}, root, put };
  };
  const readLoc = (attrs: Record<string, unknown>, l: Loc): unknown => {
    if (l.attr) return attrs[l.attr];
    const o = styleOwner(attrs, l);
    return pathGet(o.style, o.root);
  };
  const clearLoc = (attrs: Record<string, unknown>, l: Loc): Record<string, unknown> => {
    if (readLoc(attrs, l) === undefined) return attrs;
    if (l.attr) return { ...attrs, [l.attr]: undefined };
    const o = styleOwner(attrs, l);
    return o.put(pathSet(o.style, o.root, undefined));
  };

  /** Ghi một giá trị (đã chuẩn hoá) vào kiểu dáng theo khổ; trả attrs mới + cảnh báo. */
  const writeStyle = (attrs: Record<string, unknown>, l: Loc, value: unknown, device: string, label: string, warns: string[], ownDevices?: Set<string>) => {
    const o = styleOwner(attrs, l);
    const current = pathGet(o.style, o.root);
    let base = o.style as Record<string, unknown>;
    if (value !== undefined) for (const [re, path, def] of COMPANIONS) {
      const m = re.exec(l.path);
      if (!m) continue;
      const want = path.replace("$1", m[1] ?? "");
      if (pathGet(base, want) === undefined) base = pathSet(base, want, def) ?? {};
    }
    // Giá trị chuẩn hoá theo đúng quy tắc website (màu, cỡ, khoảng số); không qua được → báo sai, không ghi
    let clean = value;
    if (value !== undefined) {
      const probe = normalizeStyle(pathSet(base, o.root, value) as never);
      clean = pathGet(probe ?? {}, o.root);
      if (deviceKeys(clean) && Object.keys(clean as object).join() === "base") clean = (clean as any).base;
      else if (deviceKeys(clean)) clean = (clean as any).base;
      const dropped = clean === undefined && JSON.stringify(normalizeStyle(pathSet(base, o.root, undefined) as never)) === JSON.stringify(probe);
      if (dropped && !/^(motion\.(duration|durationMs|ease|delay|staggerStep)|transform\.origin)$/.test(l.path)) err(`${label}: giá trị không hợp lệ`, "invalid_value");
      if (clean === undefined && !dropped) clean = value;
    }
    let next: unknown = clean;
    if (device === "tablet" || device === "mobile") next = withDevice(current as never, device as Device, clean as never);
    // Cùng lượt đã đặt riêng cho khổ này rồi mới đặt giá trị chung ("điện thoại 18, còn lại 16"): giữ giá trị riêng
    else if (device === "all" && clean !== undefined && deviceKeys(current) && ownDevices?.size) {
      const kept = Object.fromEntries(Object.entries(current as object).filter(([d]) => ownDevices.has(d)));
      if (Object.keys(kept).length) next = { base: clean, ...kept };
    }
    else if (device === "desktop") {
      const map: Record<string, unknown> = deviceKeys(current) ? { ...(current as object) } : current === undefined ? {} : { base: current };
      const keep = map.base ?? (l.slot === "style" ? NEUTRAL[l.path] : undefined);
      if (clean === undefined) delete map.base; else map.base = clean;
      for (const d of ["tablet", "mobile"]) if (map[d] === undefined) {
        if (keep !== undefined) map[d] = keep; else warns.push(`${DEVICE_VI[d]} cũng nhận giá trị này (chưa có giá trị riêng để giữ)`);
      }
      next = Object.keys(map).length === 1 && "base" in map ? map.base : Object.keys(map).length ? map : undefined;
    }
    let style = pathSet(base, o.root, next) ?? {};
    // Đặt về mặc định mà phần còn lại không còn nghĩa (thiếu mục bắt buộc): bỏ cả nhóm
    const top = o.root.split(".")[0];
    if (value === undefined && top !== o.root && style[top] !== undefined && normalizeStyle(style as never)?.[top as "layout"] === undefined) style = pathSet(style, top, undefined) ?? {};
    return o.put(style);
  };

  /** Gỡ màu chữ riêng ở bên trong (chữ tô màu, khối con có màu riêng) để màu đặt cho cả khối hiện ra. */
  const uncover = (b: BNode): BNode => {
    let changed = false;
    const inline = b.inline?.map((n) => {
      if (!n.marks?.some((m) => m.type === "textStyle" && m.attrs?.color)) return n;
      changed = true;
      const marks = n.marks.map((m) => {
        if (m.type !== "textStyle") return m;
        const { color, ...rest } = m.attrs ?? {};
        return Object.values(rest).some(Boolean) ? { ...m, attrs: rest } : null;
      }).filter(Boolean) as NonNullable<RichNode["marks"]>;
      return { ...n, marks: marks.length ? marks : undefined };
    });
    const content = b.content?.map((c) => {
      // Thẻ có nền riêng thì chữ của nó hợp với nền đó, không theo màu chữ của khối ngoài
      const style = c.attrs.style as any;
      if (style?.color?.background || style?.gradient || (c.attrs.parts as any)?.box?.style?.color?.background) return c;
      let child = uncover(c);
      let attrs = child.attrs as Record<string, unknown>;
      for (const path of ["color.text", "textGradient"]) attrs = clearLoc(attrs, { slot: "style", path });
      for (const key of ["quoteColor", "buttonColor"]) if (attrs[key] !== undefined) attrs = { ...attrs, [key]: undefined };
      if (Array.isArray(attrs.items) && (attrs.items as any[]).some((x) => x?.textColor)) attrs = { ...attrs, items: (attrs.items as any[]).map(({ textColor, ...x }) => x) };
      if (attrs !== child.attrs) child = { ...child, attrs };
      if (child !== c) changed = true;
      return child;
    });
    return changed ? { ...b, ...(inline ? { inline } : {}), ...(content ? { content } : {}) } : b;
  };

  const COUNTERPART: Record<string, string> = { "color.text": "textGradient", textGradient: "color.text", "color.background": "gradient", gradient: "color.background" };
  const SHADOW_RULE = (hover: boolean) => new RegExp(`\\n?/\\*ecx-shadow${hover ? "-hover" : ""}\\*/[^{]*\\{[^}]*\\}`, "g");
  /** CSS riêng của khối nút phải trúng nút (thẻ a), không trúng khung bọc: `selector…` → `selector:is(a)…, selector a…`. */
  const aimAtButton = (css: string) => {
    const src = css.includes("{") ? css : `selector{${css}}`;
    return src.replace(/(^|[{}])([^{}]*)\{/g, (all, lead: string, head: string) => {
      if (head.trim().startsWith("@") || !/(^|,)\s*selector(?![\w-])/.test(head)) return all;
      const list = head.split(",").flatMap((x) => {
        const sel = x.trim();
        const tail = /^selector(?![\w-])(.*)$/.exec(sel)?.[1];
        return tail === undefined || tail.startsWith(":is(a)") || /^\s+a(?![\w-])/.test(tail) || /^\s/.test(tail) ? [sel] : [`selector:is(a)${tail}`, `selector a${tail}`];
      });
      return `${lead}${/\s$/.test(lead) ? "" : ""}${list.join(", ")}{`;
    });
  };

  const commitBlock = (next: BNode, structural: boolean) => {
    const loc = k.editable(next.id, structural);
    store.commit(loc.docId, mapBlock(store.getState().docs[loc.docId].blocks, next.id, () => next), { structural: structural ? undefined : false, select: undefined });
  };

  /** Khổ đã đặt riêng trong lượt này, theo khối + chỗ lưu. */
  const deviceSets = new Map<string, Set<string>>();
  /** Ghi một thuộc tính nhìn thấy: đúng chỗ lưu, gỡ chỗ che, trả ghi chú. */
  const apply = (b: BNode, l: Loc, value: unknown, device: string, label: string, i: number, tab: "settings" | "style" | "advanced", note: string): CommandApplied => {
    const before = b;
    k.editable(b.id, true);
    const warns: string[] = [];
    let attrs = b.attrs as Record<string, unknown>;
    const gone: string[] = [];
    const group = homeOf(b.type, locKey(l));
    const drop = (x: Loc, why?: string) => { if (readLoc(attrs, x) !== undefined) { attrs = clearLoc(attrs, x); if (why && !gone.includes(why)) gone.push(why); } };
    if (l.attr) attrs = { ...attrs, [l.attr]: value };
    else {
      const place = `${b.id}|${locKey(l)}`;
      if (device === "tablet" || device === "mobile") deviceSets.set(place, (deviceSets.get(place) ?? new Set()).add(device));
      attrs = writeStyle(attrs, l, value, device, label, warns, deviceSets.get(place));
    }
    // Các chỗ lưu khác của cùng một thứ: xoá để không che nhau (đặt về mặc định = xoá hết)
    for (const x of group ?? []) if (x !== locKey(l)) drop(parseLoc(x));
    let next: BNode = { ...b, attrs };
    const path = l.attr && group ? parseLoc(group.find((x) => x.startsWith("style:")) ?? group.find((x) => x.startsWith("part:")) ?? group[0]).path : l.path;
    if (value !== undefined && l.slot === "style") {
      if (path === "color.text") for (const key of COVERED_BY[b.type]?.["color.text"] ?? []) drop({ attr: key, slot: "style", path: key }, "ô màu riêng");
      else for (const key of COVERED_BY[b.type]?.[path] ?? []) drop({ attr: key, slot: "style", path: key }, "ô riêng");
      const other = COUNTERPART[path];
      if (other) {
        const why = other === "textGradient" ? "chữ chuyển màu" : other === "gradient" ? "nền chuyển màu" : "màu đặt trước đó";
        const clashes = homeOf(b.type, `style:${other}`) ?? [`style:${other}`];
        // A fill on one part (the icon) does not touch the fill of the whole block; gradient text on the block does cover the text of every part
        if (coversBlock(b.type, l) || other === "textGradient") for (const x of clashes) if (!x.startsWith("attr:") || other === "color.text" || other === "color.background") drop(parseLoc(x), why);
        if (l.part) drop({ part: l.part, slot: "style", path: other }, why);
        // Thiết bị riêng: gỡ cả hai bản để khổ nào cũng thấy đúng
      }
      next = { ...next, attrs };
      const wholeBlock = coversBlock(b.type, l);
      if ((path === "color.text" || path === "textGradient") && wholeBlock && device === "all") {
        const bare = uncover(next);
        if (bare !== next) { next = bare; gone.push("màu riêng của chữ bên trong"); }
      }
    } else next = { ...next, attrs };
    next = { ...next, attrs: Object.fromEntries(Object.entries(next.attrs).filter(([, v]) => v !== undefined)) };
    commitBlock(next, next.content !== before.content ? true : false);
    const keys = l.attr ? [l.attr] : l.part ? ["parts"] : ["style", l.slot === "hover" ? `hover.${l.path}` : l.path];
    k.attrsChange(b.id, before, next.content !== before.content ? [...keys, "content"] : next.inline !== before.inline ? [...keys, "text"] : keys, label, i);
    return { ids: [b.id], kind: "attrs", keys, tab, note: `${note}${gone.length ? `; đã gỡ ${gone.join(", ")} đang che` : ""}`, ...(warns.length ? { warnings: warns } : {}) };
  };

  const setControl = (b: BNode, o: any, i: number, label: string, only?: "style"): CommandApplied => {
    let name = str(o.control ?? o.key ?? o.field).trim();
    if (!name) err("thiếu tên ô (control)");
    // Đảo thứ tự tên ô ("background.color"): khối không có ô nền theo khổ thì vẫn là màu nền
    if (/^background\.?color$/i.test(name) && !aiControls(registry, b.type, k.lang).some((c) => c.key === "background.color")) name = "color.background";
    const colorPath = colorAttrPath(b.type, name, registry);
    if (colorPath) name = colorPath;
    // Dàn bài ghi ô hover là "Màu nền (hover)": tên có "(hover)" / "(khi rê chuột)" cũng là ô hover
    let state = /re chuot|hover/.test(fold(str(o.state))) || /\((hover|khi rê chuột|rê chuột)\)/i.test(name) ? "hover" : undefined;
    let list = aiControls(registry, b.type, k.lang).filter((c) => !only || c.target === only);
    // Chỉ đặt ô mà bảng thiết lập có. Vỏ khối không có ô này nhưng một phần của khối có (nền của Nút) → đúng phần đó, không tô cả vỏ
    if (colorPath && !list.some((c) => c.target === "style" && c.path === colorPath)) {
      const inside = aiControls(registry, b.type, k.lang).filter((c) => c.target === "part" && c.path === colorPath && c.state === state);
      if (inside.length === 1) { list = inside; name = inside[0].key; }
    }
    if (name === "hover.lift") state = undefined;
    else if (name.startsWith("hover.")) { name = name.slice(6); state = "hover"; }
    const part = str(o.part);
    if (part) {
      list = list.filter((c) => c.part === part);
      if (!list.length) err(`khối này không có phần “${part}”`, "unsupported_field");
      name = list.find((c) => c.path === name && (state ? c.state === state : !c.state))?.key ?? name;
    }
    const found = findControl(list, name, state);
    if (!only && !part && name !== "color.text" && (isColorValue(o.value, k.brand) || /gradient\(|^\s*#[\da-f]{3,8}\b[\s,]+#[\da-f]{3,8}\b/i.test(str(o.value))) &&
        (fold(name) === "text" || !("error" in found) && found.target === "attr" && found.key === "text")) {
      const result = setControl(b, { ...o, control: "color.text" }, i, label);
      const warning = say("Đã dùng color.text cho giá trị màu. Dùng text.set để thay nội dung chữ.",
        "Used color.text for the color value. Use text.set to replace the text.");
      return { ...result, note: [result.note, warning].filter(Boolean).join("; ") };
    }
    if ("error" in found) err(found.error + (list.length ? "" : " (khối không có ô nào)") + (/^(gap|spacing|khoang cach.*)$/.test(fold(name)) ? "; khoảng cách giữa các khối là control \"margin\" với value {\"bottom\":\"16px\"}" : ""), "unsupported_field");
    let c = found as AiControl;
    if (c.part === "highlight" && b.inline && !b.inline.some((n) => n.marks?.some((m) => m.type === "highlight")))
      err(`khối này không có chữ tô sáng nên đổi phần đó không thấy gì; cho cả khối thì dùng ô "${c.path}"`, "unsupported_field");
    const iconPartMissing = c.part === "icon" && (
      b.type === "iconBox" && b.attrs.media === "none" ||
      b.type === "iconList" && !iconItems(b).some(item => item.icon !== "none")
    );
    if (iconPartMissing || needsOptionalIcon(b.type, c, b.attrs) && !resolveIcon(b.attrs.icon))
      err(say("Khối này chưa có biểu tượng — để tạo hiệu ứng cho cả khối, dùng motion.loop (lặp) hoặc motion.in (khi xuất hiện).",
        "This block has no icon — for motion on the whole block, use motion.loop (repeating) or motion.in (on entry)."), "covered");
    const device = deviceOf(o.device);
    // Ô riêng của khối dùng chung mọi khổ mà lệnh nói một khổ: dùng ô cùng khoá ở Kiểu dáng (đặt riêng theo khổ được)
    if (device !== "all" && c.target === "attr" && !c.perDevice) c = list.find((x) => x.target === "style" && x.path === c.key && x.perDevice) ?? c;
    // "Ẩn trên khổ" = danh sách khổ; AI hay gửi value:true/false + device → cộng / bớt khổ đó vào cái đang có
    let raw = o.value;
    if (o.ramp && c.kind === "length" && typeof raw === "number") raw = Number(raw.toFixed(3));
    const flag = typeof raw === "boolean" ? raw : typeof raw === "string" && /^(true|false|an|hien|bat|tat|on|off|yes|no)$/.test(fold(raw)) ? /^(true|an|bat|on|yes)$/.test(fold(raw)) : null;
    if (c.kind === "devices" && flag !== null) {
      const now = Array.isArray(pathGet(isObjLike(b.attrs.style) ? b.attrs.style : {}, c.key)) ? pathGet(b.attrs.style, c.key) as string[] : Array.isArray(b.attrs[c.key]) ? b.attrs[c.key] as string[] : [];
      const scope = device === "all" ? ["desktop", "tablet", "mobile"] : [device];
      const next = flag ? [...new Set([...now, ...scope])] : now.filter((d) => !scope.includes(d));
      raw = next.length ? next : null;
    }
    // Giá trị là chuyển màu gửi vào ô màu: đó là ô "chữ / nền chuyển màu"
    if (c.kind === "color" && (typeof raw === "string" && (GRADIENT_RE.test(raw) || /-gradient\(/i.test(raw)) || Array.isArray(raw))) {
      const color = c.target === "attr" ? homeOf(b.type, `attr:${c.key}`)?.find((x) => x.startsWith("style:"))?.slice(6) : c.path;
      const want = color === "color.text" ? "textGradient" : color === "color.background" ? "gradient" : undefined;
      c = list.find((x) => want && x.path === want && x.part === (c.target === "part" ? c.part : undefined)) ?? c;
    }
    if (b.type === "column" && c.target === "attr" && c.key === "width" && !isClear(raw))
      raw = columnWidth(raw) ?? err("width cần số phần trăm từ 1 đến 100, ví dụ 30 hoặc 30%", "invalid_value");
    // Ngược lại: một màu đơn gửi vào ô chuyển màu là ô màu thường ("đổi thành tím" sau khi đang chuyển màu)
    if (c.kind === "gradient" && isColorValue(raw, k.brand)) {
      const plain = c.path === "textGradient" ? "color.text" : "color.background";
      c = list.find((x) => x.path === plain && x.part === c.part && x.state === c.state) ?? c;
    }
    const norm = normalizeValue(c, raw, k.brand);
    if ("error" in norm) err(`${c.label}: ${norm.error}`, "invalid_value");
    let value = (norm as { value: unknown }).value;
    const hover = state === "hover" || c.state === "hover";
    const shown = () => `${c.label}${hover && c.target !== "part" ? " (rê chuột)" : ""} = ${value === undefined ? "mặc định" : JSON.stringify(value)}${device !== "all" ? ` (${DEVICE_VI[device]})` : ""}`;

    if (c.target === "attr") {
      if (state === "hover" && !/hover|re chuot/.test(fold(`${c.label} ${c.key}`))) err(`“${c.label}” không có kiểu khi rê chuột — dùng ô có “(hover)” hoặc trường Kiểu dáng`, "unsupported_field");
      if (device !== "all" && !c.perDevice) err(`“${c.label}” dùng chung mọi khổ màn hình, không đặt riêng cho ${DEVICE_VI[device]} được — bỏ device để đổi cho mọi khổ`, "unsupported_field");
      const current = b.attrs[c.key];
      const map: Record<string, unknown> = deviceKeys(current) ? { ...(current as object) } : current === undefined ? {} : { base: current };
      let next: unknown = value;
      const warns: string[] = [];
      if (c.perDevice && device !== "all") {
        const key = device === "desktop" ? "base" : device;
        if (value === undefined) delete map[key]; else map[key] = value;
        if (device === "desktop") {
          // Chỉ máy tính: tablet / điện thoại giữ đúng cái đang hiện
          const keep = (isObjLike(current) ? (current as any).base : current) ?? registry.get(b.type)?.attributes?.[c.key]?.default;
          for (const d of ["tablet", "mobile"]) if (map[d] === undefined) {
            const k0 = keep ?? NEUTRAL[c.key];
            if (k0 !== undefined) map[d] = k0; else warns.push(`${DEVICE_VI[d]} cũng nhận giá trị này (chưa có giá trị riêng để giữ)`);
          }
        }
        next = Object.keys(map).length ? map : undefined;
      }
      if (homeOf(b.type, `attr:${c.key}`)) {
        const r = thicken(apply(b, { attr: c.key, slot: "style", path: c.key }, next, "all", label, i, c.tab, shown()), b.id, c.key === "tableBorderStyle" ? next : undefined, i, label, c);
        return warns.length ? { ...r, warnings: warns } : r;
      }
      const r = k.ops.set({ id: b.id, attrs: { [c.path ?? c.key]: next === undefined ? null : next } }, i, label);
      // Trong figure, canvas đặt bề rộng pixel nội tuyến. Dùng cơ chế force hiện có
      // để imageWidth thắng bề rộng này mà vẫn giữ kích thước gốc và srcset.
      if (b.type === "image" && c.key === "imageWidth" && (Number(b.attrs.width) > 0 || sizedImage(b.attrs))) {
        const currentForce = pathGet(b.attrs.style, "force");
        const force = Array.isArray(currentForce) ? currentForce : [];
        if (next !== undefined && !force.includes("width"))
          k.ops.style({ id: b.id, parts: { force: [...force, "width"] } }, i, label);
        else if (next === undefined && force.includes("width") && pathGet(b.attrs.style, "width") === undefined)
          k.ops.style({ id: b.id, parts: { force: force.filter((key) => key !== "width") } }, i, label);
      }
      return { ...r, tab: c.tab, note: shown(), ...(warns.length ? { warnings: warns } : {}) };
    }

    // ---- Kiểu dáng / phần
    const path = c.path!;
    if (device !== "all" && !c.perDevice && path !== "hide") err(`“${c.label}” dùng chung mọi khổ màn hình, không đặt riêng cho ${DEVICE_VI[device]} được`, "unsupported_field");
    if (path === "hidden") {
      k.editable(b.id, true);
      const next = { ...b, attrs: { ...b.attrs, parts: pathSet(b.attrs.parts, `${c.part}.hidden`, value === true ? true : undefined) } };
      commitBlock(next, false);
      k.attrsChange(b.id, b, ["parts"], label, i);
      return { ids: [b.id], kind: "attrs", keys: ["parts"], tab: "style", note: shown() };
    }
    if (path === "hide") {
      const style = isObjLike(b.attrs.style) ? { ...(b.attrs.style as object) } as Record<string, unknown> : {};
      k.editable(b.id, true);
      style.hide = value;
      if (value === undefined) delete style.hide;
      commitBlock({ ...b, attrs: { ...b.attrs, style: Object.keys(style).length ? style : undefined } }, false);
      k.attrsChange(b.id, b, ["style", "hide"], label, i);
      return { ids: [b.id], kind: "attrs", keys: ["style", "hide"], tab: "advanced", note: value ? `ẩn trên ${(value as string[]).map((d) => DEVICE_VI[d]).join(", ")}` : "hiện trên mọi khổ" };
    }
    if (path === "customCss") {
      let css = typeof value === "string" ? value : "";
      const warns: string[] = [];
      if (css && b.type === "button") css = aimAtButton(css);
      if (css) {
        const report = scopeCustomCss(css, ".x");
        for (const d of report.dropped) warns.push(`customCss: ${d}`);
        if (!report.css) err(`CSS riêng bị lọc hết: ${report.dropped.join("; ") || "không có quy tắc dùng được"}`, "invalid_value");
      }
      const r = apply(b, { slot: "style", path }, css || undefined, "all", label, i, "advanced", `CSS riêng ${css ? "đã đặt" : "đã xoá"}`);
      return warns.length ? { ...r, warnings: warns } : r;
    }
    if (hover && !c.state && c.target === "style" && !aiControls(registry, b.type, k.lang).some((x) => x.path === path && x.target === "style")) err(`“${c.label}” không có kiểu khi rê chuột`, "unsupported_field");
    if (hover && c.target === "style" && !STYLE_HOVER.has(path)) err(`“${c.label}” không có kiểu khi rê chuột`, "unsupported_field");
    let l: Loc = { ...(c.part ? { part: c.part } : {}), slot: c.state === "active" ? "active" : hover ? "hover" : "style", path };
    const home = c.target === "style" ? homeOf(b.type, locKey(l)) : undefined;
    if (home && home[0] !== locKey(l)) l = parseLoc(home[0]);

    const lostTint: string[] = [];
    // Bóng: lựa chọn có sẵn vào ô bóng; bóng có màu ghi thành một quy tắc CSS riêng của khối (đánh dấu để thay / gỡ được)
    if (path === "shadow") {
      const css = isObjLike(value) ? (value as { css: string }).css : undefined;
      const current = str(pathGet(b.attrs.style, "customCss"));
      let custom = current.replace(SHADOW_RULE(hover), "");
      if (css) {
        const state2 = hover ? ":hover" : "";
        const sel = b.type === "button" ? `selector:is(a)${state2}, selector a${state2}` : `selector${state2}`;
        custom = `${custom}${custom ? "\n" : ""}/*ecx-shadow${hover ? "-hover" : ""}*/${sel}{box-shadow:${css}}`;
        const r = apply(b, l, undefined, "all", label, i, c.tab, "");
        const fresh2 = store.block(b.id)!;
        const next = { ...fresh2, attrs: { ...fresh2.attrs, style: { ...(fresh2.attrs.style as object ?? {}), customCss: custom } } };
        commitBlock(next, false);
        k.attrsChange(b.id, b, ["style", "customCss"], label, i);
        return { ...r, keys: ["style", "customCss"], note: `${c.label}${hover ? " (rê chuột)" : ""} = ${css}${b.type === "button" ? " (trên nút)" : ""}` };
      }
      if (custom !== current) {
        b = { ...b, attrs: { ...b.attrs, style: pathSet(b.attrs.style, "customCss", custom || undefined) } };
        if (value !== undefined && value !== "none") lostTint.push("màu bóng đặt trước đó đã mất vì vừa chọn bóng có sẵn; cần cả màu lẫn cỡ thì gửi một lần, vd value {x:0,y:12,blur:32,color:\"#ff69b4\"}");
      }
    }
    if (value === false && !["layout.wrap"].includes(path)) value = undefined;
    if (value === "none" && /^motion\.(in|hover|loop|parallax)$/.test(path)) value = undefined;
    if (value === "horizontal" && path === "writingMode") value = undefined;
    const done = thicken(apply(b, l, value, device === "all" && c.perDevice ? "all" : device, c.label, i, c.tab, shown()), b.id, path === "border.style" ? value : undefined, i, label, c);
    return lostTint.length ? { ...done, warnings: [...(done.warnings ?? []), ...lostTint] } : done;
  };
  /** Viền kép mỏng hơn 3px nhìn như viền liền: đặt kèm bề dày 3px và nói rõ. */
  const thicken = (r: CommandApplied, id: string, style: unknown, i: number, label: string, c: AiControl): CommandApplied => {
    if (style !== "double") return r;
    const b = store.block(id)!;
    const width = str(b.type === "table" ? b.attrs.tableBorderWidth : pathGet(c.part ? (b.attrs.parts as any)?.[c.part]?.style : b.attrs.style, "border.width"));
    if (width && !(/px$/.test(width) && parseFloat(width) < 3)) return r;
    setControl(b, { control: c.part ? c.key.replace(/style$/, "width") : "border.width", value: "3px" }, i, label);
    return { ...r, note: `${r.note}; đặt bề dày 3px để thấy rõ hai nét` };
  };

  /** Tên màu của website (primary, accent/40…) → màu thật: cụm chữ và phép tính tương phản không hiểu tên. */
  const realColor = (value: unknown) => typeof value === "string" ? k.brand[value] ?? colorCss(value) ?? value : undefined;
  const markValues = (input: unknown, clear = false) => {
    if (clear) return {
      marks: new Map<string, Record<string, unknown> | null>(Object.keys(inlineSchema.marks)
        .filter((name) => name !== "link" && name !== "unknownMark").map((name) => [name, null])),
      style: {},
    };
    if (!isObjLike(input) || Array.isArray(input) || !Object.keys(input as object).length) err("thiếu định dạng chữ");
    const marks = new Map<string, Record<string, unknown> | null>();
    const style: Record<string, unknown> = {};
    let warn: string | undefined;
    for (const [given, raw0] of Object.entries(input as object)) {
      // Tên gần đúng mô hình hay dùng: background/bg = tô nền chữ, textColor/fontColor = màu chữ, b/i/u…
      const name = MARK_ALIASES[fold(given).replace(/[\s_-]+/g, "")] ?? given;
      const raw = typeof raw0 === "string" && ["bold", "italic", "underline", "strike", "code"].includes(name) ? !/^(false|no|off|0|khong|bo)$/i.test(fold(raw0)) : raw0;
      if (name === "color" || name === "highlight") {
        const value = normalizeValue({ key: name, label: name, kind: "color", tab: "style", target: "style" }, raw, k.brand);
        if ("error" in value) return err(value.error);
        if (name === "color") style.color = realColor(value.value) ?? null;
        else marks.set(name, value.value ? { color: realColor(value.value) } : null);
      } else if (name === "size" || name === "transform") {
        // Cỡ theo số ("20", "20px", "1.3em") trên một cụm chữ: cỡ gần nhất của thanh công cụ (so với chữ 16px)
        if (name === "size" && raw !== null && !Object.hasOwn(TEXT_SIZES, str(raw))) {
          const m = /^(\d+(?:\.\d+)?)\s*(px|em|rem)?$/.exec(str(raw).trim());
          if (m) {
            const ratio = m[2] === "em" || m[2] === "rem" ? Number(m[1]) : Number(m[1]) / 16;
            const pick = Object.entries(TEXT_SIZES).map(([key, v]) => [key, parseFloat(String(v))] as const).sort((a, b) => Math.abs(a[1] - ratio) - Math.abs(b[1] - ratio))[0];
            if (Math.abs(ratio - 1) < 0.07) { style[name] = null; continue; }
            style[name] = pick[0];
            const px = Math.round(pick[1] * 16);
            // Cỡ gần đúng: báo lại để lời trả lời không nói "cỡ 20" khi chữ thật ≈19px
            if (Math.abs(px - ratio * 16) >= 1) warn = `cụm chữ chỉ có các cỡ có sẵn: đã dùng cỡ gần nhất ≈${px}px (không phải đúng ${str(raw).trim()})`;
            continue;
          }
        }
        const valid = name === "size" ? Object.hasOwn(TEXT_SIZES, str(raw)) : (TEXT_TRANSFORMS as readonly string[]).includes(str(raw));
        if (raw !== null && !valid) err("cỡ chữ hoặc kiểu chữ không hợp lệ");
        style[name] = raw;
      } else if (name === "link") {
        if (raw !== null && (typeof raw !== "string" || !isSafeUrl(raw))) err("liên kết không hợp lệ");
        marks.set(name, raw === null ? null : { href: raw });
      } else if (name === "footnote") {
        if (raw !== null && typeof raw !== "string") err("chú thích không hợp lệ");
        marks.set(name, raw === null ? null : { note: raw });
      } else {
        if (!Object.hasOwn(inlineSchema.marks, name) || ["textStyle", "unknownMark"].includes(name) || typeof raw !== "boolean") err(`“${given}” không phải định dạng chữ (chỉ có color, highlight, bold, italic, underline, strike, size, transform, link). Viền, khoảng cách, bo góc… là thiết lập của khối: block.set (vd control border.width, border.color); nền ô bảng: table.paint`);
        marks.set(name, raw ? {} : null);
      }
    }
    return { marks, style, warn };
  };
  const markText = (targets: Array<{ block: BNode; values: ReturnType<typeof markValues> }>, o: any, i: number, label: string): CommandApplied => {
    const edits: { b: BNode; inline: RichNode[] }[] = [];
    const visit = (b: BNode, values: ReturnType<typeof markValues>) => {
      const { marks, style } = values;
      if (b.inline?.length && !registry.get(b.type)?.plain) {
        const doc = inlineToDoc(b.inline);
        const tr = new Transform(doc);
        const spans = textSpans(doc, typeof o.find === "string" ? o.find : "", o.range, o.all !== false);
        for (const [from, to] of spans) {
          doc.nodesBetween(from, to, (node, pos) => {
            if (!node.isText && !registry.isToken(node.attrs.json?.type)) return;
            const start = Math.max(from, pos), end = Math.min(to, pos + node.nodeSize);
            if (Object.keys(style).length) {
              const type = doc.type.schema.marks.textStyle;
              const attrs = { ...type.isInSet(node.marks)?.attrs, ...style };
              tr.removeMark(start, end, type);
              if (Object.values(attrs).some(Boolean)) tr.addMark(start, end, type.create(attrs));
            }
            for (const [name, attrs] of marks) {
              const type = doc.type.schema.marks[name];
              tr.removeMark(start, end, type);
              if (attrs) tr.addMark(start, end, type.create(attrs));
            }
          });
        }
        if (spans.length) {
          k.editable(b.id, false);
          if (!doc.eq(tr.doc)) edits.push({ b, inline: docToInline(tr.doc) });
        }
      }
      for (const child of b.content ?? []) visit(child, values);
    };
    for (const target of targets) visit(target.block, target.values);
    if (!edits.length) {
      if (o.find) {
        const here = targets.map((target) => textOfBlock(target.block)).join(" ");
        if (here.toLowerCase().includes(str(o.find).toLowerCase())) err(`chữ “${short(str(o.find), 40)}” đang đúng như yêu cầu rồi, không cần đổi`, "no_change");
        err(`không thấy chữ “${short(str(o.find), 40)}” trong khối (${seen(here)})`);
      }
      return { ids: targets.map((target) => target.block.id), kind: "attrs", note: "không có chữ cần đổi" };
    }
    for (const { b, inline } of edits) setInline(b, inline, label, i, "marks");
    const warnings = [...new Set(targets.map((target) => target.values.warn).filter((w): w is string => !!w))];
    return { ids: edits.map(({ b }) => b.id), kind: "attrs", keys: ["marks"], ...(warnings.length ? { warnings } : {}) };
  };

  const price = (input: string): number => {
    const text = input.trim().replace(/\s*(?:₫|đ|vnd|vnđ)$/i, "").trim();
    if (/^\d+$/.test(text)) return Number(text);
    if (/^\d{1,3}(?:\.\d{3})+$/.test(text)) return Number(text.replace(/\./g, ""));
    if (/^\d{1,3}(?:[, \u00a0\u202f]\d{3})+$/.test(text)) return Number(text.replace(/[^0-9]/g, ""));
    if (/^\d+[.,]\d{1,2}$/.test(text)) return Number(text.replace(",", "."));
    return NaN;
  };

  type CellRule = { op: string; value: number; marks?: any; background?: unknown; color?: unknown };
  /** Ô nào khớp điều kiện số nào (table.mark và table.paint dùng chung). */
  const matchRules = (rules: CellRule[], cells: BNode[]): { hits: Map<CellRule, BNode[]>; scaled: string } => {
    const compare: Record<string, (a: number, b: number) => boolean> = {
      gt: (a, b) => a > b, lt: (a, b) => a < b, eq: (a, b) => a === b,
      gte: (a, b) => a >= b, lte: (a, b) => a <= b,
    };
    if (!Array.isArray(rules) || !rules.length || rules.some((r) => !r || !Object.hasOwn(compare, r.op) || !Number.isFinite(r.value))) err("điều kiện số không hợp lệ", "invalid_value");
    // "giá trên 100" trên cột giá tính bằng đồng (35.000 ₫…): người nói nghĩ theo nghìn đồng → 100.000
    const nums = cells.map((b) => price(cellText(b))).filter((n) => Number.isFinite(n) && n > 0);
    const scale = nums.length && nums.every((n) => n >= 1000) && rules.every((r) => r.value > 0 && r.value < 1000) ? 1000 : 1;
    const hits = new Map<CellRule, BNode[]>();
    for (const cell of cells) {
      const number = price(cellText(cell));
      const rule = rules.find((r) => compare[r.op](number, r.value * scale));
      if (rule) hits.set(rule, [...(hits.get(rule) ?? []), cell]);
    }
    const scaled = scale > 1 ? `mốc hiểu theo nghìn đồng: ${rules.map((r) => `${r.op} ${(r.value * scale).toLocaleString("vi-VN")}`).join(", ")}` : "";
    // Không ô nào khớp = chưa đổi gì: báo lỗi kèm giá trị thật của cột để AI chọn lại mốc / dòng, không bao giờ "ok" khi bài không đổi
    if (!hits.size) err(["không có ô nào thỏa điều kiện nên chưa đổi gì", `giá trị trong cột: ${cells.map((b) => cellText(b)).filter(Boolean).slice(0, 12).join(", ")}`, scaled].filter(Boolean).join("; "));
    return { hits, scaled };
  };

  const ids = (o: any): string[] => (Array.isArray(o.ids) ? o.ids : typeof o.id === "string" ? [o.id] : err("thiếu id khối"));

  return {
    "block.insert"(o, i, label) {
      // Chỉ gửi nội dung, không gói loại khối: chính nó là khối cần chèn
      if (["type", "block", "blocks", "into", "columns", "widths", "count", "items"].every((key) => o[key] === undefined) && Array.isArray(o.children) && o.children.length === 1 && isObjLike(o.children[0])) {
        const { children, ...rest } = o;
        o = { ...rest, ...children[0] };
      }
      // Nhiều khối trong children mà không nêu khối bọc: chèn lần lượt từng khối ở chỗ đó
      if (["type", "block", "blocks", "into", "columns", "widths", "count", "items", "as"].every((key) => o[key] === undefined) && Array.isArray(o.children) && o.children.length > 1
        && o.children.every((child: unknown) => isObjLike(child) && str((child as any).type))) {
        const { children, after, before, to, index, position, inside, at: _edge, parent, ...rest } = o;
        const done: CommandApplied[] = [];
        for (const child of children) done.push(this["block.insert"]({ ...rest, ...child, ...(done.length ? { after: done.at(-1)!.ids.at(-1) } : { after, before, to, index, position, inside, at: _edge, parent }) }, i, label));
        return { ids: done.flatMap((r) => r.ids), kind: "insert", warnings: done.flatMap((r) => r.warnings ?? []), note: `đã thêm ${done.length} khối: ${done.flatMap((r) => r.ids).join(", ")}` };
      }
      // Có số cột / tỉ lệ cột mà quên tên khối: chỉ có thể là hàng cột
      if (!["type", "block", "into"].some((key) => o[key] !== undefined) && (o.columns !== undefined || o.widths !== undefined || o.count !== undefined)) o = { ...o, type: "columns" };
      // Đoạn / mục chèn vào danh sách biểu tượng = thêm một mục của danh sách đó (mục lưu trong danh sách, không phải khối con)
      const into = typeof o.parent === "string" ? store.block(o.parent) : null;
      if (into?.type === "iconList" && /^(paragraph|listitem|item|)$/i.test(str(o.type)))
        return (this as unknown as Record<string, (o: any, i: number, label: string) => CommandApplied>)["list.add_item"]({ list: into.id, text: o.text, items: o.items, ...(o.to === "start" ? { after: 0 } : {}) }, i, label);
      if (fold(str(o.type)) === "accordion" && o.items === undefined && o.children === undefined && (typeof o.title === "string" || typeof o.text === "string")) {
        // Một câu hỏi = một mục: ngay sau một accordion thì thêm mục vào chính nó (không dựng accordion thứ hai), còn lại accordion mới có mục đó
        const nextTo = !o.as && o.inside === undefined && Object.keys(o).every((key) => ["op","after","type","label","title","summary","text"].includes(key)) && typeof o.after === "string" ? block(o.after) : null;
        const item = { type: "details", title: o.title ?? o.summary, text: o.text };
        if (nextTo?.type === "accordion") {
          const r = k.ops.insert({ parent: nextTo.id, index: (nextTo.content ?? []).length, block: spec(item) }, i, label);
          return { ...r, previousId: nextTo.id, note: `đã thêm 1 mục vào accordion ${nextTo.id}` };
        }
        o = { ...o, title: undefined, summary: undefined, text: undefined, children: [item] };
      }
      const at = place(o);
      const parentType = at.parent ? block(at.parent).type : null;
      const { op, label: _label, as, after, before, parent, inside: _inside, at: _at, to, index, position, target, anchor, id, ...tree } = o;
      const warnings: string[] = [];
      let s = spec(tree, warnings);
      // Khối chỉ sống trong một vỏ (nút, cột…) mà chỗ nhận không phải vỏ đó: tự bọc vỏ; vỏ vừa thêm trong cùng đợt thì vào chung
      const shell = !s.type || canContain(parentType, s.type) ? undefined : ruleOf(s.type)?.wrapSelfWith;
      if (shell && canContain(parentType, shell)) {
        const list = at.parent ? block(at.parent).content ?? [] : store.getState().docs[store.activeDocId].blocks;
        const near = list[at.index - 1];
        if (near?.type === shell && shells.has(near.id)) {
          const added = k.ops.insert({ parent: near.id, index: near.content?.length ?? 0, block: s, allowRefs: true }, i, label);
          return { ...added, warnings: [...warnings, ...(added.warnings ?? [])], note: `đã thêm vào ${shell} ${near.id}` };
        }
        s = { type: shell, children: [s] };
      }
      if (s.type === "buttons" && parentType === "buttons" && s.children?.length && (after !== undefined || before !== undefined) && !as && !Object.keys(s.attrs ?? {}).length) {
        const results = s.children.map((child, n) => k.ops.insert({ parent: at.parent, index: at.index + n, block: child }, i, label));
        return { ids: results.flatMap((result) => result.ids), kind: "insert", warnings: [...warnings, ...results.flatMap((result) => result.warnings ?? [])] };
      }
      const r = k.ops.insert({ ...at, block: s, allowRefs: true }, i, label);
      if (shell && s.type === shell && r.ids[0]) shells.add(r.ids[0]);
      r.warnings = [...warnings, ...(r.warnings ?? [])];
      // Khối chứa (cột, nhóm, bảng, danh sách…) vừa thêm mà không có chữ / ảnh nào: báo lại, để câu trả lời không nói là đã có nội dung
      const made = r.ids[0] ? store.block(r.ids[0]) : null;
      const filled = (b: BNode): boolean => !!textOfBlock(b).trim() || b.type.includes("/") && kindOf(b.type) !== "container" /* khối plugin tự vẽ nội dung */ || ["src", "url", "heading", "title", "summary", "label"].some((key) => typeof b.attrs[key] === "string" && String(b.attrs[key]).trim())
        || (b.content ?? []).some(filled);
      const empty = made && kindOf(made.type) === "container" && !filled(made);
      // Nói rõ từng cột đang chứa gì: AI thấy "3 đoạn văn" thì không báo nhầm là đã có danh sách
      const inside = made && roleOf(made) === "columns" ? ": " + (made.content ?? []).map((column, at) => `cột ${at + 1} = ${(column.content ?? []).map((child) => child.type + (filled(child) ? "" : " (trống)")).join(" + ") || "trống"}`).join("; ") : "";
      const row = roleOf(made) === "column" && at.parent ? store.block(at.parent) : undefined;
      // Đứng ở đâu: AI tự thấy khi khối rơi nhầm chỗ
      const beside = at.parent ? [] : store.getState().docs[store.activeDocId].blocks;
      const spot = beside.findIndex((b) => b.id === r.ids[0]);
      const where = spot < 0 || beside.length < 2 ? "" : spot === beside.length - 1 ? ", ở cuối bài" : spot === 0 ? ", ở đầu bài" : `, ngay trước ${beside[spot + 1].id}`;
      const rowCount = row && roleOf(row) === "columns" ? `; hàng ${row.id} giờ có ${row.content?.length ?? 0} cột` : "";
      return { ...r, ...(made && roleOf(made) === "columns" ? { columnCount: made.content?.length } : {}), note: `đã thêm ${s.type} (id ${r.ids[0]})${where}${inside}${rowCount}${empty ? " — còn trống" : ""}`, ...(empty ? { warnings: [...(r.warnings ?? []), "khối mới còn trống: chưa có chữ hay ảnh nào bên trong"] } : {}) };
    },
    // "chèn hết tất cả các khối": mọi loại trong hộp Thêm khối, mỗi loại một khối có nội dung mẫu
    "block.insert_all"(o, i, label) {
      const have = new Set<string>();
      const walk = (list: BNode[]) => list.forEach((b) => { have.add(b.type); walk(b.content ?? []); });
      walk(store.getState().docs[store.activeDocId].blocks);
      const types = registry.all().filter((t) => !t.hidden && !t.templateOnly && !(t.category === "theme" && !PAGE_THEME_BLOCKS.has(t.name)) && (o.all === true || !have.has(t.name)));
      if (!types.length) err("bài đã có đủ mọi loại khối", "no_change");
      const at = o.after !== undefined || o.before !== undefined ? place(o) : { parent: null, index: store.getState().docs[store.activeDocId].blocks.length };
      const made: string[] = [];
      const bare: string[] = [];
      for (const t of types) {
        if (!store.canInsertInto(at.parent) || !canContain(at.parent ? store.block(at.parent)!.type : null, t.name)) continue;
        const { node, filled } = sampleBlock(registry, t.name, k.lang, Array.isArray(o.images) ? o.images.map(str).filter(isSafeUrl) : []);
        made.push(...k.ops.insertPattern({ parent: at.parent, index: at.index + made.length, nodes: [node] }, i, label).ids);
        if (!filled) bare.push(t.title ?? t.name);
      }
      if (!made.length) err("không chèn được khối nào ở đây", "locked");
      return { ids: made, kind: "insert", note: `đã chèn ${made.length} loại khối có nội dung mẫu`, ...(bare.length ? { warnings: [`chưa có tệp mẫu, còn chờ chọn tệp: ${bare.join(", ")}`] } : {}) };
    },
    "pattern.insert"(o, i, label) {
      const name = fold(str(o.name));
      const matches = registeredPatterns().filter((pattern) => [pattern.name, pattern.title].some((value) => fold(value) === name));
      if (!matches.length && registry.get(str(o.name))) return (this as unknown as Record<string, (o: any, i: number, label: string) => CommandApplied>)["block.insert"]({ ...o, op: "block.insert", type: str(o.name), name: undefined }, i, label);
      if (matches.length !== 1) err("không tìm thấy một mẫu phù hợp");
      const nodes = patternBlocks(matches[0]);
      const warnings = fillTemplate(nodes, o.images, o.icons);
      if (!nodes.length) err("mẫu này không có khối");
      const made = k.ops.insertPattern({ ...place(o), nodes }, i, label);
      return warnings.length ? { ...made, warnings: [...(made.warnings ?? []), ...warnings] } : made;
    },
    // Menu khối → Tạo mẫu: mở hộp lưu mẫu của ứng dụng với các khối này (chủ shop đặt tên rồi lưu)
    "pattern.create"(o, i, label) {
      const picked = ids(o).map((id) => k.editable(id, false).block);
      if (!k.createPattern) err("trang này không lưu mẫu được");
      void k.createPattern!(picked).then((res) => {
        if (!res?.synced) return;
        const ref = makeBlock("syncedPattern", { ref: res.ref });
        store.batch(() => {
          store.replace(picked[0].id, [ref], { select: { ids: [ref.id], editing: null }, caret: null });
          if (picked.length > 1) store.remove(picked.slice(1).map((b) => b.id), { focusNeighbor: false });
        });
      }).catch((e) => console.warn("[ecomweb-editor] AI pattern.create", e));
      return { ids: picked.map((b) => b.id), kind: "attrs", note: "đã mở hộp tạo mẫu với các khối này; chủ shop đặt tên rồi bấm lưu" };
    },
    // Hành động plugin trong menu khối (registerBlockAction): chạy đúng như bấm trong menu
    "block.action"(o, i, label) {
      const targets = ids(o).map((id) => k.editable(id, false).block);
      const available = blockActionsFor(targets.map((b) => b.type));
      const want = fold(str(o.action ?? o.name));
      const action = available.find((a) => a.id === str(o.action ?? o.name)) ?? available.find((a) => fold(a.id) === want || fold(a.label) === want);
      if (!action) err(available.length ? `không có hành động “${str(o.action ?? o.name)}” (có: ${available.map((a) => a.label).join(", ")})` : "khối này không có hành động của plugin");
      const setAttrs = (attrs: Record<string, unknown>) => {
        for (const b of targets) {
          const before = store.block(b.id) ?? b;
          store.setAttrs([b.id], attrs);
          k.attrsChange(b.id, before, Object.keys(attrs), label, i);
        }
      };
      const done = action!.run({ blocks: targets.map((b) => ({ id: b.id, type: b.type, attrs: b.attrs })), setAttrs });
      if (done && typeof (done as Promise<void>).then === "function") (done as Promise<void>).catch((e) => console.warn("[ecomweb-editor] AI block.action", action!.id, e));
      return { ids: targets.map((b) => b.id), kind: "attrs", note: `đã chạy “${action!.label}”` };
    },
    // "Cột trái là ảnh, cột phải là danh sách": đặt trọn nội dung của một khối chứa trong một lệnh, không để sót chữ mẫu cũ
    "block.content"(o, i, label) {
      const holder = block(ids(o)[0]);
      if (kindOf(holder.type) !== "container" || holder.type === "table") err("khối này không chứa khối con; sửa chữ bằng text.set, sửa bảng bằng lệnh table.*");
      const { op: _op, label: _label, id: _id, ids: _ids, as: _as, type: _type, ...rest } = o;
      const warnings: string[] = [];
      const alone = typeof o.type === "string" && fold(o.type) !== fold(holder.type);
      const bare = !Object.keys(rest).length || (Object.keys(rest).length === 1 && Array.isArray(rest.children) && !rest.children.length);
      const tree = bare ? { children: [] } : spec(alone ? { type: holder.type, children: [{ ...rest, type: o.type }] } : { ...rest, type: holder.type }, warnings);
      if (!tree.children) err("thiếu children: danh sách khối mới của khối chứa");
      if (bare && !rest.children) err("thiếu children: danh sách khối mới của khối chứa");
      const keep = new Set<string>();
      const made: string[] = [];
      for (const child of tree.children!) {
        const index = store.block(holder.id)!.content?.length ?? 0;
        if (child.ref) { keep.add(child.ref); k.ops.move({ ids: [child.ref], parent: holder.id, index }, i, label); made.push(child.ref); continue; }
        const r = k.ops.insert({ parent: holder.id, index, block: child, allowRefs: true }, i, label);
        made.push(...r.ids); warnings.push(...(r.warnings ?? []));
      }
      const old = (holder.content ?? []).map((child) => child.id).filter((id) => !keep.has(id) && store.block(id));
      if (old.length) k.ops.remove({ ids: old }, i, label);
      const now = (store.block(holder.id)!.content ?? []).map((child) => child.type).join(" + ") || "trống";
      return { ids: made.length ? made : [holder.id], kind: "insert", warnings, note: `${holder.type} ${holder.id} giờ có: ${now}` };
    },
    "block.remove"(o, i, label) { return k.ops.remove({ ids: ids(o) }, i, label); },
    "block.duplicate"(o, i, label) {
      const { id, ids: list, op, label: _label, ...where } = o;
      const r = k.ops.duplicate({ id: ids(o)[0] }, i, label);
      const note = `bản sao id ${r.ids[0]}`;
      if (!["after", "before", "to", "inside", "parent"].some((key) => where[key] !== undefined)) return { ...r, note };
      const at = place(where);
      k.ops.move({ ids: r.ids, ...at }, i, label);
      return { ...r, parentId: at.parent, index: at.index, note };
    },
    "block.transform"(o, i, label) { 
      const named = /^(?:h|heading|tieu de(?: cap)?)\s*([1-6])$/.exec(fold(str(o.to)));
      const level = Number(named?.[1] ?? o.level ?? (isObjLike(o.attrs) ? (o.attrs as { level?: unknown }).level : undefined)) || undefined;
      return k.ops.transform({ id: ids(o)[0], to: named ? "heading" : typeName(o.to), ...(level ? { level } : {}) }, i, label);
    },
    "block.move"(o, i, label) {
      const list = ids(o);
      if (o.inside !== undefined || o.at !== undefined) {
        const at = place(o);
        return k.ops.move({ ids: list, ...at }, i, label);
      }
      // "Đưa X vào Y" chỉ ghi parent: cuối khối Y
      if (typeof o.parent === "string" && o.after === undefined && o.before === undefined && o.to !== "start") o = { ...o, to: "end" };
      if (o.to === "start" || o.to === "end") { const p = typeof o.parent === "string" ? o.parent : null; const len = (p ? block(p).content ?? [] : store.getState().docs[store.activeDocId].blocks).length; return k.ops.move({ ids: list, parent: p, index: o.to === "start" ? 0 : len }, i, label); }
      const target = typeof o.after === "string" ? o.after : typeof o.before === "string" ? o.before : err("cần after hoặc before (id khối đích) hoặc to: start|end");
      if (list.includes(target)) err("không chuyển khối tới cạnh chính nó");
      const loc = k.docOf(target);
      const parent = loc.parent?.id ?? null;
      // moveBlocks nhận chỉ số TRƯỚC khi bỏ các khối đang chuyển (tự trừ phần đứng trước) → tính trên danh sách cha đầy đủ
      const siblings = loc.parent ? loc.parent.content! : store.getState().docs[loc.docId].blocks;
      const at = siblings.findIndex((b) => b.id === target);
      const after = typeof o.after === "string";
      const r = k.ops.move({ ids: list, parent, index: after ? at + 1 : at }, i, label);
      // Kiểm kết quả thật: khối phải nằm đúng cạnh đích, không thì báo lỗi (không bao giờ ok giả)
      // (khối chỉ sống trong khung của nó thì đi cùng khung: r.ids là khung đã chuyển)
      const head = r.ids[0], tail = r.ids[r.ids.length - 1];
      const now = k.docOf(head);
      const row = now.parent ? now.parent.content! : store.getState().docs[now.docId].blocks;
      const moved = row.findIndex((b) => b.id === head), end = row.findIndex((b) => b.id === tail), t = row.findIndex((b) => b.id === target);
      if ((now.parent?.id ?? null) !== parent || (after ? moved !== t + 1 : end !== t - 1)) err("khối chưa tới đúng chỗ");
      if (siblings.length === row.length && siblings.every((b, n) => b.id === row[n].id)) {
        const order = row.slice(Math.max(0, Math.min(moved, t) - 2), Math.max(end, t) + 3).map((b) => b.id).join(", ");
        const inverse = after ? "before" : "after";
        err(say(`Thứ tự hiện tại: ${order}. Để đổi phía, dùng ${inverse}:${target}.`,
          `Current order: ${order}. To switch sides, use ${inverse}:${target}.`), "no_change");
      }
      return r;
    },
    "block.set"(o, i, label) {
      const list = blockSetTargets(o, store.getState().docs[store.activeDocId].blocks, registry);
      if (!list.length) err("block.set found no matching blocks");
      // Tên khối không phải ô thiết lập nhưng cùng một việc với block.rename
      if (list.length === 1 && str(o.control ?? o.key ?? o.field) === "customName") return this["block.rename"]({ id: list[0], name: o.value }, i, label);
      // Điện thoại xếp cột chồng dọc: đảo theo hàng ngang không thấy gì, ý người dùng là đảo thứ tự trên xuống
      if (str(o.control ?? o.key ?? o.field) === "columnsDirection" && o.value === "row-reverse" && deviceOf(o.device) === "mobile") o = { ...o, value: "column-reverse" };
      if (isObjLike(o.attrs) && !str(o.control ?? o.key ?? o.field)) {
        const attrs = { ...o.attrs };
        const widths = list.every(id => block(id).type === "columns" && !registry.get("columns")?.attributes?.widths) ? attrs.widths : undefined;
        if (widths !== undefined) delete attrs.widths;
        const results: CommandApplied[] = [];
        if (widths !== undefined) results.push(this["block.set"]({ ...o, attrs: undefined, control: "widths", value: widths }, i, label));
        if (Object.keys(attrs).length) for (const id of list) results.push(k.ops.set({ id, attrs }, i, label));
        if (!results.length) err("không có thuộc tính hợp lệ", "unsupported_field");
        return { ...results.at(-1)!, ids: list, warnings: results.flatMap(result => result.warnings ?? []) };
      }
      if (str(o.control ?? o.key ?? o.field) === "widths") {
        if (list.length !== 1 || block(list[0]).type !== "columns" || o.state || deviceOf(o.device) !== "all")
          err("widths cần một hàng columns và áp dụng chung mọi khổ", "invalid_value");
        const row = k.editable(list[0], true).block;
        const columns = row.content ?? [];
        const widths = o.value === null ? columns.map(() => undefined) : widthsOf(o.value, columns.length);
        columns.forEach((column) => k.editable(column.id, true));
        if (widths.some((width) => width !== undefined && columnWidth(width) === undefined)) err("widths: bề rộng mỗi cột phải từ 1% đến 100%", "invalid_value");
        columns.forEach((column, index) => k.ops.set({ id: column.id, attrs: { width: widths[index] } }, i, label));
        return { ids: [row.id], kind: "attrs", note: `widths = ${widths.map((n) => n === undefined ? "auto" : +n.toFixed(2)).join("/")} %` };
      }
      const nested = isObjLike(o.value) ? Object.keys(o.value) : [];
      if (nested.length === 1 && ["ramp", "cycle", "values"].includes(nested[0]) && !Object.hasOwn(o, nested[0])) {
        const { value, ...fields } = o;
        o = { ...fields, [nested[0]]: value[nested[0]] };
      }
      // "colors" (tên dùng ở list.paint / table.paint): "auto" = mỗi khối một màu riêng
      if (Object.hasOwn(o, "colors") && !["value", "values", "cycle", "ramp"].some((key) => Object.hasOwn(o, key))) {
        const { colors, ...fields } = o;
        o = { ...fields, values: Array.isArray(colors) ? colors : [] };
      }
      const auto = Array.isArray(o.values) && !o.values.length;
      if (!auto && !["value", "values", "cycle", "ramp"].some((key) => Object.hasOwn(o, key))) err("thiếu value (null = về mặc định)", "invalid_value");
      const values = auto ? Array(list.length).fill(undefined) as unknown[] : blockSetValues(o, list.length);
      if (Array.isArray(o.values) && o.values.length < values.length) {
        const control = findControl(aiControls(registry, block(list[0]).type, k.lang), str(o.control ?? o.key ?? o.field), o.state);
        if (!("error" in control) && control.kind === "color") {
          const palette = (o.values as unknown[]).map(value => normalizeValue(control, value, k.brand));
          if (palette.every(entry => "value" in entry && typeof entry.value === "string")) {
            const colors = palette.map(entry => hexColor((entry as { value: string }).value));
            const used = new Set(colors);
            for (let n = colors.length; n < values.length; n++) {
              const loc = store.locate(list[n])!;
              const backgrounds = [...loc.ancestors.map(id => block(id)), loc.block].reverse();
              const bg = backgrounds.map(node => pathGet(node.attrs.style, "color.background") ?? pathGet(node.attrs.style, "background.color"))
                .find(value => typeof value === "string" && /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(value));
              const color = distinctColor(null, value => !used.has(value) && contrast(hexColor(str(bg ?? "#ffffff")), value) >= 4.5, n);
              if (!color) err("không còn màu riêng đủ rõ");
              values[n] = color;
              used.add(color!);
            }
          }
        }
      }
      let last: CommandApplied | undefined;
      const applied: string[] = [];
      const warnings = new Set<string>();
      let failure: (Error & { code?: string }) | undefined;
      for (const [index, id] of list.entries()) {
        const control = str(o.control ?? o.key ?? o.field);
        const sides = (control === "margin" || control === "padding") && isObjLike(values[index]) ? pathGet(block(id).attrs.style, control) : undefined;
        const command = { ...o, value: isObjLike(sides) ? { ...sides, ...values[index] as object } : values[index] };
        try {
          const target = block(id);
          try { last = setControl(target, command, i, label); }
          catch (e) { try { last = setControl(target, command, i, label, "style"); } catch { throw e; } }
          applied.push(id);
          for (const warning of last.warnings ?? []) warnings.add(warning);
        } catch (error) {
          failure ??= error as Error;
        }
      }
      if (!last) err(failure?.message ?? "block.set could not edit any blocks", failure?.code);
      return { ...last!, ids: applied, warnings: [...warnings],
        note: list.length === 1 ? last!.note : k.lang === "en" ? `${applied.length}/${list.length} blocks` : `${applied.length}/${list.length} khối`,
        ...(failure ? { partialReason: failure.message } : {}) };
    },
    "block.unwrap"(o, i, label) {
      return k.ops.unwrap(o, i, label);
    },
    "block.copy_style"(o, i, label) {
      const source = block(o.source);
      const targets = ids(o).map((id) => k.editable(id, true).block);
      if (targets.some((target) => registry.get(target.type)?.supports?.style === false)) err("khối đích không hỗ trợ kiểu dáng");
      for (const target of targets) {
        store.setAttrs([target.id], { style: structuredClone(source.attrs.style) });
        k.attrsChange(target.id, target, ["style"], label, i);
      }
      return { ids: targets.map((target) => target.id), kind: "attrs", keys: ["style"] };
    },
    "block.lock"(o, i, label) {
      const { block: before } = k.editable(block(o.id).id, false);
      if (store.isContentOnly(before.id) && before.attrs.templateLock !== "contentOnly") err("khối chỉ cho sửa chữ");
      const patch: Record<string, unknown> = {};
      const open = o.unlock === true || o.on === false || o.locked === false;
      if (open) {
        if (!before.attrs.lock && !before.attrs.templateLock) err("khối này không khoá", "no_change");
        patch.lock = patch.templateLock = undefined;
        o = {};
      }
      if (o.move !== undefined || o.remove !== undefined) {
        if ([o.move, o.remove].some((value) => value !== undefined && typeof value !== "boolean")) err("giá trị khoá không hợp lệ");
        const lock = { ...(before.attrs.lock as Record<string, boolean> | undefined) };
        if (o.move !== undefined) lock.move = o.move;
        if (o.remove !== undefined) lock.remove = o.remove;
        patch.lock = lock.move || lock.remove ? lock : undefined;
      }
      // Mở khoá ("inner": null / false) trên khối không có khối con: không có gì bên trong để mở, bỏ qua
      if (o.inner === false || o.inner === true) o = { ...o, inner: o.inner ? "all" : null };
      if (o.inner !== undefined && !before.content && Object.keys(patch).length) o = { ...o, inner: undefined };
      if (o.inner !== undefined) {
        if (!before.content || !["all", "contentOnly", null].includes(o.inner)) err("khối hoặc kiểu khoá bên trong không hợp lệ");
        patch.templateLock = o.inner ?? undefined;
      }
      const keys = Object.keys(patch);
      if (!keys.length) err("thiếu kiểu khoá cần đổi (mở khoá: \"unlock\": true)");
      if (!open && keys.every((key) => JSON.stringify(before.attrs[key]) === JSON.stringify(patch[key]))) err("khối đang khoá đúng như vậy rồi; mở khoá thì gửi \"unlock\": true", "no_change");
      store.setAttrs([before.id], patch);
      k.attrsChange(before.id, before, keys, label, i);
      return { ids: [before.id], kind: "attrs", keys };
    },
    // Gom các khối đang có vào một nhóm / khối cột (như chọn nhiều khối → Nhóm): giữ nguyên các khối, không chép lại
    "block.wrap"(o, i, label) {
      // Vỏ viết ngay trong children thay vì block: vẫn là cái vỏ đó
      const only = Array.isArray(o.children) ? o.children.length === 1 ? o.children[0] : undefined : o.children;
      if (o.block === undefined && isObjLike(only) && Array.isArray((only as any).children) && !store.block(str((only as any).id))) o = { ...o, block: only, children: undefined };
      const { op, label: _label, as, ids: explicitIds, id, block: wrapper, type, into, after, before, parent, inside, at, to, index, name, title, ...fields } = o;
      const input = isObjLike(wrapper) ? wrapper : {};
      const kind = typeName(input.type ?? wrapper ?? type ?? into ?? "group");
      const refs = (Array.isArray(explicitIds) ? explicitIds : id === undefined ? [] : [id]).map((id: string) => ({ id }));
      const warnings: string[] = [];
      const tree = { ...fields, ...input, type: kind, attrs: { ...fields.attrs, ...input.attrs,
        ...(typeof (name ?? title) === "string" ? { customName: str(name ?? title).trim().slice(0, 80) } : {}) } };
      if (Array.isArray(tree.columns)) tree.columns = tree.columns.map((column: unknown) =>
        (Array.isArray(column) ? column : [column]).map((entry) => typeof entry === "string" ? { id: entry } : entry));
      // Vừa gửi ids vừa đặt đúng các khối đó trong cây: cây đã nói đủ
      const placed = new Set<string>();
      const note = (node: any): void => { if (Array.isArray(node)) node.forEach(note); else if (typeof node === "string") placed.add(node); else if (isObjLike(node)) { placed.add(str((node as any).id)); note((node as any).children); } };
      for (const key of ["children", "columns", "items", "tabs"]) note((tree as any)[key]);
      if (refs.length && !refs.every((ref: { id: string }) => placed.has(ref.id))) {
        if (tree.children !== undefined || tree.columns !== undefined || tree.items !== undefined || tree.tabs !== undefined)
          err("block.wrap: dùng ids hoặc đặt {id} trong cây children");
        const order = flatten(store.getState().docs[store.activeDocId].blocks).map((b) => b.id);
        refs.sort((a: { id: string }, b: { id: string }) => order.indexOf(a.id) - order.indexOf(b.id));
        tree.children = registry.roleOf(kind) === "columns"
          ? refs.slice(0, 6).map((entry: { id: string }, i: number) => ({ type: "column", children: i === 5 ? refs.slice(i) : [entry] }))
          : refs;
      }
      const s = spec(tree, warnings, "", undefined, false);
      const existing = (node: AiTreeSpec): string | undefined => node.ref ?? node.children?.map(existing).find(Boolean);
      const first = existing(s);
      if (!first) return err("block.wrap cần ít nhất một khối có sẵn ({id} trong children hoặc ids)");
      const loc = k.docOf(first);
      const where = after !== undefined || before !== undefined || inside !== undefined || parent !== undefined || to !== undefined || at !== undefined || index !== undefined
        ? place({ after, before, inside, parent, to, at, index })
        : { parent: loc.parent?.id ?? null, index: loc.index };
      const r = k.ops.insert({ ...where, block: s, allowRefs: true }, i, label);
      return { ...r, warnings: [...warnings, ...(r.warnings ?? [])], note: `đã gom khối vào ${kind} (id ${r.ids[0]})` };
    },
    "block.rename"(o, i, label) {
      if (typeof o.name !== "string") err("thiếu tên khối mới");
      const loc = k.editable(block(o.id).id, true);
      const { block: before } = loc;
      const name = o.name.trim().slice(0, 80) || undefined;
      store.setAttrs([before.id], { customName: name });
      k.attrsChange(before.id, before, ["customName"], label, i);
      return { ids: [before.id], kind: "attrs", keys: ["customName"] };
    },
    "text.image"(o, i, label) {
      const target = block(o.id);
      if (!target.inline || registry.get(target.type)?.plain) err("khối này không hỗ trợ ảnh trong dòng chữ");
      const doc = inlineToDoc(target.inline);
      const tr = new Transform(doc);
      const patch: Record<string, string | null> = {};
      if (o.remove !== true) {
        if (!isObjLike(o.attrs) || Array.isArray(o.attrs)) err("thiếu thông tin ảnh");
        for (const [key, value] of Object.entries(o.attrs)) {
          const valid = value === null || typeof value === "string" && (
            key === "src" ? isSafeUrl(value) : key === "alt" ? value.length <= 1000
              : key === "valign" ? ["middle", "top", "bottom", "baseline"].includes(value)
              : key === "width" || key === "height" ? /^\d{1,4}(?:\.\d{1,2})?(?:em|px|rem)$/.test(value)
              : key === "radius" && /^(?:\d{1,4}px|50%)$/.test(value));
          if (!valid || !["src", "alt", "valign", "width", "height", "radius"].includes(key)) err("thông tin ảnh không hợp lệ");
          patch[key] = value as string | null;
        }
      }
      const images: Array<{ pos: number; attrs: Record<string, unknown> }> = [];
      doc.forEach((node, pos) => {
        if (node.type.name === "inlineAtom" && node.attrs.json?.type === "inlineImage") images.push({ pos, attrs: node.attrs.json.attrs ?? {} });
      });
      // Ảnh này đã có trong đoạn mà nêu thuộc tính khác (mô tả, cỡ…): là sửa ảnh đó, không chèn thêm bản thứ hai
      const same = o.at === undefined ? -1 : images.findIndex((x) => x.attrs.src === patch.src);
      if (same >= 0 && Object.keys(patch).length > 1) o = { ...o, at: undefined, image: same + 1 };
      if (o.at !== undefined) {
        if (o.remove === true || !Number.isInteger(o.at) || o.at < 0 || o.at > doc.content.size || !patch.src) err("cần vị trí và địa chỉ ảnh hợp lệ");
        const attrs = Object.fromEntries(Object.entries({ height: "1.2em", ...patch }).filter(([, value]) => value));
        if (patch.width && o.attrs.height === undefined) delete attrs.height;
        tr.insert(o.at, inlineSchema.nodes.inlineAtom.create({ json: { type: "inlineImage", attrs } }));
      } else {
        const image = images[(o.image ?? 1) - 1] ?? err("không tìm thấy ảnh trong đoạn chữ");
        if (o.remove === true) tr.delete(image.pos, image.pos + 1);
        else {
          const attrs = Object.fromEntries(Object.entries({ ...image.attrs, ...patch }).filter(([, value]) => value));
          if (patch.width && o.attrs.height === undefined) delete attrs.height;
          if (!attrs.src) err("cần địa chỉ ảnh hợp lệ");
          tr.setNodeMarkup(image.pos, undefined, { json: { type: "inlineImage", attrs } });
        }
      }
      setInline(target, docToInline(tr.doc), label, i);
      return { ids: [target.id], kind: "attrs", keys: ["text"] };
    },
    "mark.apply"(o, i, label) {
      const target = block(o.id);
      if (o.range !== undefined && !target.inline) err("phạm vi cần trỏ tới một khối chữ");
      return markText([{ block: target, values: markValues(o.marks, o.clear === true) }], o, i, label);
    },
    "table.mark"(o, i, label) {
      const t = block(o.table ?? o.id, "bảng");
      if (t.type !== "table") err("khối này không phải bảng");
      const picked = pickedCells(t, o);
      // Không nêu cột mà nêu dòng ("chữ hàng tiêu đề màu trắng") = cả dòng
      const byRow = o.row !== undefined || Array.isArray(o.rows);
      // Cùng cách trỏ với table.paint: rows = cả dòng, columns = cả cột, cả hai = chỗ giao nhau, không nêu gì = cả bảng
      const columns: number[] | null = Array.isArray(o.columns) ? o.columns.map((c: unknown) => colIndex(t, c, -1)) : o.column !== undefined ? [colIndex(t, o.column, -1)] : null;
      if (columns?.includes(-1) || (!columns && o.rules !== undefined)) err("thiếu cột cần định dạng");
      const rules: Array<{ op: string; value: number; marks: unknown }> = Array.isArray(o.rules) ? o.rules : [];
      if (o.rules !== undefined && !rules.length) err("điều kiện số không hợp lệ", "invalid_value");
      const cells = new Map<string, BNode>();
      // Tô cả cột = các ô dữ liệu; dòng tiêu đề giữ nguyên trừ khi được nhờ rõ (header:true)
      const alignOnly = isObjLike(o.marks) && Object.keys(o.marks as object).every((key) => key === "textAlign" || key === "align");
      // Chỉ vài dòng ("giá của Trà đào"): row / rows = chữ ô đầu dòng hoặc số dòng, như các lệnh bảng khác
      const only = byRow
        ? new Set((Array.isArray(o.rows) ? o.rows : [o.row]).map((r: unknown) => rowIndex(t, r, -1)))
        : null;
      if (only?.has(-1)) err("thiếu dòng cần định dạng");
      const first = hasHeaderRow(t) && !only?.has(0) && (o.header === false || rules.length || (columns && o.header !== true && !alignOnly)) ? 1 : 0;
      for (let row = first; row < (t.content?.length ?? 0); row++) {
        if (only && !only.has(row)) continue;
        for (const at of columns ?? Array.from({ length: tableSize(t).cols }, (_, x) => x)) {
          const cell = cellAt(t, row, at);
          if (cell && (!picked || picked.has(cell.node.id))) cells.set(cell.node.id, cell.node);
        }
      }
      if (!rules.length) {
        // Căn chữ cả cột (giống chọn các ô rồi bấm căn): là ô Kiểu dáng của chữ trong ô, không phải định dạng cụm chữ
        const marks0 = isObjLike(o.marks) ? { ...(o.marks as Record<string, unknown>) } : o.marks;
        const align = isObjLike(marks0) ? (marks0 as any).textAlign ?? (marks0 as any).align : undefined;
        if (align !== undefined) {
          delete (marks0 as any).textAlign; delete (marks0 as any).align;
          const want = str(align) === "end" ? "right" : str(align) === "start" ? "left" : align;
          const texts = [...cells.values()].flatMap((cell) => (cell.content ?? []).filter((x) => kindOf(x.type) === "text"));
          for (const x of texts) setControl(store.block(x.id) ?? x, { control: "textAlign", value: want }, i, label);
          if (!Object.keys(marks0 as object).length) return { ids: texts.map((x) => x.id), kind: "attrs", keys: ["style"], tab: "style", note: `căn chữ cột: ${str(want)}` };
        }
        const values = markValues(marks0);
        // Ô còn trống: đặt màu cho cả ô, chữ gõ vào sau có màu đó
        const ink = (values.style as Record<string, unknown>).color;
        if (ink) for (const cell of cells.values()) if (!cellText(cell).trim()) apply(store.block(cell.id)!, { slot: "style", path: "color.text" }, ink, "all", label, i, "style", "");
        const done = markText([...cells.values()].map((block) => ({ block, values })), o, i, label);
        // "color" ở đây là màu CHỮ: nói rõ để câu trả lời không báo nhầm là đã đổi nền
        const what = [done.note, "color" in values.style ? "đã đổi màu CHỮ, chưa đổi nền ô (nền ô: table.paint)" : "", first === 1 ? `${cells.size} ô dữ liệu, dòng tiêu đề giữ nguyên` : ""].filter(Boolean).join("; ");
        return what ? { ...done, note: what } : done;
      }
      const { hits, scaled } = matchRules(rules, [...cells.values()]);
      const targets = [...hits].flatMap(([rule, list]) => { const values = markValues(rule.marks); return list.map((block) => ({ block, values })); });
      const r = markText(targets, o, i, label);
      return scaled ? { ...r, note: [r.note, scaled].filter(Boolean).join("; ") } : r;
    },
    "text.set"(o, i, label) {
      if (typeof o.text !== "string") err("thiếu text");
      const target = block(o.id);
      k.keepFilled(o, target.id);
      if (["bulletList", "orderedList", "iconList"].includes(target.type)) err("chọn tên hoặc số của mục cần sửa trong danh sách");
      if (["table", "tableRow"].includes(target.type)) err("chọn dòng và cột của ô cần sửa trong bảng");
      // Mục xổ ra / tab: chữ người dùng thấy là tên mục (summary / title), không phải nội dung bên trong
      const nameKey = kindOf(target.type) === "container" ? ["summary", "title"].find((key) => typeof registry.get(target.type)?.attributes?.[key] === "object") : undefined;
      if (nameKey) {
        const r = k.ops.set({ id: target.id, attrs: { [nameKey]: o.text } }, i, label);
        return { ...r, keys: [nameKey], note: `tên mới: “${short(o.text)}” (nội dung bên trong giữ nguyên)` };
      }
      return keepTokens(() => ({ ids: [writeText(target, o.text, label, i)], kind: "attrs", keys: ["text"], typeText: true, note: `chữ mới: “${short(o.text)}”` }));
    },
    "text.replace"(o, i, label) {
      const find = str(o.find), by = str(o.with ?? o.replace ?? o.by);
      if (!find && o.range === undefined) err("thiếu find");
      if (find && find === by) err("chữ mới giống hệt chữ cũ. Đổi định dạng hoặc link của chữ thì dùng mark.apply, ví dụ bỏ link: marks {\"link\": null}", "no_change");
      const root = block(o.id);
      if (o.range !== undefined && !root.inline) err("phạm vi cần trỏ tới một khối chữ");
      const done: string[] = [];
      const visit = (b: BNode) => {
        const cur = store.block(b.id) ?? b;
        if (kindOf(cur.type) === "text" && cur.inline?.length) {
          const r = replaceIn(cur.inline, find, by, o.all !== false, o.range);
          if (r.count) { setInline(cur, r.inline, label, i); done.push(cur.id); }
        } else if (kindOf(cur.type) === "atom" && typeof cur.attrs.text === "string" && cur.attrs.text.toLowerCase().includes(find.toLowerCase())) {
          const at = cur.attrs.text.toLowerCase().indexOf(find.toLowerCase());
          k.ops.set({ id: cur.id, attrs: { text: cur.attrs.text.slice(0, at) + by + cur.attrs.text.slice(at + find.length) } }, i, label);
          done.push(cur.id);
        }
        for (const c of cur.content ?? []) visit(c);
      };
      visit(root);
      if (!done.length) err(`không thấy “${short(find, 40)}” trong khối (${seen(textOfBlock(root))})`);
      return { ids: done, kind: "attrs", keys: ["text"], typeText: true, note: `đã thay ở ${done.length} khối` };
    },
    // ---- viết dài: luôn trên tài liệu đang mở, không thay cả khung soạn từ bản đã lưu
    "doc.write": (o, i, label) => keepTokens(() => {
      const specs = markdownSpecs(str(o.markdown ?? o.text));
      if (!specs.length) err("thiếu markdown");
      const blocks = store.getState().docs[store.activeDocId].blocks;
      let old = blocks.filter((b) => PROSE.has(roleOf(b)!));
      // Bài mới chỉ có khung (tiêu đề, chưa có đoạn chữ): viết TIẾP dưới khung, không xoá tiêu đề người dùng đã đặt
      const shell = old.length > 0 && old.every((b) => roleOf(b) === "heading");
      // Tiêu đề đầu bài giữ nguyên khi bản mới không mở bằng chính tiêu đề đó
      const lead = roleOf(old[0]) === "heading" && blocks.indexOf(old[0]) === 0 && specs[0]?.type !== "heading" ? old[0] : null;
      if (shell) old = [];
      else if (lead) old = old.slice(1);
      const first = shell ? blocks.length : old.length ? blocks.indexOf(old[0]) : lead ? 1 : blocks.length;
      if (old.length) k.ops.remove({ ids: old.map((b) => b.id) }, i, label);
      const ids = specs.map((sp, n) => k.ops.insert({ parent: null, index: first + n, block: spec(sp) }, i, label).ids[0]);
      const kept = blocks.length - old.length;
      return { ids, kind: "insert", typeText: true, note: shell ? `đã viết ${ids.length} khối dưới tiêu đề có sẵn` : `đã viết lại thân bài: ${ids.length} khối (giữ ${kept} khối${lead ? " gồm tiêu đề đầu bài" : ""})` };
    }),
    "section.write": (o, i, label) => keepTokens(() => {
      const specs = markdownSpecs(str(o.markdown ?? o.text));
      if (!specs.length) err("thiếu markdown");
      const blocks = store.getState().docs[store.activeDocId].blocks;
      const want = fold(str(o.heading).replace(/^#+\s*/, ""));
      const at = want ? blocks.findIndex((b) => roleOf(b) === "heading" && fold(textOfBlock(b)) === want) : -1;
      let start = blocks.length, end = blocks.length;
      if (at >= 0) {
        const level = Number(blocks[at].attrs.level) || 2;
        start = at; end = at + 1;
        while (end < blocks.length && !(roleOf(blocks[end]) === "heading" && (Number(blocks[end].attrs.level) || 2) <= level)) end++;
      }
      const old = blocks.slice(start, end).filter((b) => PROSE.has(roleOf(b)!));
      if (old.length) k.ops.remove({ ids: old.map((b) => b.id) }, i, label);
      const ids = specs.map((sp, n) => k.ops.insert({ parent: null, index: start + n, block: spec(sp) }, i, label).ids[0]);
      return { ids, kind: "insert", typeText: true, note: at >= 0 ? `đã viết lại phần “${short(textOfBlock(blocks[at]), 40)}”: ${ids.length} khối` : `đã thêm phần mới cuối bài: ${ids.length} khối` };
    }),
    // ---- bảng (đúng lệnh của thanh công cụ bảng)
    "table.add_row"(o, i, label) {
      const given: unknown[] = Array.isArray(o.cells) ? o.cells : typeof o.cells === "string" ? [o.cells] : [];
      return tableEdit(o, i, label, (t, docId) => {
        // The outline shows a row as "a | b | c": a model that copies that line into one cell means one text per column
        const filled = given.filter((x) => str(x).trim());
        const line = filled.length === 1 ? str(filled[0]).trim().replace(/^\||\|$/g, "").split("|").map((x) => x.trim()) : [];
        const texts = line.length > 1 && line.length <= tableSize(t).cols ? line : given;
        const before = o.before !== undefined;
        const r = before ? rowIndex(t, o.before, 0) : rowIndex(t, o.after, (t.content?.length ?? 1) - 1);
        const old = new Set((t.content ?? []).map((x) => x.id));
        if (r < 0) addRow(store, { table: t, row: 0, col: 0, docId }, false); else addRow(store, { table: t, row: r, col: 0, docId }, !before);
        const nt = fresh(t.id);
        const at = (nt.content ?? []).findIndex((x) => !old.has(x.id));
        const notes = fill(nt.content![at].content ?? [], texts);
        // Nêu tên cột còn trống để AI xếp nốt dữ liệu người dùng đã cho, không dồn cả vào ô đầu
        const head = hasHeaderRow(t) && texts.length ? (nt.content![0].content ?? []) : [];
        const empty = head.filter((h, n) => cellText(h).trim() && !cellText(fresh(t.id).content![at].content?.[n] ?? h).trim()).map((h) => cellText(h).trim());
        if (empty.length) notes.push(say(`cột còn trống: ${empty.join(", ")}`, `empty columns: ${empty.join(", ")}`));
        return `dòng ${at + 1}: ${rowLine(fresh(t.id), at)}${notes.length ? " — " + notes.join("; ") : ""}`;
      });
    },
    // Sắp xếp dòng theo một cột (giá tăng / giảm, tên A→Z): đổi chỗ cả dòng, ô và định dạng đi theo; dòng tiêu đề đứng yên
    "table.sort"(o, i, label) {
      return tableEdit(o, i, label, (t, docId) => {
        const column = colIndex(t, o.column ?? o.by, -1);
        if (column < 0) err("thiếu cột để sắp xếp");
        const rows = t.content ?? [];
        const head = hasHeaderRow(t) ? 1 : 0;
        if (rows.slice(head).some((r) => (r.content ?? []).some((c) => Number(c.attrs.rowspan ?? 1) > 1))) err("bảng có ô gộp theo dòng: tách ô trước khi sắp xếp");
        const desc = /^(desc|giam|giam dan|z a|cao xuong thap|lon xuong nho|descending)$/.test(fold(str(o.order ?? o.dir ?? "asc")));
        const body = rows.slice(head).map((r, n) => ({ r, n, text: cellText(cellAt(t, head + n, column)?.node ?? r) }));
        const numeric = body.filter((x) => x.text.trim()).every((x) => Number.isFinite(price(x.text)));
        const collator = new Intl.Collator(k.lang.startsWith("vi") ? "vi" : "en", { sensitivity: "base", numeric: true });
        const sorted = [...body].sort((a, b) => {
          if (!a.text.trim() || !b.text.trim()) return (a.text.trim() ? 0 : 1) - (b.text.trim() ? 0 : 1) || a.n - b.n; // ô trống xuống cuối
          const d = numeric ? price(a.text) - price(b.text) : collator.compare(a.text, b.text);
          return (desc ? -d : d) || a.n - b.n;
        });
        if (sorted.every((x, n) => x.n === n)) return "bảng đã đúng thứ tự này";
        const next = [...rows.slice(0, head), ...sorted.map((x) => x.r)];
        store.commit(docId, mapBlock(store.getState().docs[docId].blocks, t.id, (x) => ({ ...x, content: next })), { select: undefined });
        return `đã sắp ${sorted.length} dòng theo cột ${column + 1} (${desc ? "giảm dần" : "tăng dần"}): ${sorted.map((x) => short(rowLine(t, head + x.n), 24)).join(" / ")}`;
      });
    },
    "table.remove_row"(o, i, label) {
      return tableEdit(o, i, label, (t, docId) => {
        const r = rowIndex(t, o.row ?? o.at, -1);
        if (r < 0) err("thiếu số dòng (row)");
        if ((t.content?.length ?? 0) <= 1) err("bảng chỉ còn một dòng — xoá cả bảng bằng block.remove");
        const line = rowLine(t, r);
        deleteRow(store, { table: t, row: r, col: 0, docId });
        return `đã xoá dòng ${r + 1} (${line})`;
      });
    },
    "table.add_column"(o, i, label) {
      const texts: unknown[] = Array.isArray(o.cells) ? [...o.cells] : [];
      return tableEdit(o, i, label, (t, docId) => {
        if (typeof o.header === "string") {
          // Accept a full grid-height array with an explicit first-cell placeholder as well as body-only cells.
          if (texts.length === t.content?.length && (!str(texts[0]).trim() || fold(str(texts[0])) === fold(o.header))) texts[0] = o.header;
          else texts.unshift(o.header);
        }
        const { cols } = tableSize(t);
        const before = o.before !== undefined || o.after === 0 || o.after === "start";
        const c = o.before !== undefined ? colIndex(t, o.before, 0) : o.after === 0 || o.after === "start" ? 0 : colIndex(t, o.after ?? o.column, cols - 1);
        const old = new Set((t.content ?? []).flatMap((r) => (r.content ?? []).map((x) => x.id)));
        const ref = cellAt(t, 0, c) ?? err(`không có cột ${c + 1}`);
        addColumn(store, { table: t, row: ref.row, col: ref.col, docId }, !before);
        const nt = fresh(t.id);
        const added = (nt.content ?? []).map((r) => (r.content ?? []).find((x) => !old.has(x.id))).filter((x): x is BNode => !!x);
        const notes = fill(added, texts);
        const pos = (nt.content?.[0]?.content ?? []).findIndex((x) => !old.has(x.id));
        return `cột ${pos + 1}: ${added.map((cell) => cellText(fresh(cell.id))).join(" | ")}${notes.length ? " — " + notes.join("; ") : ""}`;
      });
    },
    "table.rename_column"(o, i, label) {
      if (typeof o.text !== "string" || !o.text.trim()) err("thiếu tiêu đề mới");
      return tableEdit(o, i, label, (t) => {
        if (!hasHeaderRow(t)) err("bảng này chưa có hàng tiêu đề");
        const column = colIndex(t, o.column, -1);
        if (column < 0) err("thiếu tên hoặc số cột");
        const header = cellAt(t, 0, column)?.node ?? err("không tìm thấy ô tiêu đề");
        const previous = cellText(header);
        fill([header], [o.text]);
        return `“${short(previous)}” → “${short(o.text)}”`;
      });
    },
    "table.remove_column"(o, i, label) {
      return tableEdit(o, i, label, (t, docId) => {
        const c = colIndex(t, o.column ?? o.at, -1);
        if (c < 0) err("thiếu số cột (column)");
        if (tableSize(t).cols <= 1) err("bảng chỉ còn một cột — xoá cả bảng bằng block.remove");
        const ref = cellAt(t, 0, c) ?? err(`không có cột ${c + 1}`);
        const head = cellText(ref.node);
        deleteColumn(store, { table: t, row: ref.row, col: ref.col, docId });
        return `đã xoá cột ${c + 1}${head ? ` (${head})` : ""}`;
      });
    },
    "table.set_cell"(o, i, label) {
      if (typeof o.text !== "string") err("thiếu text");
      return tableEdit(o, i, label, (t) => {
        let cell: BNode;
        let where = "";
        if (typeof o.cell === "string") {
          cell = block(o.cell);
          if (!["tableCell", "tableHeader"].includes(cell.type) || !k.docOf(cell.id).ancestors.includes(t.id))
            err("ô không thuộc bảng này");
        }
        else {
          const r = rowIndex(t, o.row, -1), c = colIndex(t, o.column, -1);
          if (r < 0 || c < 0) err("cần row và column");
          cell = (cellAt(t, r, c) ?? err(`không có ô dòng ${r + 1} cột ${c + 1}`)).node;
          // Ghi rõ ô nào (chữ đầu dòng, tên cột) để AI thấy ngay nếu chọn nhầm dòng
          where = ` (dòng ${r + 1} “${short(cellText(t.content?.[r]?.content?.[0] ?? cell), 30)}”, cột ${c + 1} “${short(cellText(t.content?.[0]?.content?.[c] ?? cell), 20)}”)`;
        }
        const was = cellText(cell);
        k.keepFilled(o, cell.id);
        fill([cell], [o.text]);
        return `ô${where}: “${short(was, 30)}” → “${short(o.text)}”`;
      });
    },
    "table.clear_cells"(o, i, label) {
      return tableEdit(o, i, label, (t) => {
        const { cells } = selectedCells(t, o);
        for (const cell of cells) {
          k.editable(cell.id, false);
          for (const child of cell.content ?? []) {
            k.editable(child.id, false);
            if (!store.canRemove(child.id)) err("nội dung ô đang khoá");
          }
        }
        clearCells(store, t, cells.map((cell) => cell.id));
      });
    },
    "table.merge"(o, i, label) {
      return tableEdit(o, i, label, (t, docId) => {
        // "gộp cột 2 và 3": không chỉ dòng nào = gộp ở mọi dòng
        const span: unknown[] | null = Array.isArray(o.columns) && o.columns.length >= 2 ? [o.columns[0], o.columns[o.columns.length - 1]]
          : o.row === undefined && o.column !== undefined && o.endColumn !== undefined && o.endRow === undefined ? [o.column, o.endColumn] : null;
        if (span) {
          const a = colIndex(t, span[0], -1), b = colIndex(t, span[1], -1);
          if (a < 0 || b < 0 || a === b) err("cần hai cột khác nhau để gộp", "invalid_value");
          const [from, to] = [Math.min(a, b), Math.max(a, b)];
          let done = 0;
          for (let r = 0; r < (t.content?.length ?? 0); r++) {
            const now = fresh(t.id);
            const x = cellAt(now, r, from), y = cellAt(now, r, to);
            if (!x || !y || x.node.id === y.node.id) continue;
            const rect = cellRect(now, x.node.id, y.node.id)!;
            for (const cell of cellsInRect(now, rect)) { k.editable(cell.id, true); if (!store.canRemove(cell.id)) err("ô đang khoá", "locked"); }
            mergeRange(store, now, docId, rect);
            done++;
          }
          return `đã gộp cột ${from + 1}–${to + 1} ở ${done} dòng (chữ của các ô nằm chung trong ô gộp)`;
        }
        if (o.endRow !== undefined || o.endColumn !== undefined) {
          const { rect, cells } = selectedCells(t, o);
          if (cells.length < 2) err("cần chọn ít nhất hai ô để gộp");
          for (const cell of cells) {
            k.editable(cell.id, true);
            if (!store.canRemove(cell.id)) err("ô đang khoá");
          }
          mergeRange(store, t, docId, rect);
          return;
        }
        const r = rowIndex(t, o.row, 0), c = colIndex(t, o.column, 0);
        const ref = cellAt(t, r, c) ?? err("không có ô này");
        const dir = o.dir === "down" || o.direction === "down" ? "down" : "right";
        const ctx = { table: t, row: ref.row, col: ref.col, docId };
        if (!canMerge(ctx, dir)) err(`ô dòng ${r + 1} cột ${c + 1} không gộp ${dir === "down" ? "xuống dưới" : "sang phải"} được (ô kế bên lệch cỡ hoặc hết bảng)`);
        mergeCells(store, ctx, dir);
        return `đã gộp ô dòng ${r + 1} cột ${c + 1} ${dir === "down" ? "với ô dưới" : "với ô bên phải"}`;
      });
    },
    "table.split"(o, i, label) {
      return tableEdit(o, i, label, (t, docId) => {
        // Không chỉ ô nào = tách mọi ô đang gộp
        if (o.row === undefined && o.column === undefined) {
          let done = 0;
          for (let guard = 0; guard < 200; guard++) {
            const now = fresh(t.id);
            const merged = (now.content ?? []).flatMap((r) => r.content ?? []).find((c) => Number(c.attrs.colspan ?? 1) > 1 || Number(c.attrs.rowspan ?? 1) > 1);
            if (!merged) break;
            const rect = cellRect(now, merged.id, merged.id)!;
            splitCell(store, { table: now, row: rect.r0, col: rect.c0, docId });
            done++;
          }
          if (!done) err("bảng không có ô gộp nào", "no_change");
          return `đã tách ${done} ô gộp`;
        }
        const r = rowIndex(t, o.row, 0), c = colIndex(t, o.column, 0);
        const ref = cellAt(t, r, c) ?? err("không có ô này");
        const ctx = { table: t, row: ref.row, col: ref.col, docId };
        if (!canSplit(ctx)) err("ô này không phải ô gộp");
        const text = cellText(ref.node);
        splitCell(store, ctx);
        return text ? `đã tách ô; chữ “${text.slice(0, 80)}” vẫn nằm hết ở ô đầu, ô còn lại trống: muốn chia chữ thì table.set_cell từng ô` : "đã tách ô";
      });
    },
    "table.header_row"(o, i, label) {
      return tableEdit(o, i, label, (t, docId) => {
        const on = o.on !== false && fold(str(o.on)) !== "false";
        if (hasHeaderRow(t) === on) return on ? "bảng đã có hàng tiêu đề" : "bảng không có hàng tiêu đề";
        toggleHeaderRow(store, { table: t, row: 0, col: 0, docId });
        return on ? "dòng 1 thành hàng tiêu đề" : "bỏ hàng tiêu đề";
      });
    },
    "table.paint"(o, i, label) {
      const t = tableOf(o);
      k.editable(t.id, true);
      const by = o.by === "row" || o.by === "column" ? o.by : "cell";
      const rows = Array.isArray(o.rows) ? o.rows.map((r: unknown) => rowIndex(t, r, -1)) : o.row !== undefined ? [rowIndex(t, o.row, -1)] : null;
      const cols = Array.isArray(o.columns) ? o.columns.map((c: unknown) => colIndex(t, c, -1)) : o.column !== undefined ? [colIndex(t, o.column, -1)] : null;
      const groups = new Map<string, BNode[]>();
      const seen = new Set<string>();
      if (o.rules !== undefined) {
        const { rules, by: _by, ...rest } = o;
        const { hits, scaled } = matchRules(rules, [...new Set<BNode>((cols ?? err("thiếu cột để so số", "invalid_value")).flatMap((c: number): BNode[] =>
          (t.content ?? []).flatMap((_, r): BNode[] => { const cell = r < (hasHeaderRow(t) ? 1 : 0) || (rows && !rows.includes(r)) ? undefined : cellAt(t, r, c)?.node; return cell ? [cell] : []; })))]);
        let done: CommandApplied | undefined;
        for (const [rule, cells] of hits) done = this["table.paint"]({ ...rest, rows: undefined, row: undefined, columns: undefined, column: undefined,
          cells: cells.map((x) => x.id), background: rule.background ?? rule.marks?.background, color: rule.color ?? rule.marks?.color }, i, label);
        return { ...done!, note: [`đã tô ${[...hits.values()].flat().length} ô`, scaled].filter(Boolean).join("; ") };
      }
      const targetId = o.table ?? o.id;
      const only = pickedCells(t, o) ?? (targetId !== t.id &&
        ["tableCell", "tableHeader"].includes(store.block(targetId)?.type ?? "") ? new Set([targetId]) : null);
      const width = tableSize(t).cols;
      // Theo cột = các ô dữ liệu, như table.mark; hàng tiêu đề chỉ khi nêu dòng đó hoặc header:true
      const skipHead = !!cols && !rows && !only && o.header !== true && hasHeaderRow(t);
      for (let r = skipHead ? 1 : 0; r < (t.content?.length ?? 0); r++) for (let c = 0; c < width; c++) {
        const cell = cellAt(t, r, c)?.node;
        if (!cell || seen.has(cell.id) || (only && !only.has(cell.id)) || (rows && !rows.includes(r)) || (cols && !cols.includes(c))) continue;
        seen.add(cell.id);
        const key = by === "row" ? `r${r}` : by === "column" ? `c${c}` : cell.id;
        groups.set(key, [...(groups.get(key) ?? []), cell]);
      }
      if (!groups.size || (only && seen.size !== only.size)) err("không tìm đủ các ô cần tô trong bảng", "invalid_value");
      const colorList = (input: unknown) => {
        if (input === undefined || input === null) return null;
        const auto = input === "auto" || /^(mỗi|khác nhau|nhiều màu)/i.test(str(input));
        const list = auto ? [] : Array.isArray(input) ? input : [input];
        return { distinct: auto || Array.isArray(input), values: list.map((x) => {
          const v = normalizeValue({ key: "color", label: "Màu", kind: "color", tab: "style", target: "style" }, x, k.brand);
          if ("error" in v) return err(v.error, "invalid_value");
          return hexColor(String(realColor(v.value)));
        }) };
      };
      const backgrounds = colorList(o.background);
      const texts = colorList(o.color);
      if (!backgrounds && !texts) err("cần background hoặc color", "invalid_value");
      const bare: string[] = [];
      const usedBg = new Set<string>(), usedText = new Set<string>();
      const reservedBg = new Set(backgrounds?.values), reservedText = new Set(texts?.values);
      for (const [n, cells] of [...groups.values()].entries()) {
        const preferredBg = backgrounds?.values[backgrounds.distinct ? n : 0];
        let bg = preferredBg;
        if (backgrounds?.distinct && (!bg || usedBg.has(bg))) {
          for (let candidate = n; ; candidate++) {
            bg = pastel(candidate);
            if (candidate >= 864) bg = "#" + ((candidate * 2654435761) & 0xffffff).toString(16).padStart(6, "0");
            if (!usedBg.has(bg) && !reservedBg.has(bg)) break;
          }
        }
        if (bg) usedBg.add(bg);
        const bases = cells.map(cell => bg ?? hexColor(str(pathGet(cell.attrs.style, "color.background")
          ?? pathGet(t.attrs.style, "color.background") ?? "#ffffff")));
        const preferredText = texts?.values[texts.distinct ? n : 0];
        const fg = texts ? distinctColor(preferredText ?? null, value => (!texts.distinct || !usedText.has(value))
          && (value === preferredText || !reservedText.has(value)) && bases.every(base => contrast(base, value) >= 4.5), n) : undefined;
        if (fg) usedText.add(fg);
        for (const [index, cell] of cells.entries()) {
          const now = () => store.block(cell.id)!;
          if (bg) apply(now(), { slot: "style", path: "color.background" }, bg, "all", label, i, "style", "");
          const own = hexColor(str(pathGet(now().attrs.style, "color.text")));
          const base = bases[index];
          // Chỉ tô nền: màu chữ đã đặt riêng trong ô mà vẫn đọc rõ thì giữ nguyên
          const inked = leaves(cell).flatMap((b) => marksAt(b.inline).map((m) => m.color));
          if (!texts && inked.some(Boolean) && inked.every((x) => typeof x !== "string" ? !own || contrast(base, own) >= 3 : /^#/.test(x) && contrast(base, hexColor(x)) >= 3)) continue;
          const want = fg ?? (texts || (bg && !(own && contrast(base, own) >= 4.5))
            ? distinctColor(preferredText ?? (contrast(base, "#1f2937") >= 4.5 ? "#1f2937" : "#ffffff"), value => contrast(base, value) >= 4.5, n) : undefined);
          if (want) apply(now(), { slot: "style", path: "color.text" }, want, "all", label, i, "style", "");
        }
      }
      // Ô riêng của bảng (kẻ sọc, nền / chữ tiêu đề…) mạnh hơn màu của từng ô: gỡ để màu vừa tô hiện ra
      const covering = [...(backgrounds ? ["tableStripe", "tableStripeOdd", "tableHeaderBg", "tableFootBg"] : []), ...(texts ? ["tableCellColor", "tableHeaderColor"] : [])]
        .filter((key) => !only && !(skipHead && key.startsWith("tableHeader")) && fresh(t.id).attrs[key] !== undefined);
      if (covering.length) k.ops.set({ id: t.id, attrs: Object.fromEntries(covering.map((key) => [key, null])) }, i, label);
      for (const key of covering) bare.push(key);
      return { ids: [t.id], kind: "attrs", keys: ["content"], tab: "style", note: `đã tô ${by === "cell" ? `${seen.size} ô` : `${groups.size} ${by === "row" ? "dòng" : "cột"} (số ${[...groups.keys()].map(key => +key.slice(1) + 1).join(", ")}${by === "row" && hasHeaderRow(t) ? "; dòng 1 là tiêu đề" : ""})`}${bare.length ? "; đã gỡ màu chung của bảng đang che" : ""}` };
    },
    "table.row_height"(o, i, label) {
      return tableEdit(o, i, label, (t, docId) => {
        const list: unknown[] = Array.isArray(o.rows) ? o.rows : [o.row];
        const indexes = list.map((r) => rowIndex(t, r, -1));
        if (indexes.some((r) => r < 0)) err("thiếu số dòng (row)", "invalid_value");
        let blocks = store.getState().docs[docId].blocks;
        const notes: string[] = [];
        for (const r of indexes) {
          const row = t.content![r];
          const now = Number(row.attrs.height) || 40;
          let height: number | undefined;
          if (o.height === null) height = undefined;
          else if (o.height !== undefined) {
            const v = normalizeValue({ key: "height", label: "Cao", kind: "length", tab: "style", target: "style" }, o.height);
            const px = "error" in v ? NaN : parseFloat(String(v.value));
            if (!Number.isFinite(px) || ("value" in v && !String(v.value).endsWith("px"))) err("chiều cao dòng tính bằng px (vd 64)", "invalid_value");
            height = Math.round(px);
          } else height = now + (Number.isFinite(Number(o.by)) && o.by !== undefined ? Math.round(Number(o.by)) : 24);
          if (height !== undefined) height = Math.min(1200, Math.max(16, height));
          blocks = mapBlock(blocks, row.id, (x) => ({ ...x, attrs: Object.fromEntries(Object.entries({ ...x.attrs, height }).filter(([, v]) => v !== undefined)) }));
          notes.push(`dòng ${r + 1} cao ${height === undefined ? "mặc định" : `${height}px`}`);
        }
        store.commit(docId, blocks, { structural: false, select: undefined });
        return notes.join(", ");
      });
    },
    "table.fill_empty"(o, i, label) {
      return tableEdit(o, i, label, (t) => {
        const texts: unknown[] = Array.isArray(o.texts) ? o.texts : [];
        const head = hasHeaderRow(t) ? 1 : 0;
        const empty: BNode[] = [];
        const seen = new Set<string>();
        (t.content ?? []).forEach((_, r) => Array.from({ length: tableSize(t).cols }, (_x, c) => {
          const cell = cellAt(t, r, c)?.node;
          if (!cell || seen.has(cell.id)) return;
          seen.add(cell.id);
          if ((cell.content ?? []).every((x) => x.type === "paragraph" && !x.inline?.length)) empty.push(cell);
        }));
        if (!empty.length) err("bảng không còn ô trống", "no_change");
        const sample = (cell: BNode) => {
          const r = (t.content ?? []).findIndex((row) => (row.content ?? []).some((c) => c.id === cell.id));
          const c = cellRect(t, cell.id, cell.id)!.c0;
          if (r < head) return `Cột ${c + 1}`;
          const title = head ? cellText(cellAt(t, 0, c)?.node ?? cell).trim() : "";
          return title ? `${title} mẫu` : "Nội dung mẫu";
        };
        const at = (cell: BNode) => cellRect(t, cell.id, cell.id)!;
        // Bảng chưa bật hàng tiêu đề vẫn hay ghi tên cột ở dòng đầu
        const colName = (cell: BNode) => (at(cell).r0 ? cellText(cellAt(t, 0, at(cell).c0)?.node ?? cell).trim() : "") || String(at(cell).c0 + 1);
        const nameOf = (cell: BNode) => `${colName(cell)} của ${short(cellText(cellAt(t, at(cell).r0, 0)?.node ?? cell).trim() || `dòng ${at(cell).r0 + 1}`, 24)}`;
        const named = empty.slice(0, 40).map(nameOf);
        const blank = (x: unknown) => typeof x !== "string" && typeof x !== "number" || !String(x).trim();
        const given = new Map<string, unknown>();
        for (const c of Array.isArray(o.cells) ? o.cells as Array<Record<string, unknown>> : []) {
          const id = cellAt(t, rowIndex(t, c.row, -1), colIndex(t, c.column, -1))?.node.id;
          if (id && !blank(c.text)) given.set(id, c.text);
        }
        // Chữ xếp theo thứ tự thì AI hay đếm lệch (giá rơi vào cột ghi chú): bảng nhiều cột trống phải ghi rõ hàng + cột
        const oneColumn = new Set(empty.map((c) => at(c).c0)).size === 1;
        if (texts.length && !texts.some(blank) && (texts.length === 1 || oneColumn && texts.length === empty.length)) empty.forEach((c, n) => given.set(c.id, texts[n % texts.length]));
        else if (!blank(o.text)) empty.forEach((c) => { if (!given.has(c.id)) given.set(c.id, o.text); });
        const missing = empty.filter((c) => !given.has(c.id));
        if (missing.length && empty.length <= 40)
          err(`gửi lại kèm cells, điền text thật cho đủ các ô: ${JSON.stringify(missing.map((c) => ({ row: at(c).r0 + 1, column: colName(c), text: "" })))} (${missing.map(nameOf).join(", ")})`);
        const wrote = empty.map((cell) => given.get(cell.id) ?? sample(cell));
        fill(empty, wrote);
        const now = named.map((n, k) => `${n} = “${short(String(wrote[k]), 30)}”`).join(", ");
        return `đã điền ${empty.length} ô trống, ô có chữ giữ nguyên: ${now}`;
      });
    },
    "table.insert"(o, i, label) {
      const t = tableOf(o);
      k.editable(t.id, true);
      const head = hasHeaderRow(t) ? 1 : 0;
      const col = o.column === undefined ? -1 : colIndex(t, o.column, -1), row = o.row === undefined ? -1 : rowIndex(t, o.row, -1);
      const isEmpty = (c: BNode) => (c.content ?? []).every((x) => x.type === "paragraph" && !x.inline?.length);
      let target = row >= 0 && col >= 0 ? cellAt(t, row, col)?.node : undefined;
      if (!target) {
        const spots: BNode[] = [];
        for (let r = row >= 0 ? row : head; r < (row >= 0 ? row + 1 : t.content!.length); r++)
          for (let c = col >= 0 ? col : 0; c < (col >= 0 ? col + 1 : tableSize(t).cols); c++) { const x = cellAt(t, r, c)?.node; if (x) spots.push(x); }
        target = spots.find(isEmpty) ?? spots[0];
      }
      if (!target) err("không có ô nào phù hợp", "invalid_value");
      const { table: _t, row: _r, column: _c, id: _id, op: _op, block, ...rest } = o;
      const warnings: string[] = [];
      const made = spec(isObjLike(block) ? block : rest, warnings);
      const wasEmpty = isEmpty(target!) ? (target!.content ?? []).map((x) => x.id) : [];
      const r = k.ops.insert({ parent: target!.id, index: target!.content?.length ?? 0, block: made }, i, label);
      if (wasEmpty.length) k.ops.remove({ ids: wasEmpty }, i, label);
      const at = cellRect(fresh(t.id), target!.id, target!.id)!;
      const appended = wasEmpty.length ? "" : say("; đã thêm sau nội dung có sẵn", "; appended after the existing content");
      return { ids: r.ids, kind: "insert", warnings: [...warnings, ...(r.warnings ?? [])], note: `đã đặt ${registry.get(made.type ?? "")?.title ?? made.type} vào ô dòng ${at.r0 + 1}, cột ${at.c0 + 1} (id ${r.ids[0]})${appended}` };
    },
    // ---- danh sách
    "list.add_item"(o, i, label) {
      const list = listOf(o);
      // Mục có thể kèm mục con: {"text":"Pudding","children":["Trân châu"]}
      const given: unknown[] = Array.isArray(o.items) ? o.items : [{ text: o.text, children: o.children }];
      const kids = (item: unknown): unknown[] => isObjLike(item) && Array.isArray((item as any).children) ? (item as any).children : [];
      const said = (item: unknown): string => str(isObjLike(item) ? (item as any).text : item);
      const node = (item: unknown, type: string): any => ({ type: "listItem", children: [{ type: "paragraph", text: said(item) },
        ...(kids(item).length ? [{ type, children: kids(item).map((kid) => node(kid, type)) }] : [])] });
      const shown = (items: unknown[]): string => items.map((item) => short(said(item), 40) + (kids(item).length ? ` (con: ${shown(kids(item))})` : "")).join(" | ");
      const texts = given.map(said);
      if (list.type === "iconList") {
        if (given.some((item) => kids(item).length)) err("danh sách biểu tượng không có mục con", "explained");
        const items = iconItems(list);
        const at = o.after === undefined || o.after === "last" ? items.length : o.after === 0 || o.after === "start" ? 0 : Math.min(items.length, Number(o.after) || items.length);
        const next = [...items.slice(0, at), ...texts.map((text) => ({ text })), ...items.slice(at)];
        const r = k.ops.set({ id: list.id, attrs: { items: next } }, i, label);
        return { ...r, note: `danh sách có ${next.length} mục` };
      }
      let parent = list, index = list.content?.length ?? 0;
      // Mục con của một mục ("thêm con của Pudding"): vào danh sách con của mục đó (chưa có thì tạo, cùng kiểu danh sách)
      const under = o.under ?? o.parentItem ?? o.child_of ?? o.childOf;
      if (under !== undefined) {
        const x = itemOf(list, under);
        const sub = subList(x.item);
        if (!sub) {
          const r = k.ops.insert({ parent: x.item.id, index: x.item.content?.length ?? 1, block: { type: x.list.type, children: given.map((item) => node(item, x.list.type)) } }, i, label);
          const made = store.block(r.ids[0])?.content?.map((c) => c.id) ?? r.ids;
          return { ids: made, kind: "insert", note: `mục con của “${short(textOfBlock(x.item), 30)}”: ${shown(given)}` };
        }
        parent = sub; index = sub.content?.length ?? 0;
      }
      else if (o.before !== undefined) { const x = itemOf(list, o.before); parent = x.list; index = x.index; }
      else if (o.after === 0 || o.after === "start") index = 0;
      else if (o.after !== undefined && o.after !== "last") { const x = itemOf(list, o.after); parent = x.list; index = x.index + 1; }
      const made: string[] = [];
      const host = under === undefined ? undefined : itemOf(list, under).item;
      given.forEach((item, n) => {
        const r = k.ops.insert({ parent: parent.id, index: index + n, block: node(item, parent.type) }, i, label);
        made.push(r.ids[0]);
      });
      // Nói rõ đứng cạnh mục nào để AI tự thấy khi đặt nhầm chỗ
      const row = store.block(parent.id)?.content ?? [];
      const near = (n: number) => `“${short(textOfBlock(row[n].content?.[0] ?? row[n]), 30)}”`;
      const spot = row.length <= made.length ? "" : index + made.length >= row.length ? ` (cuối danh sách, sau ${near(index - 1)})`
        : index === 0 ? ` (ĐẦU danh sách, trước ${near(made.length)})` : ` (giữa ${near(index - 1)} và ${near(index + made.length)})`;
      return { ids: made, kind: "insert", note: `mục ${index + 1}${texts.length > 1 ? `–${index + texts.length}` : ""}${spot}${host ? ` trong “${short(textOfBlock(host.content?.[0] ?? host), 30)}”` : ""}: ${shown(given)}` };
    },
    "list.remove_item"(o, i, label) {
      const list = listOf(o);
      if (list.type === "iconList") {
        const items = iconItems(list);
        const n = Number(o.item) - 1;
        if (!(n >= 0 && n < items.length)) err(`danh sách có ${items.length} mục`);
        return k.ops.set({ id: list.id, attrs: { items: items.filter((_, x) => x !== n) } }, i, label);
      }
      const x = itemOf(list, o.item ?? o.at);
      if ((x.list.content?.length ?? 0) <= 1 && x.list.id === list.id) err("danh sách chỉ còn một mục — xoá cả danh sách bằng block.remove");
      const text = textOfBlock(x.item);
      const r = k.ops.remove({ ids: [x.item.id] }, i, label);
      return { ...r, note: `đã xoá mục “${short(text, 40)}”` };
    },
    "list.set_item"(o, i, label) {
      const list = listOf(o);
      if (list.type === "iconList" || o.icon !== undefined) {
        const convert = list.type !== "iconList";
        const entries = list.content ?? [];
        const items = convert ? entries.map((item) => {
          if (item.content?.length !== 1 || item.content[0].type !== "paragraph")
            return err(say("Không thể đổi biểu tượng vì danh sách có mục con hoặc mục chứa nhiều khối chữ.",
              "I can’t change the icon because the list has nested items or an item with multiple blocks."), "unsupported_structure");
          k.editable(item.id, true);
          const p = item.content[0];
          if (p.inline?.some(node => node.type !== "text" && node.type !== "hardBreak"))
            err(say("Không thể đổi biểu tượng vì một mục có ảnh hoặc nội dung không phải chữ.",
              "I can’t change the icon because an item contains an image or other non-text content."), "unsupported_structure");
          k.editable(p.id, true);
          const links = p.inline?.map(n => n.marks?.find(m => m.type === "link")?.attrs?.href);
          const href = links?.[0];
          const textColor = p.inline?.[0]?.marks?.find(m => m.type === "textStyle")?.attrs?.color;
          const uniform = textColor && p.inline?.every(n => n.marks?.find(m => m.type === "textStyle")?.attrs?.color === textColor);
          const color = uniform ? textColor : pathGet(p.attrs.style, "color.text") ?? pathGet(item.attrs.style, "color.text");
          return { text: p.inline?.map(node => node.type === "hardBreak" ? "\n" : node.text ?? "").join("") ?? "", icon: "dot", ...(typeof color === "string" ? { textColor: color } : {}),
            ...(typeof href === "string" && isSafeUrl(href) && links?.every(link => link === href) ? { href } : {}) };
        }) : iconItems(list);
        const target = convert ? itemOf(list, o.item) : null;
        const index = target?.index ?? (o.item === "last" ? items.length - 1 : Number(o.item) - 1);
        if (!Number.isInteger(index) || index < 0 || index >= items.length) err(`danh sách có ${items.length} mục`);
        if (target && target.list.id !== list.id)
          err(say("Mục này không thuộc danh sách đã chọn.", "This item is outside the selected list."), "invalid_value");
        const patch: Record<string, unknown> = typeof o.text === "string" ? { text: o.text } : {};
        for (const [key, kind] of [["icon", "icon"], ["color", "color"], ["iconBg", "color"], ["textColor", "color"]] as const) {
          if (o[key] === undefined) continue;
          const v = normalizeValue({ key, label: key === "icon" ? "Biểu tượng" : "Màu", kind, tab: "settings", target: "attr" }, o[key], k.brand);
          if ("error" in v) err(v.error, "invalid_value");
          patch[key] = (v as { value: unknown }).value ?? (convert && key === "icon" ? "dot" : undefined);
        }
        if (!Object.keys(patch).length) err("thiếu chữ, biểu tượng hoặc màu cần đổi", "invalid_value");
        const next = items.map((it, x) => x === index ? Object.fromEntries(Object.entries({ ...it, ...patch }).filter(([, v]) => v !== undefined)) : it);
        if (!convert) return k.ops.set({ id: list.id, attrs: { items: next } }, i, label);
        const loc = k.docOf(list.id);
        if (!canContain(loc.parent?.type ?? null, "iconList"))
          err(say("Không thể dùng danh sách biểu tượng ở vị trí này.", "An icon list can’t go here."), "unsupported_structure");
        const { listMarker, start, ...attrs } = list.attrs;
        commitBlock({ id: list.id, type: "iconList", attrs: { ...attrs, icon: "dot", items: next } }, true);
        const keys = ["type", "items", "content"];
        k.attrsChange(list.id, list, keys, label, i);
        return { ids: [list.id], kind: "attrs", keys, tab: "settings" };
      }
      const x = itemOf(list, o.item);
      const color = o.textColor ?? o.color;
      let painted: CommandApplied | undefined;
      if (color !== undefined) painted = setControl(x.item, { control: "color.text", value: color }, i, label);
      if (painted && typeof o.text !== "string") return painted;
      if (typeof o.text !== "string") err("thiếu chữ hoặc màu cần đổi");
      const id = writeText(x.item, o.text, label, i);
      return { ids: [id], kind: "attrs", keys: ["text"], typeText: true, note: `mục = “${short(o.text)}”` };
    },
    "list.paint"(o, i, label) {
      const list = listOf(o);
      const icons = list.type === "iconList" ? iconItems(list) : null;
      const entries = list.content ?? [];
      const count = icons?.length ?? entries.length;
      if (!count) err(say("Danh sách đang trống.", "The list is empty."), "no_change");
      const normalize = (input: unknown) => {
        const color = normalizeValue({ key: "color", label: "Color", kind: "color", tab: "style", target: "style" }, input, k.brand);
        if ("value" in color && typeof color.value === "string") {
          const hex = realColor(color.value)!.toLowerCase();
          if (/^#[0-9a-f]{6}$/.test(hex)) return hex;
          if (/^#[0-9a-f]{3}$/.test(hex)) return "#" + [...hex.slice(1)].map(c => c + c).join("");
        }
        return null;
      };
      const ancestors = k.docOf(list.id).ancestors.map((id) => store.block(id)!);
      if (ancestors.some(node => pathGet(node.attrs.style, "textGradient")))
        err(say("Chữ chuyển màu của khối chứa đang che màu chữ của danh sách.",
          "Gradient text on the surrounding block covers the list’s text colors."), "covered");
      const backgrounds = (nodes: BNode[], device: Device) => {
        let base = "#ffffff";
        for (const node of nodes) {
          const style = normalizeStyle(node.attrs.style);
          const bg = style?.background;
          const props = ownCssProps(style?.customCss);
          if (style?.gradient || bg?.image || bg?.video || bg?.overlay || bg?.overlayGradient || bg?.overlayImage
              || props.has("background") || props.has("background-color") || props.has("background-image"))
            err(say("Không xác định được màu chữ dễ đọc trên nền ảnh, nền chuyển màu hoặc nền tùy chỉnh.",
              "I can’t verify readable text on an image, gradient, or custom background."), "covered");
          let raw: string | undefined;
          for (const breakpoint of DEVICES.slice(0, DEVICES.indexOf(device) + 1))
            raw = deviceValue(bg?.color, breakpoint) ?? deviceValue(style?.color?.background, breakpoint) ?? raw;
          if (raw && raw !== "transparent") base = normalize(raw) ?? err(say("Không xác định được màu nền.", "I can’t determine the background color."), "covered");
        }
        return base;
      };
      const used = new Set<string>();
      const explicit: unknown[] | null = Array.isArray(o.colors) ? o.colors : null;
      if (o.colors !== "auto" && !explicit) err(say("Cần bảng màu hoặc chọn màu tự động.", "Supply colors or use automatic colors."), "invalid_value");
      const preferred = (explicit ?? []).map(value => normalize(value) ?? err(say("Có màu không hợp lệ.", "A color is invalid."), "invalid_value"));
      const reserved = new Set(preferred);
      const paints = Array.from({ length: count }, (_, n) => {
        const entry = entries[n];
        const root = entry ? [...ancestors, list, entry] : [...ancestors, list];
        const paths = entry?.content?.length ? entry.content.map(child => [...root, child]) : [root];
        const bases = paths.flatMap(path => DEVICES.map(device => backgrounds(path, device)));
        const color = distinctColor(preferred[n] ?? null, value => !used.has(value)
          && (value === preferred[n] || !reserved.has(value)) && bases.every(bg => contrast(bg, value) >= 4.5), n);
        if (!color) return err(say("Mỗi mục cần một màu riêng đủ rõ trên nền của mục.",
          "Each item needs a different color with enough contrast against its background."), "invalid_value");
        used.add(color);
        return color;
      });
      if (pathGet(list.attrs.style, "textGradient"))
        apply(list, { slot: "style", path: "textGradient" }, undefined, "all", label, i, "style", "");
      if (icons) return k.ops.set({ id: list.id, attrs: { items: icons.map((item, n) => ({ ...item, textColor: paints[n] })) } }, i, label);
      for (const [n, entry] of entries.entries())
        apply(fresh(entry.id), { slot: "style", path: "color.text" }, paints[n], "all", label, i, "style", "");
      return { ids: [list.id], kind: "attrs", keys: ["content"], tab: "style" };
    },
    "list.indent"(o, i, label) {
      const list = listOf(o);
      const x = itemOf(list, o.item);
      const root = listRoot(list.id);
      k.editable(root.id, true);
      if (x.index === 0) {
        const owner = store.locate(x.list.id)?.parent;
        err(owner?.type === "listItem"
          ? `“${short(textOfBlock(x.item), 30)}” đã là mục con đầu tiên của “${short(textOfBlock({ ...owner, content: owner.content?.slice(0, 1) }), 30)}”; phía trên không còn mục nào cùng cấp để thụt vào`
          : "mục đầu tiên không thụt vào được (cần một mục phía trên)", "explained");
      }
      if (!store.indentItem(x.item.id)) err("không thụt vào được (mục bị khoá)");
      k.attrsChange(root.id, root, ["content"], label, i);
      return { ids: [root.id], kind: "attrs", keys: ["content"], note: "đã thụt vào thành mục con" };
    },
    "list.outdent"(o, i, label) {
      const list = listOf(o);
      const x = itemOf(list, o.item);
      const root = listRoot(list.id);
      k.editable(root.id, true);
      if (!store.outdentItem(x.item.id, false)) err("mục này đã ở cấp ngoài cùng");
      k.attrsChange(root.id, root, ["content"], label, i);
      return { ids: [root.id], kind: "attrs", keys: ["content"], note: "đã đưa ra một cấp" };
    },
  };
}

/** Id các khối lệnh nhắm tới (để bỏ lệnh khi người dùng vừa sửa khối đó, và kiểm trước). */
export function commandTargets(o: Record<string, unknown>): string[] {
  const name = str(o.op);
  // Table/list positions can be display labels or row/item numbers, never block anchors.
  const keys = name.startsWith("table.") || name.startsWith("list.")
    ? ["id", "table", "list", "cell"]
    : ["id", "after", "before", "parent", "inside", "target", "anchor", ...(name === "block.copy_style" ? ["source"] : [])];
  return keys.map((key) => o[key]).concat(Array.isArray(o.ids) ? o.ids : [], treeRefs(o))
    .filter((x): x is string => typeof x === "string" && !!x && x !== "last" && x !== "start" && x !== "end" && x !== "header" && !PREV_REF.test(x.trim()));
}
/** "__PREV__" / "$prev": khối vừa thêm trong lượt (lệnh tự tra lúc chạy). */
const PREV_REF = /^(_*prev(ious)?_*|\$prev|\$last|last_?inserted|_*new_*|\$new)$/i;

/** Thuộc tính của khối ngoài cùng mà AI được kèm theo mẫu. */
const PRESET_ROOT = ["align", "anchor"];
const TREE_KEYS = ["children", "columns", "tabs", "items", "rows", "buttons"];
const TREE_SHORTCUTS = [...TREE_KEYS, "widths", "count", "header", "text", "title", "summary", "name", "level", "href"];

function widthValues(raw: unknown): unknown[] | undefined {
  return Array.isArray(raw) ? raw : typeof raw === "string" ? raw.split(/[,/:]/) : undefined;
}

function liftTreeAttrs(node: Record<string, unknown>, type: string, registry: BlockTypeRegistry) {
  if (!isObjLike(node.attrs)) return node;
  const attributes = registry.get(type)?.attributes;
  const attrs = { ...node.attrs as Record<string, unknown> };
  const result: Record<string, unknown> = { ...node, attrs };
  // "columns": 3 đi kèm children = số cột nói lại, không phải danh sách cột thứ hai
  if (type === "columns" && Array.isArray(node.children) && !Array.isArray(attrs.columns)) delete attrs.columns;
  for (const key of TREE_SHORTCUTS) {
    if (!Object.hasOwn(attrs, key) || attributes?.[key]) continue;
    if (result[key] === undefined) result[key] = attrs[key];
    delete attrs[key];
  }
  return result;
}

export function colorAttrPath(type: string, key: string, registry: BlockTypeRegistry) {
  if (registry.get(type)?.attributes?.[key] || registry.get(type)?.supports?.style === false) return undefined;
  if (key === "color" || key === "color.text") return "color.text";
  if (key === "background" || key === "color.background") return "color.background";
  return undefined;
}

/** Tham chiếu khối có sẵn chỉ nằm ở nút {id} hoặc cách bọc cột cũ bằng chuỗi id. */
function treeRefs(o: Record<string, unknown>, resolve?: (id: string) => string): string[] {
  if (!["block.wrap", "block.insert"].includes(str(o.op))) return [];
  const ids: string[] = [];
  const visit = (node: unknown, legacy = false): void => {
    if (Array.isArray(node)) {
      node.forEach((child, i) => {
        if (legacy && typeof child === "string") { ids.push(child); if (resolve) node[i] = resolve(child); }
        else visit(child, legacy);
      });
    } else if (node && typeof node === "object") {
      const spec = node as Record<string, unknown>;
      if (typeof spec.id === "string" && Object.keys(spec).every((key) => key === "id" || key === "type")) {
        ids.push(spec.id);
        if (resolve) spec.id = resolve(spec.id);
      }
      for (const key of TREE_KEYS) visit(spec[key], legacy && key === "columns");
    }
  };
  for (const key of TREE_KEYS) visit(o[key], key === "columns" && o.op === "block.wrap");
  if (isObjLike(o.block)) visit(o.block, o.op === "block.wrap");
  return ids;
}

/** {id, type} không kèm nội dung, đúng loại của khối đang có = chính khối đó (không phải khối mới trống). */
const isRefTo = (o: Record<string, unknown>, type?: string) => !!type && o.type === type && Object.keys(o).every((key) => key === "id" || key === "type");

const REF_FIELDS = ["id", "after", "before", "parent", "inside", "target", "anchor", "table", "list", "cell"];
export const validCommandAlias = (value: unknown): value is string => typeof value === "string"
  && /^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/.test(value) && !PREV_REF.test(value) && !["last", "start", "end", "header"].includes(value);

export function resolveCommandRefs(o: Record<string, unknown>, aliases: Map<string, string>, previous?: string, registry?: BlockTypeRegistry) {
  const resolve = (id: string) => (PREV_REF.test(id.trim()) ? previous : aliases.get(id)) ?? id;
  const keys = str(o.op).startsWith("table.") || str(o.op).startsWith("list.")
    ? ["id", "table", "list", "cell"] : [...REF_FIELDS, ...(o.op === "block.copy_style" ? ["source"] : [])];
  for (const key of keys) if (typeof o[key] === "string") o[key] = resolve(o[key] as string);
  if (Array.isArray(o.ids)) o.ids = o.ids.map((id) => typeof id === "string" ? resolve(id) : id);
  // Cây có thể là bản gốc do caller giữ để thử lại.
  for (const key of [...TREE_KEYS, "block", "attrs"]) if (o[key] && typeof o[key] === "object") o[key] = structuredClone(o[key]);
  if (registry && ["block.insert", "block.wrap", "table.insert"].includes(str(o.op))) {
    const lift = (node: unknown): unknown => {
      if (Array.isArray(node)) return node.map(lift);
      if (!isObjLike(node)) return node;
      const fields = node as Record<string, unknown>;
      const type = str(fields.type ?? fields.block ?? fields.into);
      const actual = registry.get(type) ?? registry.all().find(t => fold(t.name) === fold(type) || fold(t.title ?? "") === fold(type));
      // Unknown implicit types are normalized later by spec with their parent’s type information.
      const result = actual ? liftTreeAttrs(fields, actual.name, registry) : fields;
      for (const key of [...TREE_KEYS, "block"]) if (result[key] !== undefined) result[key] = lift(result[key]);
      return result;
    };
    Object.assign(o, lift(o));
  }
  treeRefs(o, resolve);
}

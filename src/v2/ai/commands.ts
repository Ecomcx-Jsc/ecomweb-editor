import { coreControlsFor, type BlockAttrSpec, type RichNode } from "@ecomcx/ecomweb-content";
import { messages } from "../../i18n";
import { kindOf, makeBlock, type BNode } from "../core/model";
import { mapBlock } from "../core/ops";
import type { EditorStore } from "../core/store";
import type { BlockTypeRegistry } from "../core/registry";
import { addColumn, addRow, canMerge, canSplit, cellAt, deleteColumn, deleteRow, hasHeaderRow, mergeCells, splitCell, tableSize, toggleHeaderRow } from "../core/tables";
import { RESPONSIVE, pathGet } from "../ui/device-style";
import { inlineNodes } from "../core/markdown";

/**
 * Lệnh ý định cho AI (plan 78): đúng những gì người dùng bấm trong trình soạn — thêm / xoá dòng, cột, ô bảng (core/tables.ts),
 * mục danh sách (store.indentItem…), khối (chèn / xoá / chuyển / nhân bản), chữ, và ô điều khiển của tab Cài đặt / Kiểu dáng / Nâng cao
 * gọi theo nhãn tiếng Việt hoặc khoá. Trình soạn dựng cấu trúc; AI chỉ nói ý. Mỗi lệnh trả kết quả thật (ok / lý do cụ thể).
 */
export const AI_COMMAND_NAMES = [
  "block.insert", "block.remove", "block.move", "block.duplicate", "block.transform", "block.set",
  "text.set", "text.replace", "doc.write", "section.write",
  "table.add_row", "table.remove_row", "table.add_column", "table.remove_column", "table.set_cell", "table.merge", "table.split", "table.header_row",
  "list.add_item", "list.remove_item", "list.set_item", "list.indent", "list.outdent",
] as const;

// ---------------------------------------------------------------- ô điều khiển
export type AiControlKind = "color" | "length" | "enum" | "number" | "boolean" | "text" | "url" | "devices";
export interface AiControl { key: string; label: string; kind: AiControlKind; options?: string[]; perDevice?: boolean; state?: string; tab: "settings" | "style" | "advanced"; target: "attr" | "style" }

/** Trường Kiểu dáng chung (tab Kiểu dáng / Nâng cao của mọi khối có Kiểu dáng): khoá đường dẫn trong style + nhãn. */
const STYLE_FIELDS: Array<[string, string, string, AiControlKind, string[]?]> = [
  ["color.text", "Màu chữ", "Text colour", "color"], ["color.background", "Màu nền", "Background colour", "color"],
  ["fontSize", "Cỡ chữ", "Font size", "length"], ["fontWeight", "Độ đậm chữ", "Font weight", "enum", ["300", "400", "500", "600", "700", "800", "900"]],
  ["fontFamily", "Phông chữ", "Font", "enum", ["body", "heading", "mono"]], ["fontStyle", "Chữ nghiêng", "Italic", "enum", ["normal", "italic"]],
  ["lineHeight", "Giãn dòng", "Line height", "number"], ["letterSpacing", "Giãn chữ", "Letter spacing", "length"],
  ["textAlign", "Căn chữ", "Text align", "enum", ["left", "center", "right", "justify"]],
  ["textTransform", "Chữ hoa / thường", "Letter case", "enum", ["none", "uppercase", "lowercase", "capitalize"]],
  ["textDecoration", "Gạch chữ", "Text decoration", "enum", ["none", "underline", "line-through"]],
  ["link.color", "Màu liên kết", "Link colour", "color"],
  ["border.width", "Độ dày viền", "Border width", "length"], ["border.style", "Kiểu viền", "Border style", "enum", ["solid", "dashed", "dotted"]],
  ["border.color", "Màu viền", "Border colour", "color"], ["radius", "Bo góc", "Corner radius", "length"],
  ["shadow", "Đổ bóng", "Shadow", "enum", ["none", "sm", "md", "lg", "xl"]],
  ["padding", "Khoảng đệm trong", "Padding", "length"], ["margin", "Khoảng cách ngoài", "Margin", "length"],
  ["width", "Chiều rộng", "Width", "length"], ["maxWidth", "Rộng tối đa", "Max width", "length"], ["minHeight", "Cao tối thiểu", "Min height", "length"],
  ["gap", "Khoảng cách giữa các khối con", "Gap", "length"],
  ["hide", "Ẩn trên khổ", "Hide on", "devices"], ["customCss", "CSS riêng", "Custom CSS", "text"],
];
const HOVER_FIELDS = new Set(["color.text", "color.background", "border.color", "shadow"]);
const ADVANCED_FIELDS = new Set(["padding", "margin", "width", "maxWidth", "minHeight", "gap", "hide", "customCss"]);
/** Thuộc tính sửa ở chỗ khác / dữ liệu kỹ thuật (như attr-form). */
const SKIP_ATTRS = new Set(["style", "blockStyle", "bindings", "lock", "templateLock", "metadata", "mediaId", "srcset", "webpSrcset", "images", "links", "colwidth", "colspan", "rowspan", "_v", "id", "items"]);

const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "d").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const str = (v: unknown) => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "");

/** Ô dùng được của một loại khối, theo đúng nguồn của Inspector: thuộc tính block.json, coreControlsFor, trường Kiểu dáng. */
export function aiControls(registry: BlockTypeRegistry, type: string, lang = "vi"): AiControl[] {
  const t = registry.get(type);
  if (!t) return [];
  const en = !lang.startsWith("vi");
  const styleLabels = ((messages("blockStyle", lang) as Record<string, unknown>).attr ?? {}) as Record<string, string>;
  const attrLabels = messages("attrs", lang) as Record<string, unknown>;
  const core = coreControlsFor(type);
  const out: AiControl[] = [];
  for (const [key, spec] of Object.entries(t.attributes ?? {}) as Array<[string, BlockAttrSpec]>) {
    if (SKIP_ATTRS.has(key) || spec.type === "json") continue;
    const c = core[key];
    if (!c && spec.control === "hidden") continue;
    const label = (c && styleLabels[key]) || (spec.label && !spec.label.startsWith("%") ? spec.label : undefined) || str(attrLabels[key]) || key;
    let kind: AiControlKind;
    if (c) kind = c.type === "color" ? "color" : c.type === "length" ? "length" : c.type === "enum" ? "enum" : c.type === "number" ? "number" : c.type === "boolean" ? "boolean" : "text";
    else kind = spec.enum ? "enum" : spec.type === "boolean" ? "boolean" : spec.type === "number" || spec.type === "integer" ? "number" : spec.type === "url" ? "url" : /Color$|Bg$/.test(key) ? "color" : "text";
    const options = c?.type === "enum" ? c.options?.map((o) => (typeof o === "string" ? o : o.value)) : spec.enum?.map(String);
    out.push({ key, label, kind, ...(options?.length ? { options } : {}), ...(c?.responsive ? { perDevice: true } : {}), ...(c?.state ? { state: c.state } : {}),
      tab: c ? (c.tab === "settings" ? "settings" : "style") : "settings", target: "attr" });
  }
  if (t.supports?.style !== false) {
    for (const [key, vi, enLabel, kind, options] of STYLE_FIELDS)
      out.push({ key, label: en ? enLabel : vi, kind, ...(options ? { options } : {}), ...(RESPONSIVE.has(key) ? { perDevice: true } : {}), tab: ADVANCED_FIELDS.has(key) ? "advanced" : "style", target: "style" });
  }
  return out;
}

/** Trường Kiểu dáng chung (một lần trong dàn bài): nhãn=khoá. */
export function aiStyleFields(lang = "vi") {
  const en = !lang.startsWith("vi");
  return STYLE_FIELDS.map(([key, vi, enLabel, kind]) => ({ key, label: en ? enLabel : vi, kind, perDevice: RESPONSIVE.has(key), hover: HOVER_FIELDS.has(key) }));
}

function findControl(list: AiControl[], name: string, state?: string): AiControl | { error: string } {
  const exact = list.filter((c) => c.key === name || c.key.toLowerCase() === name.toLowerCase());
  // Nhãn đủ trước (ô có ngoặc trong nhãn), rồi mới tới nhãn bỏ phần trong ngoặc
  const full = fold(name);
  const byFull = exact.length ? exact : list.filter((c) => fold(c.label) === full);
  const want = fold(name.replace(/\(.*?\)/g, ""));
  const byLabel = byFull.length ? byFull : list.filter((c) => fold(c.label) === want);
  const loose = byLabel.length ? byLabel : want.length > 2 ? list.filter((c) => fold(c.label).includes(want) || want.includes(fold(c.label))) : [];
  if (!loose.length) return { error: `khối này không có ô “${name}”` };
  const pick = loose.filter((c) => (state === "hover" ? c.state === "hover" : !c.state));
  const pool = pick.length ? pick : loose;
  // Cùng nhãn ở ô riêng của khối và ở Kiểu dáng chung: ô riêng thắng (như Inspector đặt ô riêng lên đầu)
  const own = pool.filter((c) => c.target === "attr");
  const final = own.length === 1 ? own : pool;
  if (final.length > 1 && !exact.length) return { error: `“${name}” trùng nhiều ô: ${final.slice(0, 5).map((c) => `${c.label} (${c.key})`).join(", ")} — dùng khoá` };
  return final[0];
}

// ---------------------------------------------------------------- chuẩn hoá giá trị
const COLOR_WORDS: Record<string, string> = {
  "do dam": "#b71c1c", "do tuoi": "#e53935", do: "#e53935", red: "#e53935", "dark red": "#b71c1c", cam: "#fb8c00", orange: "#fb8c00",
  vang: "#fdd835", yellow: "#fdd835", "vang kem": "#fff8e1", "xanh la dam": "#2e7d32", "xanh la cay": "#43a047", "xanh la": "#43a047", green: "#43a047", "dark green": "#2e7d32",
  "xanh duong dam": "#0d47a1", "xanh dam": "#0d47a1", "xanh navy": "#1a237e", navy: "#1a237e", "xanh duong nhat": "#90caf9", "xanh nhat": "#90caf9", "xanh duong": "#1e88e5", "xanh da troi": "#4fc3f7", "xanh ngoc": "#26a69a", xanh: "#1e88e5",
  blue: "#1e88e5", "dark blue": "#0d47a1", "light blue": "#90caf9", teal: "#26a69a", tim: "#8e24aa", purple: "#8e24aa", hong: "#ec407a", pink: "#ec407a",
  nau: "#6d4c41", brown: "#6d4c41", "xam nhat": "#e0e0e0", "xam dam": "#424242", xam: "#9e9e9e", gray: "#9e9e9e", grey: "#9e9e9e", "light gray": "#e0e0e0", "dark gray": "#424242",
  den: "#000000", black: "#000000", trang: "#ffffff", white: "#ffffff", be: "#f5f5dc", beige: "#f5f5dc", kem: "#fffdd0",
};
const COLOR_RE = /^(#[0-9a-f]{3,8}|(rgb|hsl)a?\([\d\s.,%/]{1,40}\))$/i;
const LENGTH_RE = /^(0|-?\d{1,4}(\.\d{1,3})?(px|rem|em|%|vw|vh))$/;
const SIZE_PRESET = /^(xs|sm|md|base|lg|xl|[2-6]xl)$/;
const CLEAR = new Set(["", "mac dinh", "default", "bo", "xoa", "reset", "theo theme", "theo giao dien"]);

export const isClear = (v: unknown) => v === null || v === undefined || (typeof v === "string" && CLEAR.has(fold(v)));

export function normalizeValue(c: AiControl, raw: unknown, brand: Record<string, string> = {}): { value: unknown } | { error: string } {
  if (isClear(raw)) return { value: undefined };
  const s = typeof raw === "string" ? raw.trim() : raw;
  switch (c.kind) {
    case "color": {
      if (typeof s !== "string") return { error: "cần một màu" };
      if (COLOR_RE.test(s)) return { value: s.toLowerCase() };
      const f = fold(s).replace(/^mau /, "");
      const b = Object.keys(brand).find((k) => fold(k) === f || fold(k) === f.replace(/^(mau )?(thuong hieu|chinh) ?/, "") || (/(thuong hieu|mau chinh|brand|primary)/.test(f) && /primary|brand|main|chinh/.test(fold(k))));
      if (b) return { value: brand[b] };
      if (COLOR_WORDS[f]) return { value: COLOR_WORDS[f] };
      if (/^[a-z][a-z0-9-]{0,30}$/.test(s) && brand[s] !== undefined) return { value: s };
      return { error: `“${s}” không phải màu (cần mã như #1a597b, tên màu, hoặc màu của website${Object.keys(brand).length ? ": " + Object.keys(brand).slice(0, 8).join(", ") : ""})` };
    }
    case "length": {
      if (typeof s === "number") return { value: `${s}px` };
      if (typeof s !== "string") return { error: "cần một cỡ (vd 16px)" };
      const t = s.replace(/\s+/g, "").toLowerCase();
      if (LENGTH_RE.test(t) || SIZE_PRESET.test(t)) return { value: t };
      if (/^-?\d{1,4}(\.\d{1,3})?$/.test(t)) return { value: `${t}px` };
      if (isObjLike(raw)) return { value: raw };
      return { error: `“${s}” không phải cỡ (cần số + đơn vị: px, rem, em, %)` };
    }
    case "number": {
      const n = typeof s === "number" ? s : Number(str(s).replace(",", "."));
      return Number.isFinite(n) ? { value: n } : { error: "cần là số" };
    }
    case "boolean": {
      if (typeof s === "boolean") return { value: s };
      const f = fold(str(s));
      if (["true", "co", "bat", "on", "yes", "1"].includes(f)) return { value: true };
      if (["false", "khong", "tat", "off", "no", "0"].includes(f)) return { value: false };
      return { error: "cần bật / tắt" };
    }
    case "enum": {
      const opts = c.options ?? [];
      const v = str(s);
      if (opts.includes(v)) return { value: v };
      const f = fold(v);
      const hit = opts.find((o) => fold(o) === f) ?? opts.find((o) => (ENUM_WORDS[f] ?? []).includes(o));
      if (hit !== undefined) return { value: hit };
      return { error: `“${v}” không có trong lựa chọn: ${opts.join(", ")}` };
    }
    case "devices": {
      const list = (Array.isArray(s) ? s : str(s).split(/[,\s]+/)).map((d) => DEVICE_WORDS[fold(str(d))] ?? str(d)).filter((d) => ["desktop", "tablet", "mobile"].includes(d));
      return list.length ? { value: [...new Set(list)] } : { error: "cần khổ: desktop, tablet, mobile" };
    }
    default: return typeof s === "string" || typeof s === "number" ? { value: String(s) } : { error: "cần là chữ" };
  }
}
const isObjLike = (v: unknown) => !!v && typeof v === "object" && !Array.isArray(v);
const ENUM_WORDS: Record<string, string[]> = {
  giua: ["center", "middle"], "can giua": ["center", "middle"], centre: ["center"], middle: ["center", "middle"], center: ["center", "middle"],
  trai: ["left", "start"], "can trai": ["left", "start"], left: ["start", "left"], start: ["left", "start"],
  phai: ["right", "end"], "can phai": ["right", "end"], right: ["end", "right"], end: ["right", "end"],
  tren: ["top", "start"], top: ["start", "top"], duoi: ["bottom", "end"], bottom: ["end", "bottom"],
  "deu hai ben": ["justify"], "can deu": ["justify"], ngang: ["row", "horizontal"], doc: ["column", "vertical"],
  dam: ["700", "bold"], bold: ["700"], "rat dam": ["800", "900"], thuong: ["400", "normal"], normal: ["400", "normal"], nghieng: ["italic"],
  "chu hoa": ["uppercase"], "in hoa": ["uppercase"], "chu thuong": ["lowercase"], nho: ["sm", "small"], vua: ["md", "medium"], lon: ["lg", "large"], "rat lon": ["xl"],
  "gach chan": ["underline"], "khong": ["none"], "khong co": ["none"], tron: ["circle", "round", "rounded"], vuong: ["square"],
};
const DEVICE_WORDS: Record<string, string> = { "dien thoai": "mobile", phone: "mobile", mobile: "mobile", "may tinh bang": "tablet", tablet: "tablet", "may tinh": "desktop", desktop: "desktop", computer: "desktop", pc: "desktop" };

/** Khổ màn hình của lệnh: "all" (mọi khổ), "desktop" (chỉ máy tính: tablet / điện thoại giữ như đang hiện), "tablet", "mobile". */
export function deviceOf(raw: unknown): "all" | "desktop" | "tablet" | "mobile" {
  const f = fold(str(raw));
  if (!f || f === "all" || f === "base" || f === "moi kho" || f === "tat ca") return "all";
  return (DEVICE_WORDS[f] as "desktop" | "tablet" | "mobile" | undefined) ?? "all";
}
const DEVICE_VI: Record<string, string> = { tablet: "máy tính bảng", mobile: "điện thoại", desktop: "máy tính" };

// ---------------------------------------------------------------- bộ chạy lệnh
export interface CommandKit {
  store: EditorStore;
  registry: BlockTypeRegistry;
  lang: string;
  brand: Record<string, string>;
  err(reason: string): never;
  docOf(id: string): NonNullable<ReturnType<EditorStore["locate"]>>;
  editable(id: string, structural: boolean): NonNullable<ReturnType<EditorStore["locate"]>>;
  attrsChange(id: string, before: BNode, keys: string[], label: string, opIndex: number): void;
  ops: Record<string, (o: any, i: number, label: string) => CommandApplied>;
}
export interface CommandApplied { ids: string[]; kind: "insert" | "move" | "attrs" | "remove"; note?: string; warnings?: string[]; keys?: string[]; tab?: "settings" | "style" | "advanced"; [k: string]: unknown }

const textOfBlock = (b: BNode | undefined): string => {
  if (!b) return "";
  if (b.inline) return b.inline.map((c) => (c.type === "text" ? c.text ?? "" : c.type === "hardBreak" ? " " : "")).join("");
  if (typeof b.attrs.text === "string") return b.attrs.text;
  return (b.content ?? []).map(textOfBlock).filter(Boolean).join(" ");
};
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

export function commandHandlers(k: CommandKit): Record<string, (o: any, i: number, label: string) => CommandApplied> {
  const { store, registry, err } = k;
  const block = (id: unknown, what = "khối"): BNode => (typeof id === "string" && id ? k.docOf(id).block : err(`thiếu id ${what}`));

  /** Vị trí chèn: after / before (id khối), parent + index, to: "start" | "end". */
  const place = (o0: any): { parent: string | null; index: number } => {
    // Cách nói khác của mô hình: {position:"after", id|target|anchor} / {position:"end"}
    const anchor = o0.target ?? o0.anchor ?? o0.id;
    const o = o0.position === "after" && !o0.after ? { ...o0, after: anchor } : o0.position === "before" && !o0.before ? { ...o0, before: anchor }
      : (o0.position === "start" || o0.position === "end") && !o0.to ? { ...o0, to: o0.position } : o0;
    const at = typeof o.after === "string" && o.after ? (() => { const l = k.docOf(o.after); return { parent: l.parent?.id ?? null, index: l.index + 1 }; })() : null;
    const bf = typeof o.before === "string" && o.before ? (() => { const l = k.docOf(o.before); return { parent: l.parent?.id ?? null, index: l.index }; })() : null;
    // Cả after lẫn before mà chỉ hai chỗ khác nhau: không đoán, trả lý do để AI chọn một
    if (at && bf && (at.parent !== bf.parent || at.index !== bf.index)) err(`“after” (${o.after}) và “before” (${o.before}) chỉ hai chỗ khác nhau: chỉ dùng một`);
    if (at) return at;
    if (bf) return bf;
    const parent = typeof o.parent === "string" && o.parent ? o.parent : null;
    const list = parent ? block(parent).content ?? [] : store.getState().docs[store.activeDocId].blocks;
    if (o.to === "start" || o.index === 0) return { parent, index: 0 };
    return { parent, index: Number.isInteger(o.index) ? Math.min(o.index, list.length) : list.length };
  };

  const typeName = (raw: unknown): string => {
    const s = str(raw).trim();
    if (registry.get(s)) return s;
    const f = fold(s);
    const hit = registry.all().find((t) => fold(t.name) === f || fold(t.title ?? "") === f);
    return hit ? hit.name : err(`không có loại khối “${s}”`);
  };

  /** Mô tả khối mới từ ý: chữ, mục danh sách, dòng bảng, nút, cột. Trình soạn dựng phần còn lại. */
  const spec = (o: any): any => {
    const type = typeName(o.type);
    const attrs = isObjLike(o.attrs) ? { ...o.attrs } : {};
    if (type === "heading" && o.level) attrs.level = Number(o.level);
    const text: string | undefined = typeof o.text === "string" ? o.text : undefined;
    const items: unknown[] | undefined = Array.isArray(o.items) ? o.items : undefined;
    if (type === "bulletList" || type === "orderedList") {
      const list = items ?? (text ? text.split(/\n+/).map((x) => x.replace(/^\s*([-*•]|\d+[.)])\s*/, "")).filter(Boolean) : [""]);
      return { type, attrs, children: list.map((x) => ({ type: "listItem", children: [{ type: "paragraph", text: str(isObjLike(x) ? (x as any).text : x) }] })) };
    }
    if (type === "table") {
      const rows: unknown[][] = Array.isArray(o.rows) ? o.rows.map((r: unknown) => (Array.isArray(r) ? r : [r])) : [["", ""], ["", ""]];
      const header = o.header !== false && rows.length > 1;
      const width = Math.max(...rows.map((r) => r.length));
      return { type, attrs, children: rows.map((r, ri) => ({ type: "tableRow", children: Array.from({ length: width }, (_, ci) => ({ type: header && ri === 0 ? "tableHeader" : "tableCell", children: [{ type: "paragraph", text: str(r[ci]) }] })) })) };
    }
    if (type === "buttons" || type === "button") {
      const list = Array.isArray(o.buttons) ? o.buttons : items ?? [{ text: text ?? str(attrs.text), href: o.href ?? attrs.href }];
      const kids = list.map((b: any) => ({ type: "button", attrs: { ...(type === "button" ? attrs : {}), text: str(isObjLike(b) ? b.text : b), ...(isObjLike(b) && b.href ? { href: b.href } : {}) } }));
      return { type: "buttons", attrs: type === "buttons" ? attrs : {}, children: kids };
    }
    if (type === "columns") {
      const cols: unknown[] = Array.isArray(o.columns) ? o.columns : Array.from({ length: Math.min(6, Math.max(2, Number(o.count) || 2)) }, () => "");
      return { type, attrs, children: cols.map((c) => ({ type: "column", children: (Array.isArray(c) ? c : [c]).map((x) => (isObjLike(x) ? x : { type: "paragraph", text: str(x) })) })) };
    }
    const kind = kindOf(type);
    if (kind === "container" && !o.children && text !== undefined) return { type, attrs, children: text.split(/\n{2,}/).map((x) => ({ type: "paragraph", text: x })) };
    if (kind === "atom" && text !== undefined) {
      // Khối nguyên (cả khối plugin): chữ vào ô chữ chính của khối (text / heading / title…) nếu chưa đặt
      const specs = registry.get(type)?.attributes ?? {};
      const key = ["text", "heading", "title", "label", "content", "caption", "summary"].find((k) => specs[k] && (specs[k].type ?? "string") === "string");
      if (key && attrs[key] === undefined) attrs[key] = text;
    }
    return { type, attrs, ...(text !== undefined && kind === "text" ? { text } : {}), ...(Array.isArray(o.children) ? { children: o.children } : {}) };
  };

  // ---------------- chữ
  const setInline = (b: BNode, inline: RichNode[], label: string, i: number) => {
    const loc = k.editable(b.id, false);
    store.commit(loc.docId, mapBlock(store.getState().docs[loc.docId].blocks, b.id, (x) => ({ ...x, inline })), { structural: false, select: undefined });
    k.attrsChange(b.id, b, ["text"], label, i);
  };
  /** Khối chữ đầu tiên bên trong (ô bảng, mục danh sách, cột…): chỗ chữ của khối chứa. */
  const firstText = (b: BNode): BNode | null => {
    if (kindOf(b.type) === "text") return b;
    for (const c of b.content ?? []) { const t = firstText(c); if (t) return t; }
    return null;
  };
  const writeText = (b: BNode, text: string, label: string, i: number): string => {
    if (kindOf(b.type) === "text") { setInline(b, inlineNodes(text.replace(/\s*\n+\s*/g, " ").trim()), label, i); return b.id; }
    if (registry.get(b.type)?.attributes?.text && kindOf(b.type) === "atom") { k.ops.set({ id: b.id, attrs: { text } }, i, label); return b.id; }
    const t = firstText(b);
    if (t) return writeText(t, text, label, i);
    if (kindOf(b.type) === "container") { const r = k.ops.insert({ parent: b.id, index: 0, block: { type: "paragraph", text } }, i, label); return r.ids[0]; }
    return err("khối này không có chữ để sửa");
  };

  const replaceIn = (inline: RichNode[], find: string, by: string, all: boolean): { inline: RichNode[]; count: number } => {
    let count = 0;
    const lower = find.toLowerCase();
    const out = inline.map((n) => {
      if (n.type !== "text" || !n.text || (!all && count)) return n;
      let t = n.text;
      let at = t.indexOf(find);
      if (at < 0) at = t.toLowerCase().indexOf(lower);
      while (at >= 0) {
        t = t.slice(0, at) + by + t.slice(at + find.length);
        count++;
        if (!all) break;
        const next = t.indexOf(find, at + by.length);
        at = next >= 0 ? next : t.toLowerCase().indexOf(lower, at + by.length);
      }
      return t === n.text ? n : { ...n, text: t };
    });
    if (count) return { inline: out, count };
    // Chữ cần thay vắt qua hai đoạn định dạng: thay trên chữ trơn (bỏ định dạng của khối này)
    const plain = inline.map((n) => (n.type === "text" ? n.text ?? "" : n.type === "hardBreak" ? "\n" : "")).join("");
    const idx = plain.toLowerCase().indexOf(lower);
    if (idx < 0) return { inline, count: 0 };
    return { inline: [{ type: "text", text: plain.slice(0, idx) + by + plain.slice(idx + find.length) } as RichNode], count: 1 };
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
    return loose >= 0 ? loose : err(`không thấy cột “${str(v)}” (cột: ${head.join(" | ")})`);
  };
  const tableEdit = (o: any, i: number, label: string, run: (t: BNode, docId: string) => string | void): CommandApplied => {
    const t = tableOf(o);
    const loc = k.editable(t.id, true);
    const note = run(t, loc.docId) ?? undefined;
    k.attrsChange(t.id, t, ["content"], label, i);
    return { ids: [t.id], kind: "attrs", keys: ["content"], tab: "settings", note };
  };
  const fill = (cells: BNode[], texts: unknown[]): string[] => {
    const notes: string[] = [];
    if (!cells.length) return notes;
    const t = fresh(cells[0] ? (store.locate(cells[0].id)?.ancestors.find((a) => store.block(a)?.type === "table") ?? "") : "");
    let blocks = store.getState().docs[store.locate(t.id)!.docId].blocks;
    cells.forEach((cell, n) => {
      if (n >= texts.length) return;
      const p = (store.block(cell.id)?.content ?? [])[0];
      const inline = inlineNodes(str(texts[n]).trim());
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
    return find(list, (x) => own(x) === f) ?? (f.length > 2 ? find(list, (x) => own(x).includes(f)) : null) ?? err(`không thấy mục “${str(v)}”`);
  };
  const listRoot = (id: string) => { const loc = k.docOf(id); const top = [...loc.ancestors, id].map((a) => store.block(a)).find((b) => b && (b.type === "bulletList" || b.type === "orderedList")); return top ?? loc.block; };
  const iconItems = (b: BNode): Array<Record<string, unknown>> => (Array.isArray(b.attrs.items) ? b.attrs.items as Array<Record<string, unknown>> : []);

  // ---------------- ô điều khiển
  const setControl = (b: BNode, o: any, i: number, label: string): CommandApplied => {
    const name = str(o.control ?? o.key ?? o.field).trim();
    if (!name) err("thiếu tên ô (control)");
    // Dàn bài ghi ô hover là "Màu nền (hover)": tên có "(hover)" / "(khi rê chuột)" cũng là ô hover
    const state = /re chuot|hover/.test(fold(str(o.state))) || /\((hover|khi rê chuột|rê chuột)\)/i.test(name) ? "hover" : undefined;
    const list = aiControls(registry, b.type, k.lang);
    const c = findControl(list, name, state);
    if ("error" in c) err(c.error + (list.length ? "" : " (khối không có ô nào)"));
    const control = c as AiControl;
    const device = deviceOf(o.device);
    const norm = normalizeValue(control, o.value, k.brand);
    if ("error" in norm) err(`${control.label}: ${norm.error}`);
    const value = (norm as { value: unknown }).value;
    if (control.target === "attr") {
      if (state === "hover" && !/hover|re chuot/.test(fold(`${control.label} ${control.key}`))) err(`“${control.label}” không có kiểu khi rê chuột — dùng ô có “(hover)” hoặc trường Kiểu dáng`);
      if (device !== "all" && !control.perDevice) err(`“${control.label}” dùng chung mọi khổ màn hình, không đặt riêng cho ${DEVICE_VI[device]} được — bỏ device để đổi cho mọi khổ`);
      const current = b.attrs[control.key];
      const map: Record<string, unknown> = isObjLike(current) && Object.keys(current as object).every((d) => ["base", "tablet", "mobile"].includes(d)) ? { ...(current as object) } : current === undefined ? {} : { base: current };
      let next: unknown = value;
      const notes: string[] = [];
      if (control.perDevice && device !== "all") {
        const key = device === "desktop" ? "base" : device;
        if (value === undefined) delete map[key]; else map[key] = value;
        if (device === "desktop") {
          // Chỉ máy tính: tablet / điện thoại giữ đúng cái đang hiện
          const keep = (isObjLike(current) ? (current as any).base : current) ?? registry.get(b.type)?.attributes?.[control.key]?.default;
          for (const d of ["tablet", "mobile"]) if (map[d] === undefined) { if (keep !== undefined) map[d] = keep; else notes.push(`${DEVICE_VI[d]} vẫn theo mặc định của giao diện`); }
        }
        next = Object.keys(map).length ? map : undefined;
      } else if (control.perDevice && device === "all" && isObjLike(current)) next = value; // mọi khổ: một giá trị chung
      const r = k.ops.set({ id: b.id, attrs: { [control.key]: next === undefined ? null : next } }, i, label);
      return { ...r, tab: control.tab, note: `${control.label} = ${value === undefined ? "mặc định" : JSON.stringify(value)}${device !== "all" ? ` (${DEVICE_VI[device]})` : ""}${notes.length ? "; " + notes.join("; ") : ""}` };
    }
    // Trường Kiểu dáng
    if (device !== "all" && !RESPONSIVE.has(control.key) && control.key !== "hide") err(`“${control.label}” dùng chung mọi khổ màn hình, không đặt riêng cho ${DEVICE_VI[device]} được`);
    if (control.key === "hide") {
      const style = isObjLike(b.attrs.style) ? { ...(b.attrs.style as object) } as Record<string, unknown> : {};
      const before = b;
      const loc = k.editable(b.id, true);
      style.hide = value;
      if (value === undefined) delete style.hide;
      store.commit(loc.docId, mapBlock(store.getState().docs[loc.docId].blocks, b.id, (x) => ({ ...x, attrs: { ...x.attrs, style: Object.keys(style).length ? style : undefined } })), { structural: false, select: undefined });
      k.attrsChange(b.id, before, ["style", "hide"], label, i);
      return { ids: [b.id], kind: "attrs", keys: ["style", "hide"], tab: "advanced", note: value ? `ẩn trên ${(value as string[]).map((d) => DEVICE_VI[d]).join(", ")}` : "hiện trên mọi khổ" };
    }
    const path = state === "hover" ? `hover.${control.key}` : control.key;
    if (state === "hover" && !HOVER_FIELDS.has(control.key)) err(`“${control.label}” không có kiểu khi rê chuột`);
    const style0 = isObjLike(b.attrs.style) ? b.attrs.style : {};
    const current = pathGet(style0, path);
    const baseNow = isObjLike(current) && ("base" in (current as object) || "tablet" in (current as object) || "mobile" in (current as object)) ? (current as any).base : current;
    const notes: string[] = [];
    let r = k.ops.style({ id: b.id, device: device === "desktop" || device === "all" ? "base" : device, state, parts: { [control.key]: value ?? null } }, i, label);
    if (device === "all" && isObjLike(current) && ("tablet" in (current as object) || "mobile" in (current as object))) {
      // Mọi khổ: bỏ giá trị riêng của tablet / điện thoại để cả trang một màu
      for (const d of ["tablet", "mobile"]) if ((current as any)[d] !== undefined) r = k.ops.style({ id: b.id, device: d, state, parts: { [control.key]: null } }, i, label);
    }
    if (device === "desktop") {
      for (const d of ["tablet", "mobile"]) {
        if (isObjLike(current) && (current as any)[d] !== undefined) continue;
        if (baseNow !== undefined) r = k.ops.style({ id: b.id, device: d, state, parts: { [control.key]: baseNow } }, i, label);
        else notes.push(`${DEVICE_VI[d]} vẫn theo mặc định của giao diện`);
      }
    }
    return { ...r, tab: control.tab, note: `${control.label}${state ? " (rê chuột)" : ""} = ${value === undefined ? "mặc định" : JSON.stringify(value)}${device !== "all" ? ` (${DEVICE_VI[device]})` : ""}${notes.length ? "; " + notes.join("; ") : ""}` };
  };

  const ids = (o: any): string[] => (Array.isArray(o.ids) ? o.ids : typeof o.id === "string" ? [o.id] : err("thiếu id khối"));

  return {
    "block.insert"(o, i, label) {
      const at = place(o);
      const s = spec(o);
      const r = k.ops.insert({ parent: at.parent, index: at.index, block: s }, i, label);
      return { ...r, note: `đã thêm ${s.type} (id ${r.ids[0]})` };
    },
    "block.remove"(o, i, label) { return k.ops.remove({ ids: ids(o) }, i, label); },
    "block.duplicate"(o, i, label) { const r = k.ops.duplicate({ id: ids(o)[0] }, i, label); return { ...r, note: `bản sao id ${r.ids[0]}` }; },
    "block.transform"(o, i, label) { return k.ops.transform({ id: ids(o)[0], to: typeName(o.to) }, i, label); },
    "block.move"(o, i, label) {
      const list = ids(o);
      if (o.to === "start" || o.to === "end") { const p = typeof o.parent === "string" ? o.parent : null; const len = (p ? block(p).content ?? [] : store.getState().docs[store.activeDocId].blocks).length; return k.ops.move({ ids: list, parent: p, index: o.to === "start" ? 0 : len }, i, label); }
      const target = typeof o.after === "string" ? o.after : typeof o.before === "string" ? o.before : err("cần after hoặc before (id khối đích) hoặc to: start|end");
      if (list.includes(target)) err("không chuyển khối tới cạnh chính nó");
      const loc = k.docOf(target);
      const parent = loc.parent?.id ?? null;
      // Chỉ số trong danh sách cha sau khi bỏ các khối đang chuyển (moveBlocks tính như vậy)
      const siblings = (loc.parent ? loc.parent.content! : store.getState().docs[loc.docId].blocks).filter((b) => !list.includes(b.id));
      const at = siblings.findIndex((b) => b.id === target);
      const r = k.ops.move({ ids: list, parent, index: typeof o.after === "string" ? at + 1 : at }, i, label);
      return r;
    },
    "block.set"(o, i, label) {
      const list = ids(o);
      let last: CommandApplied | null = null;
      const notes: string[] = [];
      for (const id of list) { last = setControl(block(id), o, i, label); if (last.note) notes.push(list.length > 1 ? `${id}: ${last.note}` : last.note); }
      return { ...last!, ids: list, note: notes.join("; ") };
    },
    "text.set"(o, i, label) {
      if (typeof o.text !== "string") err("thiếu text");
      const id = writeText(block(o.id), o.text, label, i);
      return { ids: [id], kind: "attrs", keys: ["text"], typeText: true, note: `chữ mới: “${short(o.text)}”` };
    },
    "text.replace"(o, i, label) {
      const find = str(o.find), by = str(o.with ?? o.replace ?? o.by);
      if (!find) err("thiếu find");
      const root = block(o.id);
      const done: string[] = [];
      const visit = (b: BNode) => {
        const cur = store.block(b.id) ?? b;
        if (kindOf(cur.type) === "text" && cur.inline?.length) {
          const r = replaceIn(cur.inline, find, by, o.all !== false);
          if (r.count) { setInline(cur, r.inline, label, i); done.push(cur.id); }
        } else if (kindOf(cur.type) === "atom" && typeof cur.attrs.text === "string" && cur.attrs.text.toLowerCase().includes(find.toLowerCase())) {
          const at = cur.attrs.text.toLowerCase().indexOf(find.toLowerCase());
          k.ops.set({ id: cur.id, attrs: { text: cur.attrs.text.slice(0, at) + by + cur.attrs.text.slice(at + find.length) } }, i, label);
          done.push(cur.id);
        }
        for (const c of cur.content ?? []) visit(c);
      };
      visit(root);
      if (!done.length) err(`không thấy “${short(find, 40)}” trong khối (chữ đang có: “${short(textOfBlock(root), 80)}”)`);
      return { ids: done, kind: "attrs", keys: ["text"], typeText: true, note: `đã thay ở ${done.length} khối` };
    },
    // ---- viết dài (plan 78 mục 8): luôn trên tài liệu đang mở, không thay cả khung soạn từ bản đã lưu
    "doc.write"(o, i, label) {
      const specs = markdownSpecs(str(o.markdown ?? o.text));
      if (!specs.length) err("thiếu markdown");
      const blocks = store.getState().docs[store.activeDocId].blocks;
      const old = blocks.filter((b) => PROSE.has(b.type));
      const first = old.length ? blocks.indexOf(old[0]) : blocks.length;
      if (old.length) k.ops.remove({ ids: old.map((b) => b.id) }, i, label);
      const ids = specs.map((sp, n) => k.ops.insert({ parent: null, index: first + n, block: spec(sp) }, i, label).ids[0]);
      return { ids, kind: "insert", typeText: true, note: `đã viết lại thân bài: ${ids.length} khối (giữ ${blocks.length - old.length} khối ảnh/bảng/khác)` };
    },
    "section.write"(o, i, label) {
      const specs = markdownSpecs(str(o.markdown ?? o.text));
      if (!specs.length) err("thiếu markdown");
      const blocks = store.getState().docs[store.activeDocId].blocks;
      const want = fold(str(o.heading).replace(/^#+\s*/, ""));
      const at = want ? blocks.findIndex((b) => b.type === "heading" && fold(textOfBlock(b)) === want) : -1;
      let start = blocks.length, end = blocks.length;
      if (at >= 0) {
        const level = Number(blocks[at].attrs.level) || 2;
        start = at; end = at + 1;
        while (end < blocks.length && !(blocks[end].type === "heading" && (Number(blocks[end].attrs.level) || 2) <= level)) end++;
      }
      const old = blocks.slice(start, end).filter((b) => PROSE.has(b.type));
      if (old.length) k.ops.remove({ ids: old.map((b) => b.id) }, i, label);
      const ids = specs.map((sp, n) => k.ops.insert({ parent: null, index: start + n, block: spec(sp) }, i, label).ids[0]);
      return { ids, kind: "insert", typeText: true, note: at >= 0 ? `đã viết lại phần “${short(textOfBlock(blocks[at]), 40)}”: ${ids.length} khối` : `đã thêm phần mới cuối bài: ${ids.length} khối` };
    },
    // ---- bảng (đúng lệnh của thanh công cụ bảng)
    "table.add_row"(o, i, label) {
      const texts: unknown[] = Array.isArray(o.cells) ? o.cells : [];
      return tableEdit(o, i, label, (t, docId) => {
        const before = o.before !== undefined;
        const r = before ? rowIndex(t, o.before, 0) : rowIndex(t, o.after, (t.content?.length ?? 1) - 1);
        const old = new Set((t.content ?? []).map((x) => x.id));
        if (r < 0) addRow(store, { table: t, row: 0, col: 0, docId }, false); else addRow(store, { table: t, row: r, col: 0, docId }, !before);
        const nt = fresh(t.id);
        const at = (nt.content ?? []).findIndex((x) => !old.has(x.id));
        const notes = fill(nt.content![at].content ?? [], texts);
        return `dòng ${at + 1}: ${rowLine(fresh(t.id), at)}${notes.length ? " — " + notes.join("; ") : ""}`;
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
      const texts: unknown[] = Array.isArray(o.cells) ? o.cells : [];
      return tableEdit(o, i, label, (t, docId) => {
        const { cols } = tableSize(t);
        const before = o.before !== undefined || o.after === 0 || o.after === "start";
        const c = o.before !== undefined ? colIndex(t, o.before, 0) : o.after === 0 || o.after === "start" ? 0 : colIndex(t, o.after, cols - 1);
        const old = new Set((t.content ?? []).flatMap((r) => (r.content ?? []).map((x) => x.id)));
        const ref = cellAt(t, 0, c) ?? err(`không có cột ${c + 1}`);
        addColumn(store, { table: t, row: ref.row, col: ref.col, docId }, !before);
        const nt = fresh(t.id);
        const added = (nt.content ?? []).map((r) => (r.content ?? []).find((x) => !old.has(x.id))).filter((x): x is BNode => !!x);
        const notes = fill(added, texts);
        const pos = (nt.content?.[0]?.content ?? []).findIndex((x) => !old.has(x.id));
        return `cột ${pos + 1}: ${added.map(cellText).join(" | ")}${notes.length ? " — " + notes.join("; ") : ""}`;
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
        if (typeof o.cell === "string") cell = block(o.cell);
        else {
          const r = rowIndex(t, o.row, -1), c = colIndex(t, o.column, -1);
          if (r < 0 || c < 0) err("cần row và column");
          cell = (cellAt(t, r, c) ?? err(`không có ô dòng ${r + 1} cột ${c + 1}`)).node;
          // Ghi rõ ô nào (chữ đầu dòng, tên cột) để AI thấy ngay nếu chọn nhầm dòng
          where = ` (dòng ${r + 1} “${short(cellText(t.content?.[r]?.content?.[0] ?? cell), 30)}”, cột ${c + 1} “${short(cellText(t.content?.[0]?.content?.[c] ?? cell), 20)}”)`;
        }
        const was = cellText(cell);
        fill([cell], [o.text]);
        return `ô${where}: “${short(was, 30)}” → “${short(o.text)}”`;
      });
    },
    "table.merge"(o, i, label) {
      return tableEdit(o, i, label, (t, docId) => {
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
        const r = rowIndex(t, o.row, 0), c = colIndex(t, o.column, 0);
        const ref = cellAt(t, r, c) ?? err("không có ô này");
        const ctx = { table: t, row: ref.row, col: ref.col, docId };
        if (!canSplit(ctx)) err("ô này không phải ô gộp");
        splitCell(store, ctx);
        return "đã tách ô";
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
    // ---- danh sách
    "list.add_item"(o, i, label) {
      const list = listOf(o);
      const texts: string[] = Array.isArray(o.items) ? o.items.map(str) : [str(o.text)];
      if (list.type === "iconList") {
        const items = iconItems(list);
        const at = o.after === undefined || o.after === "last" ? items.length : o.after === 0 || o.after === "start" ? 0 : Math.min(items.length, Number(o.after) || items.length);
        const next = [...items.slice(0, at), ...texts.map((text) => ({ text })), ...items.slice(at)];
        const r = k.ops.set({ id: list.id, attrs: { items: next } }, i, label);
        return { ...r, note: `danh sách có ${next.length} mục` };
      }
      let parent = list, index = list.content?.length ?? 0;
      if (o.before !== undefined) { const x = itemOf(list, o.before); parent = x.list; index = x.index; }
      else if (o.after === 0 || o.after === "start") index = 0;
      else if (o.after !== undefined && o.after !== "last") { const x = itemOf(list, o.after); parent = x.list; index = x.index + 1; }
      const made: string[] = [];
      texts.forEach((text, n) => {
        const r = k.ops.insert({ parent: parent.id, index: index + n, block: { type: "listItem", children: [{ type: "paragraph", text }] } }, i, label);
        made.push(r.ids[0]);
      });
      return { ids: made, kind: "insert", note: `mục ${index + 1}${texts.length > 1 ? `–${index + texts.length}` : ""}: ${texts.map((x) => short(x, 40)).join(" | ")}` };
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
      if (typeof o.text !== "string") err("thiếu text");
      if (list.type === "iconList") {
        const items = iconItems(list);
        const n = Number(o.item) - 1;
        if (!(n >= 0 && n < items.length)) err(`danh sách có ${items.length} mục`);
        return k.ops.set({ id: list.id, attrs: { items: items.map((it, x) => (x === n ? { ...it, text: o.text } : it)) } }, i, label);
      }
      const x = itemOf(list, o.item);
      const id = writeText(x.item, o.text, label, i);
      return { ids: [id], kind: "attrs", keys: ["text"], typeText: true, note: `mục = “${short(o.text)}”` };
    },
    "list.indent"(o, i, label) {
      const list = listOf(o);
      const x = itemOf(list, o.item);
      const root = listRoot(list.id);
      k.editable(root.id, true);
      if (x.index === 0) err("mục đầu tiên không thụt vào được (cần một mục phía trên)");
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
  return ["id", "table", "list", "after", "before", "parent", "cell", "target", "anchor"].map((key) => o[key]).concat(Array.isArray(o.ids) ? o.ids : [])
    .filter((x): x is string => typeof x === "string" && !!x && x !== "last" && x !== "start" && x !== "end" && x !== "header");
}

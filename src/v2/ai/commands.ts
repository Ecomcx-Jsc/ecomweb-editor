import { coreControlsFor, isSafeUrl, TEXT_SIZES, TEXT_TRANSFORMS, type BlockAttrSpec, type RichNode } from "@ecomcx/ecomweb-content";
import { messages } from "../../i18n";
import { kindOf, makeBlock, type BNode } from "../core/model";
import { patternBlocks, registeredPatterns } from "../core/patterns";
import { blockActionsFor } from "../../shared/panel-store";
import { mapBlock } from "../core/ops";
import { canContain } from "../core/structure";
import type { EditorStore } from "../core/store";
import type { BlockTypeRegistry } from "../core/registry";
import { addColumn, addRow, canMerge, canSplit, cellAt, cellRect, cellsInRect, clearCells, deleteColumn, deleteRow, hasHeaderRow, mergeCells, mergeRange, splitCell, tableSize, toggleHeaderRow } from "../core/tables";
import { hintOf, hintText, optionLabel } from "../ui/attr-hints";
import { RESPONSIVE, pathGet } from "../ui/device-style";
import { Transform } from "prosemirror-transform";
import { docToInline, inlineSchema, inlineToDoc } from "../text/rich-schema";
import { inlineNodes } from "../core/markdown";

/**
 * Lệnh ý định cho AI (plan 78): đúng những gì người dùng bấm trong trình soạn — thêm / xoá dòng, cột, ô bảng (core/tables.ts),
 * mục danh sách (store.indentItem…), khối (chèn / xoá / chuyển / nhân bản), chữ, và ô điều khiển của tab Cài đặt / Kiểu dáng / Nâng cao
 * gọi theo nhãn tiếng Việt hoặc khoá. Trình soạn dựng cấu trúc; AI chỉ nói ý. Mỗi lệnh trả kết quả thật (ok / lý do cụ thể).
 */
export const AI_COMMAND_NAMES = [
  "pattern.insert", "pattern.create", "block.action", "block.insert", "block.remove", "block.move", "block.duplicate", "block.transform", "block.set", "block.rename", "block.copy_style", "block.lock", "block.unwrap",
  "block.wrap", "change.undo", "text.set", "text.replace", "text.image", "mark.apply", "table.mark", "doc.write", "section.write",
  "table.add_row", "table.remove_row", "table.sort", "table.add_column", "table.rename_column", "table.remove_column", "table.set_cell", "table.clear_cells", "table.merge", "table.split", "table.header_row",
  "list.add_item", "list.remove_item", "list.set_item", "list.indent", "list.outdent",
] as const;

// ---------------------------------------------------------------- ô điều khiển
export type AiControlKind = "color" | "length" | "enum" | "number" | "boolean" | "text" | "url" | "devices";
export interface AiControl { key: string; label: string; kind: AiControlKind; options?: string[]; optionLabels?: Record<string, string | undefined>; perDevice?: boolean; state?: string; tab: "settings" | "style" | "advanced"; target: "attr" | "style" }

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
    const hint = hintOf(type, key);
    const label = hintText(hint, "label", lang) || (c && styleLabels[key]) || (spec.label && !spec.label.startsWith("%") ? spec.label : undefined) || str(attrLabels[key]) || key;
    let kind: AiControlKind;
    if (c) kind = c.type === "color" ? "color" : c.type === "length" ? "length" : c.type === "enum" ? "enum" : c.type === "number" ? "number" : c.type === "boolean" ? "boolean" : "text";
    else kind = spec.enum ? "enum" : spec.type === "boolean" ? "boolean" : spec.type === "number" || spec.type === "integer" ? "number" : spec.type === "url" ? "url" : /Color$|Bg$/.test(key) ? "color" : "text";
    const options = c?.type === "enum" ? c.options?.map((o) => (typeof o === "string" ? o : o.value)) : spec.enum?.map(String);
    const optionLabels = c?.type === "enum"
      ? Object.fromEntries((c.options ?? []).filter((o) => typeof o !== "string").map((o) => [o.value, o.label]))
      : Object.fromEntries((options ?? []).map((o, i) => [o, spec.enumLabels?.[i] ?? optionLabel(hint, o, lang)]));
    out.push({ key, label, kind, ...(options?.length ? { options, optionLabels } : {}), ...(c?.responsive ? { perDevice: true } : {}), ...(c?.state ? { state: c.state } : {}),
      tab: c ? (c.tab === "settings" ? "settings" : "style") : "settings", target: "attr" });
  }
  // Hàng cột: hướng xếp theo khổ (Inspector › Bố cục) — "xếp dọc 1 cột trên điện thoại" = column + device mobile
  if (type === "columns" && !out.some((c) => c.key === "columnsDirection"))
    out.push({ key: "columnsDirection", label: en ? "Direction (stack columns)" : "Hướng xếp (xếp dọc các cột)", kind: "enum", options: ["row", "column", "column-reverse"],
      optionLabels: en ? { row: "Side by side", column: "Stacked", "column-reverse": "Stacked, reversed" } : { row: "Cạnh nhau", column: "Xếp dọc", "column-reverse": "Xếp dọc, đảo thứ tự" },
      perDevice: true, tab: "settings", target: "attr" });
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
  // "nhạt" của từng họ màu = tông pastel dịu (hợp làm nền), không phải tên CSS chói (lightgreen #90ee90)
  "xanh la nhat": "#c8e6c9", "xanh la cay nhat": "#c8e6c9", "xanh luc nhat": "#c8e6c9", "light green": "#c8e6c9", "pale green": "#c8e6c9", "pastel green": "#c8e6c9",
  "hong nhat": "#f8bbd0", "light pink": "#f8bbd0", "pastel pink": "#f8bbd0", "do nhat": "#ffcdd2", "light red": "#ffcdd2",
  "vang nhat": "#fff9c4", "light yellow": "#fff9c4", "cam nhat": "#ffe0b2", "light orange": "#ffe0b2",
  "tim nhat": "#e1bee7", "light purple": "#e1bee7", "nau nhat": "#d7ccc8", "light brown": "#d7ccc8",
};
/** Tên màu CSS (tiếng Anh, viết liền) — mô hình hay gửi "light sky blue", "lightgreen". */
const CSS_COLORS: Record<string, string> = {
  aliceblue: "#f0f8ff", antiquewhite: "#faebd7", aqua: "#00ffff", aquamarine: "#7fffd4", azure: "#f0ffff", beige: "#f5f5dc", bisque: "#ffe4c4", black: "#000000",
  blanchedalmond: "#ffebcd", blue: "#1e88e5", blueviolet: "#8a2be2", brown: "#a52a2a", burlywood: "#deb887", cadetblue: "#5f9ea0", chartreuse: "#7fff00", chocolate: "#d2691e",
  coral: "#ff7f50", cornflowerblue: "#6495ed", cornsilk: "#fff8dc", crimson: "#dc143c", cyan: "#00ffff", darkblue: "#00008b", darkcyan: "#008b8b", darkgoldenrod: "#b8860b",
  darkgray: "#a9a9a9", darkgreen: "#006400", darkgrey: "#a9a9a9", darkkhaki: "#bdb76b", darkmagenta: "#8b008b", darkolivegreen: "#556b2f", darkorange: "#ff8c00", darkorchid: "#9932cc",
  darkred: "#8b0000", darksalmon: "#e9967a", darkseagreen: "#8fbc8f", darkslateblue: "#483d8b", darkslategray: "#2f4f4f", darkturquoise: "#00ced1", darkviolet: "#9400d3", deeppink: "#ff1493",
  deepskyblue: "#00bfff", dimgray: "#696969", dodgerblue: "#1e90ff", firebrick: "#b22222", floralwhite: "#fffaf0", forestgreen: "#228b22", fuchsia: "#ff00ff", gainsboro: "#dcdcdc",
  ghostwhite: "#f8f8ff", gold: "#ffd700", goldenrod: "#daa520", gray: "#9e9e9e", grey: "#9e9e9e", green: "#43a047", greenyellow: "#adff2f", honeydew: "#f0fff0", hotpink: "#ff69b4",
  indianred: "#cd5c5c", indigo: "#4b0082", ivory: "#fffff0", khaki: "#f0e68c", lavender: "#e6e6fa", lavenderblush: "#fff0f5", lawngreen: "#7cfc00", lemonchiffon: "#fffacd",
  lightblue: "#add8e6", lightcoral: "#f08080", lightcyan: "#e0ffff", lightgoldenrodyellow: "#fafad2", lightgray: "#d3d3d3", lightgreen: "#90ee90", lightgrey: "#d3d3d3", lightpink: "#ffb6c1",
  lightsalmon: "#ffa07a", lightseagreen: "#20b2aa", lightskyblue: "#87cefa", lightslategray: "#778899", lightsteelblue: "#b0c4de", lightyellow: "#ffffe0", lime: "#00ff00", limegreen: "#32cd32",
  linen: "#faf0e6", magenta: "#ff00ff", maroon: "#800000", mediumaquamarine: "#66cdaa", mediumblue: "#0000cd", mediumorchid: "#ba55d3", mediumpurple: "#9370db", mediumseagreen: "#3cb371",
  mediumslateblue: "#7b68ee", mediumspringgreen: "#00fa9a", mediumturquoise: "#48d1cc", mediumvioletred: "#c71585", midnightblue: "#191970", mintcream: "#f5fffa", mistyrose: "#ffe4e1",
  moccasin: "#ffe4b5", navajowhite: "#ffdead", navy: "#1a237e", oldlace: "#fdf5e6", olive: "#808000", olivedrab: "#6b8e23", orange: "#fb8c00", orangered: "#ff4500", orchid: "#da70d6",
  palegoldenrod: "#eee8aa", palegreen: "#98fb98", paleturquoise: "#afeeee", palevioletred: "#db7093", papayawhip: "#ffefd5", peachpuff: "#ffdab9", peru: "#cd853f", pink: "#ec407a",
  plum: "#dda0dd", powderblue: "#b0e0e6", purple: "#8e24aa", rebeccapurple: "#663399", red: "#e53935", rosybrown: "#bc8f8f", royalblue: "#4169e1", saddlebrown: "#8b4513", salmon: "#fa8072",
  sandybrown: "#f4a460", seagreen: "#2e8b57", seashell: "#fff5ee", sienna: "#a0522d", silver: "#c0c0c0", skyblue: "#87ceeb", slateblue: "#6a5acd", slategray: "#708090", snow: "#fffafa",
  springgreen: "#00ff7f", steelblue: "#4682b4", tan: "#d2b48c", teal: "#26a69a", thistle: "#d8bfd8", tomato: "#ff6347", turquoise: "#40e0d0", violet: "#ee82ee", wheat: "#f5deb3",
  white: "#ffffff", whitesmoke: "#f5f5f5", yellow: "#fdd835", yellowgreen: "#9acd32", mint: "#98ff98", cream: "#fffdd0", peach: "#ffdab9", sky: "#87ceeb",
};
/** Họ màu tiếng Việt (đã bỏ dấu) → mã gốc; ghép được với nhạt/đậm/tươi. */
const VI_BASES: Array<[RegExp, string]> = [
  [/\bxanh (la|la cay|la ma|non|chuoi|com|le)\b/, "#43a047"], [/\bxanh (reu|oliu)\b/, "#6b8e23"], [/\bxanh (ngoc|mint|bac ha)\b/, "#26a69a"],
  [/\bxanh (troi|da troi|bau troi)\b/, "#4fc3f7"], [/\bxanh (bien|lam|duong|nuoc bien|coban)\b/, "#1e88e5"], [/\bxanh (navy|than)\b/, "#1a237e"], [/\bxanh\b/, "#1e88e5"],
  [/\bdo (do|tuoi|cam)\b/, "#e53935"], [/\bdo (man|ruou|bordeaux|do)\b/, "#8b0000"], [/\bdo\b/, "#e53935"], [/\b(cam|da cam)\b/, "#fb8c00"], [/\b(vang chanh|vang)\b/, "#fdd835"],
  [/\b(hong phan|hong)\b/, "#ec407a"], [/\b(tim than|tim)\b/, "#8e24aa"], [/\b(nau|cafe|ca phe)\b/, "#6d4c41"], [/\b(xam|ghi|bac)\b/, "#9e9e9e"], [/\bden\b/, "#000000"],
  [/\btrang\b/, "#ffffff"], [/\b(kem|be)\b/, "#fffdd0"],
];
const LIGHT_RE = /\b(nhat|nhe|pastel|light|pale|soft|lighter|sang|phot)\b/;
const DARK_RE = /\b(dam|sam|toi|dark|deep|darker|dau|tham)\b/;
const mix = (hex: string, to: number, by: number) => "#" + [1, 3, 5].map((p) => Math.round(parseInt(hex.slice(p, p + 2), 16) * (1 - by) + to * by).toString(16).padStart(2, "0")).join("");
/** Tên màu bằng lời (đã bỏ dấu, thường): "light green", "xanh trời nhạt", "nhat - light green", "lightgreen" → mã hex; không nhận ra → null. */
export function colorFromWords(f: string): string | null {
  const words = f.replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
  if (!words) return null;
  const joined = words.replace(/ /g, "");
  if (COLOR_WORDS[words]) return COLOR_WORDS[words];
  if (CSS_COLORS[joined]) return CSS_COLORS[joined];
  // một cụm tên CSS nằm trong câu ("nhat light green")
  for (let n = 4; n >= 1; n--) {
    const t = words.split(" ");
    for (let s = 0; s + n <= t.length; s++) { const c = t.slice(s, s + n).join(""); if (c.length > 2 && CSS_COLORS[c]) return light(CSS_COLORS[c], t.filter((_, k) => k < s || k >= s + n).join(" ")); }
  }
  const vi = VI_BASES.find(([re]) => re.test(words));
  return vi ? light(vi[1], words) : null;
  function light(hex: string, rest: string) { return LIGHT_RE.test(rest) ? mix(hex, 255, 0.6) : DARK_RE.test(rest) ? mix(hex, 0, 0.35) : hex; }
}
const MARK_ALIASES: Record<string, string> = {
  background: "highlight", backgroundcolor: "highlight", bg: "highlight", bgcolor: "highlight", highlightcolor: "highlight", mark: "highlight", tonen: "highlight", nen: "highlight",
  textcolor: "color", fontcolor: "color", foreground: "color", colour: "color", mauchu: "color",
  b: "bold", strong: "bold", i: "italic", em: "italic", u: "underline", strikethrough: "strike", linethrough: "strike", s: "strike", href: "link", url: "link",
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
      const named = colorFromWords(f);
      if (named) return { value: named };
      return { error: `“${s}” không phải màu (cần mã như #1a597b, tên màu, hoặc màu của website${Object.keys(brand).length ? ": " + Object.keys(brand).slice(0, 8).join(", ") : ""})` };
    }
    case "length": {
      if (typeof s === "number") return { value: `${s}px` };
      if (typeof s !== "string") return { error: "cần một cỡ (vd 16px)" };
      // Viết tắt kiểu CSS cho đệm / lề ("0 0 16px 0", "8px 16px"): trên phải dưới trái, như ô 4 cạnh của Inspector
      const parts = s.trim().toLowerCase().split(/\s+/);
      if ((c.key === "padding" || c.key === "margin") && parts.length >= 2 && parts.length <= 4) {
        const len = parts.map((p) => (/^-?\d{1,4}(\.\d{1,3})?$/.test(p) ? (p === "0" ? "0" : `${p}px`) : p));
        if (len.every((p) => LENGTH_RE.test(p))) {
          const [top, right = top, bottom = top, left = right] = len;
          return { value: { top, right, bottom, left } };
        }
      }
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
      const hit = opts.find((o) => fold(o) === f || fold(c.optionLabels?.[o] ?? "") === f) ?? opts.find((o) => (ENUM_WORDS[f] ?? []).includes(o));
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
/** Giá trị trung tính cho khổ nhỏ khi chỉ đặt cho máy tính mà chưa có giá trị cũ (khổ nhỏ kế thừa máy tính nếu bỏ trống). */
const NEUTRAL: Record<string, string> = { textAlign: "left", maxWidth: "none", textMaxWidth: "none", width: "auto", height: "auto", minHeight: "0", textTransform: "none", textDecoration: "none", fontStyle: "normal", letterSpacing: "normal", lineHeight: "normal" };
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
  createPattern?: (blocks: BNode[]) => Promise<{ ref: number; synced: boolean } | null>;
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

/** Select a snapshot in document order (or preserve the order of explicit IDs). */
export function blockSetTargets(o: Record<string, unknown>, roots: BNode[]): string[] {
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
  if (typeof o.all === "string" && o.all) return rows.filter((row) => row.type === o.all).map((row) => row.id);
  const range = o.range as { from?: unknown; to?: unknown; type?: unknown } | undefined;
  const start = rows.findIndex((row) => row.id === range?.from);
  const end = rows.findIndex((row) => row.id === range?.to);
  if (start < 0 || end < start || (range?.type !== undefined && typeof range.type !== "string"))
    throw new Error("block.set requires range endpoints in document order");
  return rows.slice(start, end + 1).filter((row) => range?.type === undefined || row.type === range.type).map((row) => row.id);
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
  return Array.from({ length: count }, (_, index) => {
    if (index === 0) return from;
    if (step === undefined) return index === count - 1 ? to : from * (1 - index / (count - 1)) + to * (index / (count - 1));
    const offset = step * index;
    return offset >= distance ? to : Number((from + Math.sign(to - from) * offset).toPrecision(15));
  });
}

export function commandHandlers(k: CommandKit): Record<string, (o: any, i: number, label: string) => CommandApplied> {
  const { store, registry, err } = k;
  const block = (id: unknown, what = "khối"): BNode => (typeof id === "string" && id ? k.docOf(id).block : err(`thiếu id ${what}`));
  /** Khối vừa thêm ở lệnh trước trong cùng lượt: mô hình gọi "__PREV__" / "$prev" khi chưa biết id mới. */
  let lastMade: string | null = null;
  const ref = (v: unknown) => typeof v === "string" && PREV_REF.test(v.trim())
    ? (lastMade ?? err("chưa có khối vừa thêm trong lượt này để đặt cạnh")) : v;

  /** Vị trí chèn: after / before (id khối), parent + index, to: "start" | "end". */
  const place = (o1: any): { parent: string | null; index: number } => {
    const o0 = { ...o1, after: ref(o1.after), before: ref(o1.before), parent: ref(o1.parent), target: ref(o1.target), anchor: ref(o1.anchor), id: ref(o1.id) };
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
    // "đường kẻ / divider / hr" = khối Khoảng cách có bật đường kẻ (như chọn trong Inspector)
    const line = /^(divider|separator|hr|line|horizontal rule|duong ke|duong phan cach|duong ngan cach|ke ngang)$/.test(fold(str(o.type)));
    const type = line ? "spacer" : typeName(o.type);
    const attrs = isObjLike(o.attrs) ? { ...o.attrs } : {};
    if (line && registry.get("spacer")?.attributes?.line) attrs.line = true;
    // Tên mục xổ ra / tab… có thể gửi thẳng: title / summary / name
    for (const key of ["title", "summary"]) {
      const given = o[key] ?? (key === "summary" ? o.title : undefined) ?? o.name;
      if (attrs[key] === undefined && typeof given === "string" && registry.get(type)?.attributes?.[key]) attrs[key] = given;
    }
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
      return { type, attrs, children: cols.map((c) => ({ type: "column", children: (Array.isArray(c) ? c : [c]).map((x) => {
        if (isObjLike(x)) return typeof (x as any).type === "string" ? spec(x) : x;
        // Ô chỉ có ảnh Markdown "![alt](src)": một khối ảnh, không phải đoạn văn chứa chữ Markdown
        const img = /^\s*!\[([^\]]*)\]\(\s*([^)\s]+)\s*\)\s*$/.exec(str(x));
        return img ? { type: "image", attrs: { src: img[2], alt: img[1] } } : { type: "paragraph", text: str(x) };
      }) })) };
    }
    const kind = kindOf(type);
    if (kind === "container" && !o.children && text !== undefined) return { type, attrs, children: text.split(/\n{2,}/).map((x) => ({ type: "paragraph", text: x })) };
    if (kind === "atom" && text !== undefined) {
      // Khối nguyên (cả khối plugin): chữ vào ô chữ chính của khối (text / heading / title…) nếu chưa đặt
      const specs = registry.get(type)?.attributes ?? {};
      const key = ["text", "heading", "title", "label", "content", "caption", "summary"].find((k) => specs[k] && (specs[k].type ?? "string") === "string");
      if (key && attrs[key] === undefined) attrs[key] = text;
    }
    return { type, attrs, ...(text !== undefined && kind === "text" ? { text } : {}), ...(Array.isArray(o.children) ? { children: o.children.map((c: any) => (isObjLike(c) && typeof c.type === "string" ? spec(c) : c)) } : {}) };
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
    if (kindOf(b.type) === "text") { setInline(b, inlineNodes(text.replace(/\s*\n+\s*/g, " ").trim()), label, i); return b.id; }
    if (registry.get(b.type)?.attributes?.text && kindOf(b.type) === "atom") { k.ops.set({ id: b.id, attrs: { text } }, i, label); return b.id; }
    const t = firstText(b);
    if (t) return writeText(t, text, label, i);
    if (kindOf(b.type) === "container") { const r = k.ops.insert({ parent: b.id, index: 0, block: { type: "paragraph", text } }, i, label); return r.ids[0]; }
    return err("khối này không có chữ để sửa");
  };

  const replaceIn = (inline: RichNode[], find: string, by: string, all: boolean): { inline: RichNode[]; count: number } => {
    const doc = inlineToDoc(inline);
    const text = doc.textBetween(0, doc.content.size, "", (node) => node.type.name === "hardBreak" ? "\n" : "\ufffc");
    const starts: number[] = [];
    const lower = text.toLowerCase(), needle = find.toLowerCase();
    for (let at = lower.indexOf(needle); at >= 0; at = lower.indexOf(needle, at + needle.length)) {
      starts.push(at);
      if (!all) break;
    }
    if (!starts.length) return { inline, count: 0 };
    const tr = new Transform(doc);
    for (const at of [...starts].reverse()) {
      if (by) tr.replaceWith(at, at + find.length, doc.type.schema.text(by, doc.nodeAt(at)?.marks ?? []));
      else tr.delete(at, at + find.length);
    }
    return { inline: docToInline(tr.doc), count: starts.length };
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
    // Mô hình hay ghi kèm số thứ tự của dàn bài ("1.2. Thạch", "2) Trà"): bỏ số ở đầu rồi tìm theo chữ
    const bare = fold(str(v).replace(/^\s*(\d+(?:\.\d+)*)[.)]?\s+/, ""));
    return find(list, (x) => own(x) === f) ?? (bare !== f && bare ? find(list, (x) => own(x) === bare) : null)
      ?? (f.length > 2 ? find(list, (x) => own(x).includes(f)) : null) ?? (bare.length > 2 && bare !== f ? find(list, (x) => own(x).includes(bare)) : null)
      ?? err(`không thấy mục “${str(v)}”`);
  };
  const listRoot = (id: string) => { const loc = k.docOf(id); const top = [...loc.ancestors, id].map((a) => store.block(a)).find((b) => b && (b.type === "bulletList" || b.type === "orderedList")); return top ?? loc.block; };
  const iconItems = (b: BNode): Array<Record<string, unknown>> => (Array.isArray(b.attrs.items) ? b.attrs.items as Array<Record<string, unknown>> : []);

  // ---------------- ô điều khiển
  const setControl = (b: BNode, o: any, i: number, label: string, only?: "style"): CommandApplied => {
    const name = str(o.control ?? o.key ?? o.field).trim();
    if (!name) err("thiếu tên ô (control)");
    // Dàn bài ghi ô hover là "Màu nền (hover)": tên có "(hover)" / "(khi rê chuột)" cũng là ô hover
    const state = /re chuot|hover/.test(fold(str(o.state))) || /\((hover|khi rê chuột|rê chuột)\)/i.test(name) ? "hover" : undefined;
    const list = aiControls(registry, b.type, k.lang).filter((c) => !only || c.target === only);
    const c = findControl(list, name, state);
    if ("error" in c) err(c.error + (list.length ? "" : " (khối không có ô nào)"));
    const device = deviceOf(o.device);
    // Ô riêng của khối dùng chung mọi khổ mà lệnh nói một khổ: dùng ô cùng khoá ở Kiểu dáng (đặt riêng theo khổ được)
    const control = device !== "all" && (c as AiControl).target === "attr" && !(c as AiControl).perDevice
      ? list.find((x) => x.target === "style" && x.key === (c as AiControl).key && x.perDevice) ?? c as AiControl : c as AiControl;
    // "Ẩn trên khổ" = danh sách khổ; AI hay gửi value:true/false + device → cộng / bớt khổ đó vào cái đang có
    let raw = o.value;
    if (o.ramp && control.kind === "length" && typeof raw === "number") raw = Number(raw.toFixed(3));
    const flag = typeof raw === "boolean" ? raw : typeof raw === "string" && /^(true|false|an|hien|bat|tat|on|off|yes|no)$/.test(fold(raw)) ? /^(true|an|bat|on|yes)$/.test(fold(raw)) : null;
    if (control.kind === "devices" && flag !== null) {
      const now = Array.isArray(pathGet(isObjLike(b.attrs.style) ? b.attrs.style : {}, control.key)) ? pathGet(b.attrs.style, control.key) as string[] : Array.isArray(b.attrs[control.key]) ? b.attrs[control.key] as string[] : [];
      const scope = device === "all" ? ["desktop", "tablet", "mobile"] : [device];
      const next = flag ? [...new Set([...now, ...scope])] : now.filter((d) => !scope.includes(d));
      raw = next.length ? next : null;
    }
    const norm = normalizeValue(control, raw, k.brand);
    if ("error" in norm) err(`${control.label}: ${norm.error}`);
    const value = (norm as { value: unknown }).value;
    if (control.target === "attr") {
      if (state === "hover" && !/hover|re chuot/.test(fold(`${control.label} ${control.key}`))) err(`“${control.label}” không có kiểu khi rê chuột — dùng ô có “(hover)” hoặc trường Kiểu dáng`);
      if (device !== "all" && !control.perDevice) err(`“${control.label}” dùng chung mọi khổ màn hình, không đặt riêng cho ${DEVICE_VI[device]} được — bỏ device để đổi cho mọi khổ`);
      const current = b.attrs[control.key];
      const map: Record<string, unknown> = isObjLike(current) && Object.keys(current as object).every((d) => ["base", "tablet", "mobile"].includes(d)) ? { ...(current as object) } : current === undefined ? {} : { base: current };
      let next: unknown = value;
      const notes: string[] = [];
      const warns: string[] = [];
      if (control.perDevice && device !== "all") {
        const key = device === "desktop" ? "base" : device;
        if (value === undefined) delete map[key]; else map[key] = value;
        if (device === "desktop") {
          // Chỉ máy tính: tablet / điện thoại giữ đúng cái đang hiện
          const keep = (isObjLike(current) ? (current as any).base : current) ?? registry.get(b.type)?.attributes?.[control.key]?.default;
          for (const d of ["tablet", "mobile"]) if (map[d] === undefined) {
            const k0 = keep ?? NEUTRAL[control.key];
            if (k0 !== undefined) map[d] = k0; else warns.push(`${DEVICE_VI[d]} cũng nhận giá trị này (chưa có giá trị riêng để giữ)`);
          }
        }
        next = Object.keys(map).length ? map : undefined;
      } else if (control.perDevice && device === "all" && isObjLike(current)) next = value; // mọi khổ: một giá trị chung
      const r = k.ops.set({ id: b.id, attrs: { [control.key]: next === undefined ? null : next } }, i, label);
      return { ...r, tab: control.tab, note: `${control.label} = ${value === undefined ? "mặc định" : JSON.stringify(value)}${device !== "all" ? ` (${DEVICE_VI[device]})` : ""}${notes.length ? "; " + notes.join("; ") : ""}`, ...(warns.length ? { warnings: warns } : {}) };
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
    const warns: string[] = [];
    let r = k.ops.style({ id: b.id, device: device === "desktop" || device === "all" ? "base" : device, state, parts: { [control.key]: value ?? null } }, i, label);
    if (device === "all" && isObjLike(current) && ("tablet" in (current as object) || "mobile" in (current as object))) {
      // Mọi khổ: bỏ giá trị riêng của tablet / điện thoại để cả trang một màu
      for (const d of ["tablet", "mobile"]) if ((current as any)[d] !== undefined) r = k.ops.style({ id: b.id, device: d, state, parts: { [control.key]: null } }, i, label);
    }
    if (device === "desktop") {
      for (const d of ["tablet", "mobile"]) {
        if (isObjLike(current) && (current as any)[d] !== undefined) continue;
        const k0 = baseNow ?? (state ? undefined : NEUTRAL[control.key]);
        if (k0 !== undefined) r = k.ops.style({ id: b.id, device: d, state, parts: { [control.key]: k0 } }, i, label);
        else warns.push(`${DEVICE_VI[d]} cũng nhận giá trị này (chưa có giá trị riêng để giữ)`);
      }
    }
    return { ...r, tab: control.tab, note: `${control.label}${state ? " (rê chuột)" : ""} = ${value === undefined ? "mặc định" : JSON.stringify(value)}${device !== "all" ? ` (${DEVICE_VI[device]})` : ""}${notes.length ? "; " + notes.join("; ") : ""}`, ...(warns.length ? { warnings: warns } : {}) };
  };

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
        if (name === "color") style.color = value.value ?? null;
        else marks.set(name, value.value ? { color: value.value } : null);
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
        if (!Object.hasOwn(inlineSchema.marks, name) || ["textStyle", "unknownMark"].includes(name) || typeof raw !== "boolean") err("định dạng chữ không hợp lệ");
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
        // One UTF-16 offset per ProseMirror position, including inline images and line breaks.
        const text = doc.textBetween(0, doc.content.size, "", (node) => node.type.name === "hardBreak" ? "\n" : "\ufffc");
        const find = typeof o.find === "string" ? o.find : "";
        const spans: Array<[number, number]> = [];
        if (find) {
          for (let at = text.indexOf(find); at >= 0; at = text.indexOf(find, at + find.length)) {
            spans.push([at, at + find.length]);
            if (o.all === false) break;
          }
        } else if (o.range !== undefined) {
          const { from, to } = o.range ?? {};
          if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to <= from || to > doc.content.size) err("đoạn chữ nằm ngoài khối");
          spans.push([from, to]);
        } else spans.push([0, doc.content.size]);
        for (const [from, to] of spans) {
          doc.nodesBetween(from, to, (node, pos) => {
            if (!node.isText) return;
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
      if (o.find) err("không tìm thấy đoạn chữ cần đổi hoặc chữ đã có định dạng này");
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

  const ids = (o: any): string[] => (Array.isArray(o.ids) ? o.ids : typeof o.id === "string" ? [o.id] : err("thiếu id khối"));

  return {
    "block.insert"(o, i, label) {
      // Đoạn / mục chèn vào danh sách biểu tượng = thêm một mục của danh sách đó (mục lưu trong danh sách, không phải khối con)
      const into = typeof ref(o.parent) === "string" ? store.block(ref(o.parent) as string) : null;
      if (into?.type === "iconList" && /^(paragraph|listitem|item|)$/i.test(str(o.type)))
        return (this as unknown as Record<string, (o: any, i: number, label: string) => CommandApplied>)["list.add_item"]({ list: into.id, text: o.text, items: o.items, ...(o.to === "start" ? { after: 0 } : {}) }, i, label);
      if (fold(str(o.type)) === "accordion" && !Array.isArray(o.children) && (typeof o.title === "string" || typeof o.text === "string")) {
        // Một câu hỏi = một mục: ngay sau một accordion thì thêm mục vào chính nó (không dựng accordion thứ hai), còn lại accordion mới có mục đó
        const nextTo = typeof ref(o.after) === "string" ? block(ref(o.after)) : null;
        const item = { type: "details", title: o.title ?? o.summary, text: o.text };
        if (nextTo?.type === "accordion") {
          const r = k.ops.insert({ parent: nextTo.id, index: (nextTo.content ?? []).length, block: spec(item) }, i, label);
          lastMade = nextTo.id;
          return { ...r, note: `đã thêm 1 mục vào accordion ${nextTo.id}` };
        }
        o = { ...o, title: undefined, summary: undefined, text: undefined, children: [item] };
      }
      const at = place(o);
      const parentType0 = at.parent ? block(at.parent).type : null;
      // "Mục mới" gọi lẫn tab / mục xổ ra: theo đúng khối cha (accordion nhận details, tabs nhận tab)
      const kind = str(o.type);
      const s = spec(parentType0 === "accordion" && kind === "tab" ? { ...o, type: "details" } : parentType0 === "tabs" && kind === "details" ? { ...o, type: "tab" } : o);
      // Chỗ chèn chỉ nhận khối con của loại này (thêm "nhóm nút" ngay sau một nút, "danh sách" cạnh một mục…):
      // chèn các khối con vào đúng chỗ, như người dùng thêm một nút vào nhóm nút đang có
      const parentType = at.parent ? block(at.parent).type : null;
      if (!canContain(parentType, s.type) && Array.isArray(s.children) && s.children.length && s.children.every((c: any) => canContain(parentType, c.type))) {
        const made: string[] = [];
        s.children.forEach((child: any, n: number) => { made.push(...k.ops.insert({ parent: at.parent, index: at.index + n, block: child }, i, label).ids); });
        lastMade = made[made.length - 1] ?? lastMade;
        return { ids: made, kind: "insert", note: `đã thêm ${s.children.length} ${s.children[0].type} vào ${parentType}` };
      }
      const r = k.ops.insert({ parent: at.parent, index: at.index, block: s }, i, label);
      lastMade = r.ids[0] ?? lastMade;
      // Khối chứa (cột, nhóm, bảng, danh sách…) vừa thêm mà không có chữ / ảnh nào: báo lại, để câu trả lời không nói là đã có nội dung
      const made = r.ids[0] ? store.block(r.ids[0]) : null;
      const filled = (b: BNode): boolean => !!textOfBlock(b).trim() || ["src", "url", "heading", "title", "summary", "label"].some((key) => typeof b.attrs[key] === "string" && String(b.attrs[key]).trim())
        || (b.content ?? []).some(filled);
      const empty = made && kindOf(made.type) === "container" && !filled(made);
      return { ...r, note: `đã thêm ${s.type} (id ${r.ids[0]})${empty ? " — còn trống" : ""}`, ...(empty ? { warnings: ["khối mới còn trống: chưa có chữ hay ảnh nào bên trong"] } : {}) };
    },
    "pattern.insert"(o, i, label) {
      const name = fold(str(o.name));
      const matches = registeredPatterns().filter((pattern) => [pattern.name, pattern.title].some((value) => fold(value) === name));
      if (matches.length !== 1) err("không tìm thấy một mẫu phù hợp");
      const nodes = patternBlocks(matches[0]);
      if (!nodes.length) err("mẫu này không có khối");
      return k.ops.insertPattern({ ...place(o), nodes }, i, label);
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
    "block.remove"(o, i, label) { return k.ops.remove({ ids: ids(o) }, i, label); },
    "block.duplicate"(o, i, label) { const r = k.ops.duplicate({ id: ids(o)[0] }, i, label); return { ...r, note: `bản sao id ${r.ids[0]}` }; },
    "block.transform"(o, i, label) { return k.ops.transform({ id: ids(o)[0], to: typeName(o.to) }, i, label); },
    "block.move"(o, i, label) {
      const list = ids(o);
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
      const now = k.docOf(list[0]);
      const row = now.parent ? now.parent.content! : store.getState().docs[now.docId].blocks;
      const moved = row.findIndex((b) => b.id === list[0]), end = row.findIndex((b) => b.id === list[list.length - 1]), t = row.findIndex((b) => b.id === target);
      if ((now.parent?.id ?? null) !== parent || (after ? moved !== t + 1 : end !== t - 1)) err("khối chưa tới đúng chỗ");
      return r;
    },
    "block.set"(o, i, label) {
      const list = blockSetTargets(o, store.getState().docs[store.activeDocId].blocks);
      if (!list.length) err("block.set found no matching blocks");
      const nested = isObjLike(o.value) ? Object.keys(o.value) : [];
      if (nested.length === 1 && ["ramp", "cycle", "values"].includes(nested[0]) && !Object.hasOwn(o, nested[0])) {
        const { value, ...fields } = o;
        o = { ...fields, [nested[0]]: value[nested[0]] };
      }
      const values = blockSetValues(o, list.length);
      let last: CommandApplied | undefined;
      const applied: string[] = [];
      const warnings = new Set<string>();
      let reason: string | undefined;
      for (const [index, id] of list.entries()) {
        const command = { ...o, value: values[index] };
        try {
          const target = block(id);
          try { last = setControl(target, command, i, label); }
          catch (e) { try { last = setControl(target, command, i, label, "style"); } catch { throw e; } }
          applied.push(id);
          for (const warning of last.warnings ?? []) warnings.add(warning);
        } catch (error) {
          reason ??= (error as Error).message;
        }
      }
      if (!last) err(reason ?? "block.set could not edit any blocks");
      return { ...last!, ids: applied, warnings: [...warnings],
        note: list.length === 1 ? last!.note : k.lang === "en" ? `${applied.length}/${list.length} blocks` : `${applied.length}/${list.length} khối`,
        ...(reason ? { partialReason: reason } : {}) };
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
      if (o.move !== undefined || o.remove !== undefined) {
        if ([o.move, o.remove].some((value) => value !== undefined && typeof value !== "boolean")) err("giá trị khoá không hợp lệ");
        const lock = { ...(before.attrs.lock as Record<string, boolean> | undefined) };
        if (o.move !== undefined) lock.move = o.move;
        if (o.remove !== undefined) lock.remove = o.remove;
        patch.lock = lock.move || lock.remove ? lock : undefined;
      }
      // Mở khoá ("inner": null / false) trên khối không có khối con: không có gì bên trong để mở, bỏ qua
      if ((o.inner === null || o.inner === false) && !before.content) o = { ...o, inner: undefined };
      if (o.inner === false) o = { ...o, inner: null };
      if (o.inner !== undefined) {
        if (!before.content || !["all", "contentOnly", null].includes(o.inner)) err("khối hoặc kiểu khoá bên trong không hợp lệ");
        patch.templateLock = o.inner ?? undefined;
      }
      const keys = Object.keys(patch);
      if (!keys.length) err("thiếu kiểu khoá cần đổi");
      store.setAttrs([before.id], patch);
      k.attrsChange(before.id, before, keys, label, i);
      return { ids: [before.id], kind: "attrs", keys };
    },
    // Gom các khối đang có vào một nhóm / khối cột (như chọn nhiều khối → Nhóm): giữ nguyên các khối, không chép lại
    "block.wrap"(o, i, label) {
      const list = ids(o);
      const kind = /^(columns?|cot|2 cot|hai cot)$/.test(fold(str(o.block ?? o.type ?? o.into ?? "group"))) ? "columns" : "group";
      const name = typeof (o.name ?? o.title) === "string" ? str(o.name ?? o.title).trim().slice(0, 80) : "";
      const r = k.ops.wrap({ ids: list, block: kind, attrs: { ...(isObjLike(o.attrs) ? o.attrs : {}), ...(name ? { customName: name } : {}) } }, i, label);
      return { ...r, note: `đã gom ${list.length} khối vào ${kind === "group" ? "nhóm" : "khối cột"}${name ? ` “${name}”` : ""} (id ${r.ids[0]})` };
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
      if (o.at !== undefined) {
        if (o.remove === true || !Number.isInteger(o.at) || o.at < 0 || o.at > doc.content.size || !patch.src) err("cần vị trí và địa chỉ ảnh hợp lệ");
        const attrs = Object.fromEntries(Object.entries({ height: "1.2em", ...patch }).filter(([, value]) => value));
        if (patch.width && o.attrs.height === undefined) delete attrs.height;
        tr.insert(o.at, inlineSchema.nodes.inlineAtom.create({ json: { type: "inlineImage", attrs } }));
      } else {
        const images: Array<{ pos: number; attrs: Record<string, unknown> }> = [];
        doc.forEach((node, pos) => {
          if (node.type.name === "inlineAtom" && node.attrs.json?.type === "inlineImage") images.push({ pos, attrs: node.attrs.json.attrs ?? {} });
        });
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
      const column = colIndex(t, o.column, -1);
      if (column < 0) err("thiếu cột cần định dạng");
      const rules: Array<{ op: string; value: number; marks: unknown }> = Array.isArray(o.rules) ? o.rules : [];
      const compare: Record<string, (a: number, b: number) => boolean> = {
        gt: (a, b) => a > b, lt: (a, b) => a < b, eq: (a, b) => a === b,
        gte: (a, b) => a >= b, lte: (a, b) => a <= b,
      };
      if (o.rules !== undefined && (!rules.length || rules.some((r) => !r || !Object.hasOwn(compare, r.op) || !Number.isFinite(r.value)))) err("điều kiện số không hợp lệ");
      const cells = new Map<string, BNode>();
      // Tô cả cột = các ô dữ liệu; dòng tiêu đề giữ nguyên trừ khi được nhờ rõ (header:true)
      const alignOnly = isObjLike(o.marks) && Object.keys(o.marks as object).every((key) => key === "textAlign" || key === "align");
      const first = hasHeaderRow(t) && (o.header === false || rules.length || (o.header !== true && !alignOnly)) ? 1 : 0;
      // Chỉ vài dòng ("giá của Trà đào"): row / rows = chữ ô đầu dòng hoặc số dòng, như các lệnh bảng khác
      const only = o.row !== undefined || Array.isArray(o.rows)
        ? new Set((Array.isArray(o.rows) ? o.rows : [o.row]).map((r: unknown) => rowIndex(t, r, -1)))
        : null;
      if (only?.has(-1)) err("thiếu dòng cần định dạng");
      for (let row = first; row < (t.content?.length ?? 0); row++) {
        if (only && !only.has(row)) continue;
        const cell = cellAt(t, row, column);
        if (cell) cells.set(cell.node.id, cell.node);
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
        const done = markText([...cells.values()].map((block) => ({ block, values })), o, i, label);
        return first === 1 ? { ...done, note: `${done.note ? done.note + "; " : ""}${cells.size} ô dữ liệu, dòng tiêu đề giữ nguyên` } : done;
      }
      // "giá trên 100" trên cột giá tính bằng đồng (35.000 ₫…): người nói nghĩ theo nghìn đồng → 100.000
      const nums = [...cells.values()].map((b) => price(cellText(b))).filter((n) => Number.isFinite(n) && n > 0);
      const scale = nums.length && nums.every((n) => n >= 1000) && rules.every((r) => r.value > 0 && r.value < 1000) ? 1000 : 1;
      const conditions = rules.map((rule) => ({ ...rule, value: rule.value * scale, values: markValues(rule.marks) }));
      const targets = [...cells.values()].flatMap((block) => {
        const number = price(cellText(block));
        const hit = conditions.find((rule) => compare[rule.op](number, rule.value));
        return hit ? [{ block, values: hit.values }] : [];
      });
      const scaled = scale > 1 ? `mốc hiểu theo nghìn đồng: ${conditions.map((r) => `${r.op} ${r.value.toLocaleString("vi-VN")}`).join(", ")}` : "";
      // Không ô nào khớp = chưa đổi gì: báo lỗi kèm giá trị thật của cột để AI chọn lại mốc / dòng, không bao giờ "ok" khi bài không đổi
      if (!targets.length) err(["không có ô nào thỏa điều kiện nên chưa đổi gì", `giá trị trong cột: ${[...cells.values()].map((b) => cellText(b)).filter(Boolean).slice(0, 12).join(", ")}`, scaled].filter(Boolean).join("; "));
      const r = markText(targets, o, i, label);
      return scaled ? { ...r, note: [r.note, scaled].filter(Boolean).join("; ") } : r;
    },
    "text.set"(o, i, label) {
      if (typeof o.text !== "string") err("thiếu text");
      const target = block(o.id);
      if (["bulletList", "orderedList", "iconList"].includes(target.type)) err("chọn tên hoặc số của mục cần sửa trong danh sách");
      if (["table", "tableRow"].includes(target.type)) err("chọn dòng và cột của ô cần sửa trong bảng");
      // Mục xổ ra / tab: chữ người dùng thấy là tên mục (summary / title), không phải nội dung bên trong
      const nameKey = kindOf(target.type) === "container" ? ["summary", "title"].find((key) => typeof registry.get(target.type)?.attributes?.[key] === "object") : undefined;
      if (nameKey) {
        const r = k.ops.set({ id: target.id, attrs: { [nameKey]: o.text } }, i, label);
        return { ...r, keys: [nameKey], note: `tên mới: “${short(o.text)}” (nội dung bên trong giữ nguyên)` };
      }
      const id = writeText(target, o.text, label, i);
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
      let old = blocks.filter((b) => PROSE.has(b.type));
      // Bài mới chỉ có khung (tiêu đề, chưa có đoạn chữ): viết TIẾP dưới khung, không xoá tiêu đề người dùng đã đặt
      const shell = old.length > 0 && old.every((b) => b.type === "heading");
      // Tiêu đề đầu bài giữ nguyên khi bản mới không mở bằng chính tiêu đề đó
      const lead = old[0]?.type === "heading" && blocks.indexOf(old[0]) === 0 && specs[0]?.type !== "heading" ? old[0] : null;
      if (shell) old = [];
      else if (lead) old = old.slice(1);
      const first = shell ? blocks.length : old.length ? blocks.indexOf(old[0]) : lead ? 1 : blocks.length;
      if (old.length) k.ops.remove({ ids: old.map((b) => b.id) }, i, label);
      const ids = specs.map((sp, n) => k.ops.insert({ parent: null, index: first + n, block: spec(sp) }, i, label).ids[0]);
      const kept = blocks.length - old.length;
      return { ids, kind: "insert", typeText: true, note: shell ? `đã viết ${ids.length} khối dưới tiêu đề có sẵn` : `đã viết lại thân bài: ${ids.length} khối (giữ ${kept} khối${lead ? " gồm tiêu đề đầu bài" : ""})` };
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
      // Mục con của một mục ("thêm con của Pudding"): vào danh sách con của mục đó (chưa có thì tạo, cùng kiểu danh sách)
      const under = o.under ?? o.parentItem ?? o.child_of ?? o.childOf;
      if (under !== undefined) {
        const x = itemOf(list, under);
        const sub = subList(x.item);
        if (!sub) {
          const r = k.ops.insert({ parent: x.item.id, index: x.item.content?.length ?? 1, block: { type: x.list.type, children: texts.map((text) => ({ type: "listItem", children: [{ type: "paragraph", text }] })) } }, i, label);
          const made = store.block(r.ids[0])?.content?.map((c) => c.id) ?? r.ids;
          return { ids: made, kind: "insert", note: `mục con của “${short(textOfBlock(x.item), 30)}”: ${texts.map((t) => short(t, 40)).join(" | ")}` };
        }
        parent = sub; index = sub.content?.length ?? 0;
      }
      else if (o.before !== undefined) { const x = itemOf(list, o.before); parent = x.list; index = x.index; }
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
  const name = str(o.op);
  // Table/list positions can be display labels or row/item numbers, never block anchors.
  const keys = name.startsWith("table.") || name.startsWith("list.")
    ? ["id", "table", "list", "cell"]
    : ["id", "after", "before", "parent", "target", "anchor", ...(name === "block.copy_style" ? ["source"] : [])];
  return keys.map((key) => o[key]).concat(Array.isArray(o.ids) ? o.ids : [])
    .filter((x): x is string => typeof x === "string" && !!x && x !== "last" && x !== "start" && x !== "end" && x !== "header" && !PREV_REF.test(x.trim()));
}
/** "__PREV__" / "$prev": khối vừa thêm trong lượt (lệnh tự tra lúc chạy). */
const PREV_REF = /^(_*prev(ious)?_*|\$prev|\$last|last_?inserted|_*new_*|\$new)$/i;

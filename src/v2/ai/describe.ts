import type { RichNode } from "@ecomcx/ecomweb-content";
import type { BNode } from "../core/model";
import type { BlockTypeRegistry } from "../core/registry";
import type { EditorStore } from "../core/store";
import { messages } from "../../i18n";
import { diffWords } from "../text/ai-diff";
import { aiControls } from "./commands";
import { MOTION_LABELS } from "./values";
import type { AiChange } from "./run-ops";

/**
 * Trước / Sau đọc được (plan 78 mục 9 + 11): mỗi dòng = nhãn ô đúng như Inspector ("Màu nền", "Màu chữ hàng tiêu đề"), giá trị dễ đọc
 * (ô màu mẫu + tên màu), không lặp (style gộp và color.* chỉ một lần); chữ → chỉ phần thêm / bỏ (không chép cả đoạn).
 */
export type Tab = "settings" | "style" | "advanced";
export interface TextPart { op: "same" | "add" | "del"; text: string }
export interface ChangeRow {
  /** Khoá ô (data-ecx-key trong Inspector), vd "tableHeaderColor", "color.background". */
  key: string;
  label: string;
  tab: Tab;
  before: string;
  after: string;
  /** Mã màu (ô màu mẫu). */
  colors?: { before?: string; after?: string };
  /** Chữ: chỉ phần đổi (kèm vài chữ quanh). */
  text?: TextPart[];
  device?: string;
}
interface Ctx { store: EditorStore; registry: BlockTypeRegistry; lang?: string }

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const DEVICES = new Set(["base", "desktop", "tablet", "mobile"]);
const isDeviceValue = (v: unknown) => isObj(v) && Object.keys(v).length > 0 && Object.keys(v).every((k) => DEVICES.has(k));

/** Các lá khác nhau giữa hai cây kiểu dáng: "color.background", "padding"… (giá trị theo khổ giữ nguyên là một lá). */
export function styleLeaves(a: unknown, b: unknown, prefix = ""): string[] {
  if (same(a, b)) return [];
  if ((!isObj(a) && !isObj(b)) || isDeviceValue(a) || isDeviceValue(b)) return prefix ? [prefix] : [];
  const out: string[] = [];
  for (const k of new Set([...Object.keys(isObj(a) ? a : {}), ...Object.keys(isObj(b) ? b : {})]))
    out.push(...styleLeaves(isObj(a) ? a[k] : undefined, isObj(b) ? b[k] : undefined, prefix ? `${prefix}.${k}` : k));
  return out;
}
const get = (o: unknown, path: string) => path.split(".").reduce<unknown>((x, p) => (isObj(x) ? x[p] : undefined), o);

// ---------------------------------------------------------------- màu
const COLOR_RE = /^#([0-9a-f]{3}|[0-9a-f]{6})([0-9a-f]{2})?$/i;
function rgbOf(c: string): [number, number, number] | null {
  const m = COLOR_RE.exec(c.trim());
  if (m) { const h = m[1].length === 3 ? m[1].split("").map((x) => x + x).join("") : m[1]; return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number]; }
  const r = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/i.exec(c.trim());
  return r ? [Number(r[1]), Number(r[2]), Number(r[3])] : null;
}
/** Tên màu gần đúng cho chủ shop ("xanh dương đậm", "đỏ"). */
export function colorName(c: string, lang = "vi"): string {
  const rgb = rgbOf(c);
  if (!rgb) return c;
  const [r, g, b] = rgb.map((x) => x / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  let h = 0;
  if (d) h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h = (h * 60 + 360) % 360;
  const vi = !lang.startsWith("en");
  if (l > 0.93) return vi ? "trắng" : "white";
  if (l < 0.1) return vi ? "đen" : "black";
  if (s < 0.12) return vi ? (l > 0.6 ? "xám nhạt" : l < 0.35 ? "xám đậm" : "xám") : l > 0.6 ? "light grey" : l < 0.35 ? "dark grey" : "grey";
  const names: Array<[number, string, string]> = [[15, "đỏ", "red"], [40, "cam", "orange"], [65, "vàng", "yellow"], [160, "xanh lá", "green"], [195, "xanh ngọc", "teal"], [255, "xanh dương", "blue"], [290, "tím", "purple"], [335, "hồng", "pink"], [360, "đỏ", "red"]];
  let name = names.find(([end]) => h < end)!;
  if (name[1] === "cam" && l < 0.35) name = [0, "nâu", "brown"];
  const base = vi ? name[1] : name[2];
  return l < 0.32 ? (vi ? `${base} đậm` : `dark ${base}`) : l > 0.75 ? (vi ? `${base} nhạt` : `light ${base}`) : base;
}
const looksColor = (key: string, v: unknown) => /colou?r|background|bg$|Bg$/i.test(key) && typeof v === "string" && !!rgbOf(v);

const DEVICE_LABEL: Record<string, [string, string]> = { base: ["mọi khổ", "all"], desktop: ["máy tính", "desktop"], tablet: ["máy tính bảng", "tablet"], mobile: ["điện thoại", "phone"] };
/** Giá trị dễ đọc: màu → tên (mã), bật/tắt, theo khổ → "điện thoại: …". */
export function readable(v: unknown, key = "", lang = "vi"): string {
  const vi = !lang.startsWith("en");
  if (v === undefined || v === null || v === "") return "—";
  if (typeof v === "boolean") return v ? (vi ? "bật" : "on") : vi ? "tắt" : "off";
  if (isDeviceValue(v)) return Object.entries(v as Record<string, unknown>).map(([d, x]) => `${DEVICE_LABEL[d]?.[vi ? 0 : 1] ?? d}: ${readable(x, key, lang)}`).join(" · ");
  if (typeof v === "string" && /gradient\(/i.test(v)) {
    const hues = [...new Set((v.match(/#[0-9a-f]{3,8}\b|rgba?\([^)]*\)/gi) ?? []).map((c) => colorName(c, lang)))];
    return hues.length ? `${hues.slice(0, 4).join(", ")}${hues.length > 4 ? "…" : ""}` : vi ? "nhiều màu" : "several colours";
  }
  if (typeof v === "string" && looksColor(key, v)) return `${colorName(v, lang)} (${v.toUpperCase()})`;
  if (typeof v === "object") return vi ? "Đã đặt" : "Set";
  const s = String(v);
  return s.length > 60 ? s.slice(0, 59) + "…" : s;
}
const swatch = (v: unknown) => (typeof v === "string" && rgbOf(v) ? v : isDeviceValue(v) ? Object.values(v as Record<string, unknown>).find((x) => typeof x === "string" && rgbOf(x)) as string | undefined : undefined);

/** Giá trị chọn của ô kiểu dáng chưa có nhãn riêng (Căn chữ, Chữ hoa / thường, Đổ bóng…): như chữ trên Inspector. */
const OPTION_TEXT: Record<string, [string, string]> = {
  left: ["Trái", "Left"], center: ["Giữa", "Center"], right: ["Phải", "Right"], justify: ["Đều hai bên", "Justify"],
  none: ["Không", "None"], normal: ["Thường", "Normal"], italic: ["Nghiêng", "Italic"],
  uppercase: ["CHỮ HOA", "UPPERCASE"], lowercase: ["chữ thường", "lowercase"], capitalize: ["Hoa Đầu Từ", "Capitalise"],
  underline: ["Gạch chân", "Underline"], "line-through": ["Gạch ngang", "Strikethrough"],
  solid: ["Liền", "Solid"], dashed: ["Gạch", "Dashed"], dotted: ["Chấm", "Dotted"],
  sm: ["Nhẹ", "Small"], md: ["Vừa", "Medium"], lg: ["Đậm", "Large"], xl: ["Rất đậm", "Extra large"],
  body: ["Phông nội dung", "Body font"], heading: ["Phông tiêu đề", "Heading font"], mono: ["Phông đều nét", "Monospace"],
  compact: ["Chặt", "Compact"], roomy: ["Rộng", "Roomy"],
  fast: ["Nhanh", "Fast"], slow: ["Chậm", "Slow"],
  relative: ["Lệch khỏi chỗ cũ", "Offset"], absolute: ["Đặt tự do", "Free"], fixed: ["Ghim trên màn hình", "Pinned to screen"],
  "top left": ["Góc trên trái", "Top left"], "top right": ["Góc trên phải", "Top right"], "bottom left": ["Góc dưới trái", "Bottom left"], "bottom right": ["Góc dưới phải", "Bottom right"],
  guest: ["Khách chưa đăng nhập", "Signed-out visitors"], user: ["Người đã đăng nhập", "Signed-in users"],
};
function optionText(value: string, lang: string): string {
  const vi = !lang.startsWith("en");
  const own = OPTION_TEXT[value]?.[vi ? 0 : 1];
  if (own) return own;
  const style = ((messages("blockStyle", lang) as Record<string, unknown>).opt ?? {}) as Record<string, unknown>;
  const hints = messages("hints", lang) as Record<string, unknown>;
  const found = style[value] ?? hints[`value.${value}`];
  if (typeof found === "string" && found) return found;
  return /^[\d.]+(\/[\d.]+)?$/.test(value) ? value : vi ? "Đã chọn" : "Selected";
}

// ---------------------------------------------------------------- chữ
const plain = (inline?: RichNode[]) => (inline ?? []).map((n) => (n.type === "text" ? n.text ?? "" : n.type === "hardBreak" ? "\n" : "")).join("");
const textOf = (b?: BNode | null): string => (!b ? "" : b.inline ? plain(b.inline) : typeof b.attrs?.text === "string" ? b.attrs.text : (b.content ?? []).map(textOf).filter(Boolean).join(" · "));
/** Chữ thêm / bỏ, cắt bớt phần giữ nguyên ở giữa (giữ ≤ 3 từ quanh chỗ đổi). */
export function textParts(before: string, after: string): TextPart[] {
  const parts: TextPart[] = [];
  let pos = 0;
  for (const c of diffWords(before, after)) {
    if (c.before.from > pos) parts.push({ op: "same", text: before.slice(pos, c.before.from) });
    if (c.before.to > c.before.from) parts.push({ op: "del", text: before.slice(c.before.from, c.before.to) });
    if (c.after.to > c.after.from) parts.push({ op: "add", text: after.slice(c.after.from, c.after.to) });
    pos = c.before.to;
  }
  if (pos < before.length) parts.push({ op: "same", text: before.slice(pos) });
  return parts.map((p, i) => {
    if (p.op !== "same") return p;
    const words = p.text.split(/(\s+)/);
    if (words.length <= 7) return p;
    const head = i === 0 ? "" : words.slice(0, 6).join("");
    const tail = i === parts.length - 1 ? "" : words.slice(-6).join("");
    return { op: "same", text: `${head}${head || i === 0 ? "… " : ""}${tail}`.replace(/^… $/, "…") };
  });
}

// ---------------------------------------------------------------- các dòng
export function changeRows(ctx: Ctx, ch: AiChange): ChangeRow[] {
  const lang = ctx.lang ?? "vi";
  const vi = !lang.startsWith("en");
  const cur = ctx.store.block(ch.blockId);
  const type = cur?.type ?? ch.before?.type ?? "";
  const title = ctx.registry.get(type)?.title ?? type;
  const controls = aiControls(ctx.registry, type, lang);
  const ctl = (key: string) => controls.find((c) => c.key === key) ?? controls.find((c) => key.startsWith(c.key + "."));
  if (ch.kind === "insert") return [{ key: "", label: vi ? "Khối mới" : "New block", tab: "settings", before: "—", after: `${title}${textOf(cur) ? `: ${readable(textOf(cur))}` : ""}` }];
  if (ch.kind === "remove") return [{ key: "", label: vi ? "Đã xoá" : "Removed", tab: "settings", before: `${title}${textOf(ch.before) ? `: ${readable(textOf(ch.before))}` : ""}`, after: "—" }];
  if (ch.kind === "move") return [{ key: "", label: vi ? "Vị trí" : "Position", tab: "settings", before: `#${(ch.from?.index ?? 0) + 1}`, after: `#${(ctx.store.locate(ch.blockId)?.index ?? 0) + 1}` }];
  const rows: ChangeRow[] = [];
  const seen = new Set<string>();
  const push = (key: string, b: unknown, a: unknown, tab?: ChangeRow["tab"]) => {
    if (seen.has(key) || same(b, a)) return;
    seen.add(key);
    const c = ctl(key);
    const colors = { before: swatch(b), after: swatch(a) };
    const display = (value: unknown): string => {
      if (isDeviceValue(value)) return Object.entries(value as Record<string, unknown>)
        .map(([d, v]) => `${DEVICE_LABEL[d][vi ? 0 : 1]}: ${display(v)}`).join(" · ");
      if (c?.kind === "enum" && value != null && value !== "") {
        const label = c.optionLabels?.[String(value)] ?? MOTION_LABELS[c.path ?? c.key]?.[vi ? 0 : 1]?.[String(value)];
        if (label && label !== String(value)) return label;
        return optionText(String(value), lang);
      }
      return readable(value, key, lang);
    };
    const known = c?.label && c.label !== key;
    rows.push({ key, label: known ? c.label : vi ? "Thiết lập khối" : "Block setting", tab: tab ?? c?.tab ?? "settings", before: display(b), after: display(a), ...(colors.before || colors.after ? { colors } : {}) });
  };
  const keys = ch.keys.length ? ch.keys : ["text"];
  // style gộp và color.* là cùng một chỗ: tách "style" thành các lá, bỏ trùng
  for (const key of keys.includes("style") ? keys.filter((k) => !k.includes(".")) : keys) {
    if (key === "text" || key === "content") {
      const b = textOf(ch.before), a = textOf(cur);
      if (b !== a && !seen.has("text")) { seen.add("text"); rows.push({ key: "text", label: vi ? (key === "content" ? `Chữ trong ${title.toLowerCase()}` : "Chữ") : "Text", tab: "settings", before: readable(b), after: readable(a), text: textParts(b, a) }); }
      else if (key === "content" && !seen.has("content")) { seen.add("content"); rows.push({ key: "content", label: vi ? "Cấu trúc" : "Structure", tab: "settings", before: `${ch.before?.content?.length ?? 0}`, after: `${cur?.content?.length ?? 0}` }); }
      continue;
    }
    if (key === "marks") {
      rows.push({ key: "", label: vi ? "Định dạng đoạn chữ" : "Text formatting", tab: "settings",
        before: vi ? "Trước khi sửa" : "Previous", after: vi ? "Đã cập nhật" : "Updated" });
      continue;
    }
    if (key === "parts") {
      // Kiểu của từng phần (Nút, Ảnh, Tiêu đề hộp…): một dòng mỗi ô, nhãn "Phần: Ô"
      const bp = (ch.before?.attrs?.parts ?? {}) as Record<string, Record<string, unknown>>, ap = (cur?.attrs?.parts ?? {}) as Record<string, Record<string, unknown>>;
      for (const name of new Set([...Object.keys(bp), ...Object.keys(ap)])) for (const state of ["style", "hover", "active"]) {
        for (const leaf of styleLeaves(bp[name]?.[state], ap[name]?.[state])) {
          const id = `parts.${name}.${state === "style" ? "" : `${state}.`}${leaf}`;
          push(id, get(bp[name]?.[state], leaf), get(ap[name]?.[state], leaf), "style");
        }
      }
      continue;
    }
    if (key === "type") { push("type", ctx.registry.get(ch.before?.type ?? "")?.title ?? ch.before?.type, title); continue; }
    if (key === "style" || key.includes(".")) {
      const bs = ch.before?.attrs?.style, as = cur?.attrs?.style;
      const leaves = key === "style" ? styleLeaves(bs, as) : [key];
      for (const leaf of leaves) push(leaf, get(bs, leaf), get(as, leaf));
      continue;
    }
    push(key, ch.before?.attrs?.[key], cur?.attrs?.[key]);
  }
  return rows;
}

/** Nhãn ngắn trên viền khối: "Màu chữ hàng tiêu đề: xanh dương → đỏ". */
export function shortLabel(rows: ChangeRow[], lang = "vi"): string {
  const r = rows.find((x) => !x.text && x.key) ?? rows[0];
  if (!r) return "";
  const v = (s: string) => s.replace(/\s*\(#[0-9A-F]+\)$/i, "");
  const more = rows.length > 1 ? (lang.startsWith("en") ? ` +${rows.length - 1}` : ` +${rows.length - 1} chỗ`) : "";
  return r.text ? `${r.label}${more}` : `${r.label}: ${v(r.before)} → ${v(r.after)}${more}`;
}

export { appliedTextMarks } from "../text/ai-diff";

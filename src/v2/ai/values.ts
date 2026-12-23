import { ICON_NAMES, normalizeGradient, resolveIcon } from "@ecomcx/ecomweb-content";
import { motion as motionVi } from "../../locales/vi/motion";
import { motion as motionEn } from "../../locales/en/motion";
import type { AiControl } from "./controls";

// ---------------------------------------------------------------- chuẩn hoá giá trị
export const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "d").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
export const str = (v: unknown) => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "");
export const isObjLike = (v: unknown) => !!v && typeof v === "object" && !Array.isArray(v);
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
const THEME_COLOR = /^(primary|secondary|accent|muted|surface)(-fg)?(\/[1-9]\d?)?$/;
export const COLOR_RE = /^(#[0-9a-f]{3,8}|(rgb|hsl)a?\([\d\s.,%/]{1,40}\))$/i;
const LENGTH_RE = /^(0|-?\d{1,4}(\.\d{1,3})?(px|rem|em|%|vw|vh))$/;
const SIZE_PRESET = /^(xs|sm|md|base|lg|xl|[2-6]xl)$/;
const CLEAR = new Set(["", "mac dinh", "default", "bo", "xoa", "reset", "theo theme", "theo giao dien"]);

// Chỉ chuỗi rỗng hoặc đúng từ "mặc định / bỏ…" mới là xoá — "+", "!=", "," là giá trị thật
export const isClear = (v: unknown) => v === null || v === undefined || (typeof v === "string" && (!v.trim() || (!!fold(v) && CLEAR.has(fold(v)))));

export function columnWidth(raw: unknown): number | undefined {
  const value = typeof raw === "number" || typeof raw === "string" ? Number(String(raw).trim().replace(/%$/, "")) : NaN;
  return Number.isFinite(value) && value >= 1 && value <= 100 ? value : undefined;
}

export function isColorValue(raw: unknown, brand: Record<string, string>): boolean {
  if (typeof raw !== "string") return false;
  const value = raw.trim();
  return COLOR_RE.test(value) || THEME_COLOR.test(value) || !!colorStrict(fold(value), brand);
}

export function normalizeValue(c: AiControl, raw: unknown, brand: Record<string, string> = {}): { value: unknown } | { error: string } {
  if (isClear(raw)) return { value: undefined };
  const s = typeof raw === "string" ? raw.trim() : raw;
  switch (c.kind) {
    case "gradient": {
      const g = gradientFrom(raw, brand);
      if (!g && colorStrict(fold(str(s)), brand)) return { error: `“${str(s)}” là một màu đơn: đặt ở ô ${/text/i.test(c.key) ? "Màu chữ (color.text)" : "Màu nền (color.background)"}, chuyển màu sẽ tự gỡ` };
      return g ? { value: g } : { error: `“${str(s)}” không phải chuyển màu (vd "xanh đỏ" hoặc linear-gradient(135deg, #1e88e5 0%, #e53935 100%))` };
    }
    case "textShadow": {
      const sh = shadowParts(raw, brand, { x: 0, y: 2, blur: 4 });
      return sh ? { value: { x: sh.x, y: sh.y, blur: sh.blur, color: sh.color } } : { error: "cần màu bóng (vd \"hồng\", \"#00000066\") hoặc {x,y,blur,color}" };
    }
    case "shadow": {
      const name = str(s).toLowerCase();
      if (c.options?.includes(name)) return { value: name };
      const word = SHADOW_WORDS[fold(str(s))];
      if (word) return { value: word };
      const sh = shadowParts(raw, brand, { x: 0, y: 6, blur: 18 });
      // Bóng có màu không có trong lựa chọn sẵn → giá trị CSS (bộ chạy lệnh ghi thành CSS riêng của khối)
      return sh ? { value: { css: `${sh.x}px ${sh.y}px ${sh.blur}px ${sh.spread ? `${sh.spread}px ` : ""}${/^#[0-9a-f]{6}$/i.test(sh.color) ? `${sh.color}8c` : sh.color}` } } : { error: `“${str(s)}” không phải bóng: ${(c.options ?? []).join(", ")} hoặc một màu` };
    }
    case "icon": {
      const icon = iconName(str(s));
      return icon ? { value: icon } : { error: `không có biểu tượng “${str(s)}”; thử tên tiếng Anh gần nghĩa (vd: smile, coffee, ${ICON_NAMES.slice(0, 14).join(", ")})` };
    }
    case "color": {
      if (typeof s !== "string") return { error: "cần một màu" };
      if (COLOR_RE.test(s)) return { value: s.toLowerCase() };
      // Tên màu của theme (website định nghĩa --ecx-color-*), kể cả kèm độ đậm "primary/40"
      if (THEME_COLOR.test(s)) return { value: s };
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
      if (c.key === "backdropBlur" && typeof s === "string" && /^\d+$/.test(s)) return { value: `${s}px` };
      // Từng cạnh ({ bottom: "16px" }): chỉ đổi cạnh được nhắc
      if ((c.key === "padding" || c.key === "margin") && isObjLike(raw)) {
        const sides = Object.entries(raw as Record<string, unknown>).map(([side, v]) => [side, typeof v === "number" ? (v ? `${v}px` : "0") : toPx(str(v).trim().toLowerCase())] as const);
        if (sides.length && sides.every(([side, v]) => ["top", "right", "bottom", "left"].includes(side) && (LENGTH_RE.test(v) || v === "auto" && c.key === "margin" && (side === "left" || side === "right")))) return { value: Object.fromEntries(sides) };
      }
      if (typeof s !== "string") return { error: "cần một cỡ (vd 16px)" };
      // Viết tắt kiểu CSS cho đệm / lề ("0 0 16px 0", "8px 16px"): trên phải dưới trái, như ô 4 cạnh của Inspector
      const parts = s.trim().toLowerCase().split(/\s+/);
      const fits = (side: string, v: string) => LENGTH_RE.test(v) || v === "auto" && c.key === "margin" && (side === "left" || side === "right");
      if (c.key === "margin" && parts.length === 1 && parts[0] === "auto") return { value: { left: "auto", right: "auto" } };
      if ((c.key === "padding" || c.key === "margin") && parts.length >= 2 && parts.length <= 4) {
        const len = parts.map(toPx).map((p) => (/^-?\d{1,4}(\.\d{1,3})?$/.test(p) ? (p === "0" ? "0" : `${p}px`) : p));
        const [top, right = top, bottom = top, left = right] = len;
        if (Object.entries({ top, right, bottom, left }).every(([side, v]) => fits(side, v))) return { value: { top, right, bottom, left } };
      }
      const t = toPx(s.replace(/\s+/g, "").toLowerCase().replace(",", "."));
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
      // "bật hiệu ứng" không nói kiểu nào: lấy kiểu đầu tiên
      if (s === true && opts[0] === "none" && opts.length > 1) return { value: opts[1] };
      const v = str(s).trim();
      // Kiểu đánh số: "ABC" là chữ hoa, "abc" là chữ thường (đọc chữ gốc trước khi bỏ hoa / thường)
      if (opts.includes("upper-alpha")) {
        const bare = v.replace(/^(kiểu|dấu|đánh)\s+/i, "");
        if (/^(ABC|A B C|A, B, C)$/.test(bare)) return { value: "upper-alpha" };
        if (/^(abc|a b c|a, b, c)$/.test(bare)) return { value: "lower-alpha" };
        if (/^(III|I II III|I, II, III)$/.test(bare) && opts.includes("upper-roman")) return { value: "upper-roman" };
      }
      if (opts.includes(v)) return { value: v };
      const f = fold(v);
      const motionLabels = MOTION_LABELS[c.path ?? c.key];
      const hit = opts.find((o) => fold(o) === f || fold(c.optionLabels?.[o] ?? "") === f
        || motionLabels?.some((labels) => labels[o] && fold(labels[o]) === f))
        ?? opts.find((o) => (ENUM_WORDS[f] ?? []).includes(o));
      if (hit !== undefined) return { value: hit };
      return { error: `“${v}” không có trong lựa chọn: ${opts.join(", ")}` };
    }
    case "devices": {
      const list = (Array.isArray(s) ? s : str(s).split(/[,\s]+/)).map((d) => DEVICE_WORDS[fold(str(d))] ?? str(d)).filter((d) => ["desktop", "tablet", "mobile"].includes(d));
      return list.length ? { value: [...new Set(list)] } : { error: "cần khổ: desktop, tablet, mobile" };
    }
    default: return typeof s === "string" || typeof s === "number" ? { value: String(typeof raw === "string" ? raw : s) } : { error: "cần là chữ" };
  }
}
export const MOTION_LABELS: Record<string, Array<Record<string, string>>> = {
  "motion.in": [motionVi.in, motionEn.in],
  "motion.loop": [motionVi.loops, motionEn.loops],
  "motion.ease": [motionVi.eases, motionEn.eases],
  "motion.parallax": [motionVi.parallaxes, motionEn.parallaxes],
  "motion.hover": [motionVi.hv, motionEn.hv],
};
const ENUM_WORDS: Record<string, string[]> = {
  giua: ["center", "middle"], "can giua": ["center", "middle"], centre: ["center"], middle: ["center", "middle"], center: ["center", "middle"],
  trai: ["left", "start"], "can trai": ["left", "start"], left: ["start", "left"], start: ["left", "start"],
  phai: ["right", "end"], "can phai": ["right", "end"], right: ["end", "right"], end: ["right", "end"],
  tren: ["top", "start"], top: ["start", "top"], duoi: ["bottom", "end"], bottom: ["end", "bottom"],
  "deu hai ben": ["justify"], "can deu": ["justify"], ngang: ["row", "horizontal"], doc: ["column", "vertical"],
  dam: ["700", "bold"], bold: ["700"], "rat dam": ["800", "900"], thuong: ["400", "normal"], normal: ["400", "normal"], nghieng: ["italic"],
  "chu hoa": ["uppercase", "upper-alpha"], "in hoa": ["uppercase"], "chu thuong": ["lowercase"], nho: ["sm", "small"], vua: ["md", "medium"], lon: ["lg", "large"], "rat lon": ["xl"],
  "gach chan": ["underline"], "khong": ["none"], "khong co": ["none"], tron: ["circle", "round", "rounded", "disc"], vuong: ["square"],
  "fade up": ["slide-up"], fadeinup: ["slide-up"], fadein: ["fade"], "fade in": ["fade"], "mo dan": ["fade"], "truot len": ["slide-up"], wave: ["float"], song: ["float"], "nhap nho": ["float"], bounce: ["float", "bounce-in"], shake: ["swing"],
  doi: ["double"], kep: ["double"], "vien doi": ["double"], "vien kep": ["double"], cham: ["dotted"], "cham cham": ["dotted"], gach: ["dashed"], "net dut": ["dashed"], lien: ["solid"], "net lien": ["solid"],
  "cham tron": ["disc"], "vong tron": ["circle"], "o vuong": ["square"], "hinh vuong": ["square"], "chu hoa abc": ["upper-alpha"], "hoa abc": ["upper-alpha"], "chu cai hoa": ["upper-alpha"],
  "chu thuong abc": ["lower-alpha"], "chu cai thuong": ["lower-alpha"], so: ["decimal"], "so thu tu": ["decimal"], "so la ma": ["upper-roman"], "dau tich": ["check"], "mui ten": ["arrow"], "gach ngang": ["dash", "line-through"], "gach dau dong": ["dash"],
};
export const DEVICE_WORDS: Record<string, string> = { "dien thoai": "mobile", phone: "mobile", mobile: "mobile", "may tinh bang": "tablet", tablet: "tablet", "may tinh": "desktop", desktop: "desktop", computer: "desktop", pc: "desktop" };


const PX: Record<string, number> = { cm: 96 / 2.54, mm: 96 / 25.4, in: 96, pt: 96 / 72, pc: 16 };
/** cm / mm / in / pt (đơn vị in ấn người dùng hay nói) → px làm tròn. */
export const toPx = (s: string) => s.replace(/^(-?\d{1,4}(?:\.\d+)?)(cm|mm|in|pt|pc)$/, (_, n: string, u: string) => `${Math.round(Number(n) * PX[u])}px`);

/** Đúng MỘT tên màu (không lẫn chữ khác): dùng để tách "xanh đỏ" thành hai màu. */
function colorStrict(words: string, brand: Record<string, string>): string | null {
  if (!words) return null;
  const hit = COLOR_WORDS[words] ?? CSS_COLORS[words.replace(/ /g, "")] ?? brand[words];
  if (hit) return hit;
  const vi = VI_BASES.find(([re]) => re.test(words));
  if (!vi) return null;
  const rest = words.replace(vi[0], "").replace(new RegExp(LIGHT_RE, "g"), "").replace(new RegExp(DARK_RE, "g"), "").trim();
  return rest ? null : colorFromWords(words);
}
/** Lời nói đến chuyển màu (dùng để hiểu giá trị màu là một chuyển màu, không phải một màu). */
export const GRADIENT_RE = /gradient|gadient|chuyển\s+(màu|sắc)|chuyen\s+(mau|sac)/i;
const JOINERS = new Set(["đến", "tới", "từ", "sang", "và", "to", "and", "from", "den,"]);
/** Chuyển màu: CSS đã đúng, tên preset, danh sách màu, hoặc chữ ("chuyển màu xanh đỏ") → linear-gradient. */
export function gradientFrom(raw: unknown, brand: Record<string, string> = {}): string | null {
  if (typeof raw === "string" && /^\s*(linear|radial)-gradient\(/i.test(raw)) return normalizeGradient(raw) ?? null;
  let colors: string[] = [];
  const list = Array.isArray(raw) ? raw : isObjLike(raw) ? [(raw as any).from, (raw as any).to] : null;
  if (list) colors = list.map((x) => (COLOR_RE.test(str(x)) ? str(x).toLowerCase() : colorStrict(fold(str(x)), brand) ?? "")).filter(Boolean);
  else {
    const words = str(raw).toLowerCase().replace(GRADIENT_RE, " ").replace(/\b(màu|mau)\b/g, " ")
      .split(/[\s,>→\-/+&]+/).filter((w) => w && !JOINERS.has(w));
    for (let i = 0; i < words.length;) {
      if (COLOR_RE.test(words[i])) { colors.push(words[i]); i++; continue; }
      let n = Math.min(4, words.length - i), found: string | null = null;
      for (; n >= 1 && !found; n--) found = colorStrict(fold(words.slice(i, i + n).join(" ")), brand);
      if (found) { colors.push(found); i += n + 1; } else i++;
    }
  }
  if (colors.length < 2) return null;
  const stops = colors.slice(0, 6);
  return normalizeGradient(`linear-gradient(135deg, ${stops.map((c, i) => `${c} ${Math.round((i * 100) / (stops.length - 1))}%`).join(", ")})`) ?? null;
}
const SHADOW_WORDS: Record<string, string> = { khong: "none", "khong co": "none", "tat": "none", nhe: "sm", "rat nhe": "sm", vua: "md", "trung binh": "md", dam: "lg", manh: "lg", "rat dam": "xl", "rat manh": "xl", co: "md" };
/** Bóng: một màu ("hồng"), "x y mờ [lan] màu", hoặc {x,y,blur,color}. */
function shadowParts(raw: unknown, brand: Record<string, string>, base: { x: number; y: number; blur: number }) {
  const colorOf = (x: string) => (COLOR_RE.test(x) ? x.toLowerCase() : colorStrict(fold(x.replace(/\b(bóng|màu|đổ)\b/gi, " ")), brand));
  if (isObjLike(raw)) {
    const o = raw as Record<string, unknown>;
    const color = colorOf(str(o.color));
    const n = (v: unknown, d: number) => (Number.isFinite(Number(v)) && v !== undefined && v !== "" ? Math.round(Number(v)) : d);
    return color ? { x: n(o.x, base.x), y: n(o.y, base.y), blur: n(o.blur, base.blur), spread: n(o.spread, 0), color } : null;
  }
  const text = str(raw).trim();
  const m = /^(-?\d+)(?:px)?\s+(-?\d+)(?:px)?\s+(\d+)(?:px)?(?:\s+(-?\d+)(?:px)?)?\s+(.+)$/.exec(text);
  const color = colorOf(m ? m[5] : text);
  if (!color) return null;
  return m ? { x: Number(m[1]), y: Number(m[2]), blur: Number(m[3]), spread: Number(m[4] ?? 0), color } : { ...base, spread: 0, color };
}
const ICON_WORDS: Record<string, string> = {
  "mat cuoi": "face-slightly-smiling", "cuoi": "face-slightly-smiling", smile: "face-slightly-smiling", smiley: "face-slightly-smiling", "mat buon": "face-slightly-frowning", frown: "face-slightly-frowning", vuong: "square", "hinh vuong": "square", tron: "circle", "hinh tron": "circle", sao: "star", "ngoi sao": "star",
  "trai tim": "heart", tim: "heart", tich: "check", "dau tich": "check", v: "check", "mui ten": "arrow-right", "mui ten phai": "arrow-right", cong: "plus", tru: "minus", chuong: "bell", "dien thoai": "phone", "nha": "home", "khoa": "lock", "qua": "gift", "gio hang": "shopping-cart", "lua": "flame",
};
/** Người dùng / AI hay gửi thẳng emoji thay cho tên biểu tượng. */
const EMOJI_ICONS: Array<[RegExp, string]> = [
  [/[😀-😆😊🙂😄☺]/u, "mat cuoi"], [/[☹🙁😞😢]/u, "mat buon"], [/[⭐🌟]/u, "star"], [/[❤💖💕♥]/u, "heart"], [/[✅✔☑]/u, "check"], [/[❌✖]/u, "x"], [/[📞☎📱]/u, "phone"],
  [/[✉📧]/u, "mail"], [/📍/u, "map-pin"], [/🔥/u, "flame"], [/🎁/u, "gift"], [/[🏠🏡]/u, "home"], [/[🔒🔑]/u, "lock"], [/🛒/u, "shopping-cart"], [/🔔/u, "bell"], [/[⏰🕒]/u, "clock"], [/➡/u, "arrow-right"],
];
export function iconName(raw: string): string | null {
  const emoji = EMOJI_ICONS.find(([rx]) => rx.test(raw))?.[1];
  const t = (emoji ?? raw).trim();
  if (t === "none" || resolveIcon(t)) return t;
  const f = fold(t.replace(/^(icon|biểu tượng|hình)\s+/i, ""));
  const name = ICON_WORDS[f] ?? f.replace(/ /g, "-");
  return resolveIcon(name) ? name : null;
}

import { normalizeParts, normalizeStyle, scopeCustomCss, type RichNode } from "@ecomcx/ecomweb-content";
import type { BNode } from "../core/model";
import { pathGet, pathSet } from "../ui/device-style";
import { CSS_PROPS } from "./fields";

/**
 * Hiệu lực nhìn thấy của bài (plan 81 lớp 3): giá trị bị che (chữ chuyển màu che màu chữ, nền chuyển màu che màu nền, CSS riêng đè,
 * phần CSS bị lọc bỏ, khổ nhỏ trùng khổ lớn) và dữ liệu không hiển thị (tên khối, khoá) không tính là "đã đổi".
 */
type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
const NOT_VISIBLE = new Set(["customName", "metadata", "lock", "templateLock"]);

/** Thuộc tính CSS mà CSS riêng đặt cho chính khối (quy tắc `selector { … }`, không tính :hover, con cháu, @media). */
export function ownCssProps(css: unknown): Set<string> {
  const out = new Set<string>();
  if (typeof css !== "string") return out;
  const clean = scopeCustomCss(css, ".x").css.replace(/@[^{]+\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, "");
  // Khối nút: quy tắc viết dạng `.x:is(a), .x a` cũng là "chính nó"
  for (const m of clean.matchAll(/(?:^|\})\s*\.x(?::is\(a\),\.x a)?\{([^}]*)\}/g))
    for (const d of m[1].split(";")) { const p = d.split(":")[0].trim().toLowerCase(); if (p) out.add(p); }
  return out;
}

/** Bỏ khổ nhỏ trùng với giá trị nó đang kế thừa. */
function compactDevices(v: unknown): unknown {
  if (Array.isArray(v)) return v;
  if (!isObj(v)) return v;
  const keys = Object.keys(v);
  if (keys.length && keys.every((k) => k === "base" || k === "tablet" || k === "mobile")) {
    const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
    const out: Obj = { ...v };
    if (same(out.mobile, out.tablet ?? out.base)) delete out.mobile;
    if (same(out.tablet, out.base)) delete out.tablet;
    return Object.keys(out).length === 1 && "base" in out ? out.base : out;
  }
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, compactDevices(x)]));
}

export function effectiveStyle(raw: unknown): Obj {
  let style = (normalizeStyle(raw as never) ?? {}) as Obj;
  const drop = (path: string) => { if (pathGet(style, path) !== undefined) style = (pathSet(style, path, undefined) ?? {}) as Obj; };
  if (style.textGradient) drop("color.text");
  if (style.gradient) drop("color.background");
  if (typeof style.customCss === "string") {
    const props = ownCssProps(style.customCss);
    for (const [path, list] of Object.entries(CSS_PROPS)) if (list.some((p) => props.has(p))) drop(path);
    style = { ...style, customCss: scopeCustomCss(style.customCss, ".x").css || undefined };
  }
  return compactDevices(style) as Obj;
}

const textFilled = (style: unknown) => isObj(style) && !!style.textGradient;
const stripMarks = (inline: RichNode[]) => inline.map((n) => {
  if (!n.marks?.some((m) => m.type === "textStyle")) return n;
  const marks = n.marks.flatMap((m) => {
    if (m.type !== "textStyle") return [m];
    const { color, ...rest } = (m.attrs ?? {}) as Record<string, unknown>;
    return Object.values(rest).some(Boolean) ? [{ ...m, attrs: rest }] : [];
  });
  return { ...n, marks: marks.length ? marks : undefined };
});

/** Lược đồ thuộc tính theo loại khối: giá trị bằng mặc định = như không đặt (bài hiện như nhau). */
type Specs = (type: string) => Record<string, { default?: unknown }> | undefined;
function effective(b: BNode, filled: boolean, specs?: Specs): unknown {
  const defaults = specs?.(b.type);
  const attrs: Obj = Object.fromEntries(Object.entries(b.attrs).filter(([k, v]) => !NOT_VISIBLE.has(k) && v !== undefined && !(v === "" && defaults?.[k]?.default === undefined) && JSON.stringify(v) !== JSON.stringify(defaults?.[k]?.default)));
  const style = effectiveStyle(attrs.style);
  // Trong vùng chữ chuyển màu, màu chữ riêng của con không hiện (nét chữ trong suốt)
  const gradientText = filled || textFilled(style);
  if (filled) delete (style.color as Obj | undefined)?.text;
  attrs.style = Object.keys(style).length ? style : undefined;
  const parts = normalizeParts(attrs.parts);
  // CSS riêng của nút trúng chính nút: nó che cả kiểu của phần "nút"
  const custom = b.type === "button" ? ownCssProps((b.attrs.style as Obj | undefined)?.customCss) : new Set<string>();
  const uncovered = (s: Obj) => Object.entries(CSS_PROPS).reduce((out, [path, props]) => (props.some((p) => custom.has(p)) ? (pathSet(out, path, undefined) ?? {}) as Obj : out), s);
  attrs.parts = parts ? Object.fromEntries(Object.entries(parts).map(([name, p]) =>
    [name, Object.fromEntries(Object.entries(p).map(([state, s]) => [state, state === "hidden" ? s : state === "style" ? uncovered(effectiveStyle(s)) : effectiveStyle(s)]))])) : undefined;
  return { id: b.id, type: b.type, attrs, inline: b.inline && (gradientText ? stripMarks(b.inline) : b.inline), content: b.content?.map((c) => effective(c, gradientText, specs)) };
}

const stable = (v: unknown): string => {
  if (Array.isArray(v)) return `[${v.map(stable).join(",")}]`;
  // Đối tượng rỗng (kể cả rỗng sau khi bỏ phần bị che) = như không có
  if (isObj(v)) return `{${Object.keys(v).sort().flatMap((k) => { const x = v[k] === undefined ? "{}" : stable(v[k]); return x === "{}" ? [] : [`${JSON.stringify(k)}:${x}`]; }).join(",")}}`;
  return JSON.stringify(v ?? null);
};
export const visibleSignature = (blocks: BNode[], specs?: Specs): string => stable(blocks.map((b) => effective(b, false, specs)));

/** Thứ đang che một ô (để nói lý do cho đúng). */
export function coveredBy(style: unknown, path: string): string | null {
  const s = (normalizeStyle(style as never) ?? {}) as Obj;
  if (path === "color.text" && s.textGradient) return "chữ chuyển màu (textGradient) đang che màu chữ";
  if (path === "color.background" && s.gradient) return "nền chuyển màu (gradient) đang che màu nền";
  const props = ownCssProps(s.customCss);
  if (CSS_PROPS[path]?.some((p) => props.has(p))) return `CSS riêng của khối (customCss) đang đặt ${CSS_PROPS[path].find((p) => props.has(p))}`;
  return null;
}

/** Khung không tô nền vẫn có hình học, kể cả khi các khối con đều trống. */
export function layoutSignature(el: Element): string {
  const origin = el.ownerDocument.documentElement.getBoundingClientRect();
  return [el, ...el.querySelectorAll("[data-ecx-block]")].map((node) => {
    if (!node.getClientRects().length) return "-";
    const r = node.getBoundingClientRect();
    return [r.left - origin.left, r.top - origin.top, r.width, r.height].map((n) => Math.round(n * 100) / 100).join(",");
  }).join(";");
}

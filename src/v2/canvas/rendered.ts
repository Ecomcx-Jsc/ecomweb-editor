import { FORCE_PROPS } from "@ecomcx/ecomweb-content";
import type { EditorStore } from "../core/store";
import { mapBlock } from "../core/ops";

/**
 * Thứ người dùng THẬT SỰ thấy trong khung soạn, đọc từ trình duyệt (kiểu đã tính, vị trí thật) chứ không suy từ dữ liệu.
 * Bảng thiết lập (giá trị đang hiện của ô chưa đặt) và AI (lệnh có đổi gì trên trang không) dùng chung.
 */
const TEXT = ["color", "-webkit-text-fill-color", "-webkit-text-stroke", "font-family", "font-size", "font-weight", "font-style", "line-height", "letter-spacing", "text-transform", "text-shadow", "writing-mode", "text-align"];
const BOX = [
  "visibility", "opacity", "filter", "backdrop-filter", "mix-blend-mode", "clip-path", "mask-image", "transform", "rotate", "scale", "translate",
  "background-color", "background-image", "background-position", "background-size", "background-repeat", "background-attachment", "background-clip", "background-blend-mode",
  "border-top", "border-right", "border-bottom", "border-left", "border-radius", "box-shadow", "text-decoration-line", "text-decoration-color",
  "animation-name", "animation-duration", "animation-delay", "animation-iteration-count", "object-fit", "object-position", "fill", "stroke", "stroke-width",
];
/** Trị số của phần tử không vẽ gì: khung bọc trống như vậy có hay không, mắt không thấy khác. */
const BLANK: Record<string, RegExp> = {
  "background-color": /^(rgba\(0, 0, 0, 0\)|transparent)$/, "background-image": /^none$/, "box-shadow": /^none$/, opacity: /^1$/, filter: /^none$/, "backdrop-filter": /^none$/,
  "mix-blend-mode": /^normal$/, "clip-path": /^none$/, "mask-image": /^none$/, "text-decoration-line": /^none$/, "animation-name": /^none$/,
};
const MEDIA = /^(IMG|SVG|VIDEO|AUDIO|IFRAME|CANVAS|INPUT|SELECT|TEXTAREA|HR|PROGRESS|METER|PATH|CIRCLE|RECT|LINE|POLYLINE|POLYGON|ELLIPSE)$/;
/** Công cụ của trình soạn, người đọc không thấy. */
const EDITOR_UI = ".ecx-toolbar, .ecx-resize, .ecx-handle, [data-ecx-ui]";
const LIMIT = 400;

const read = (st: CSSStyleDeclaration, props: string[]) => props.map((p) => st.getPropertyValue(p)).join("|");
const bordered = (st: CSSStyleDeclaration) => ["top", "right", "bottom", "left"].some((s) => parseFloat(st.getPropertyValue(`border-${s}-width`)) > 0);
const paints = (st: CSSStyleDeclaration) => bordered(st) || Object.entries(BLANK).some(([p, blank]) => { const v = st.getPropertyValue(p); return !!v && !blank.test(v); });

/** Dấu vân tay hình ảnh của khối: hai lần giống nhau = người dùng không thấy gì đổi. Chỉ kể phần tử có vẽ ra gì đó, kèm vị trí và cỡ thật. */
export function renderedSignature(el: Element | null | undefined): string {
  const win = el?.ownerDocument.defaultView;
  if (!el || !win) return "";
  const origin = el.ownerDocument.documentElement.getBoundingClientRect();
  const out: string[] = [];
  for (const node of [el, ...el.querySelectorAll("*")].slice(0, LIMIT)) {
    if (node.closest(EDITOR_UI)) continue;
    const st = win.getComputedStyle(node);
    if (st.display === "none") continue;
    const words = [...node.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join("").trim();
    const media = MEDIA.test(node.tagName.toUpperCase());
    if (words || media || paints(st)) {
      const r = node.getBoundingClientRect();
      out.push([r.left - origin.left, r.top - origin.top, r.width, r.height].map(Math.round).join(","), read(st, BOX));
      if (words || media) out.push(words, read(st, TEXT), ...["src", "href", "d", "poster"].map((a) => node.getAttribute(a) ?? ""));
    }
    if (st.display === "list-item") out.push(st.listStyleType, st.listStyleImage, st.listStylePosition, read(win.getComputedStyle(node, "::marker"), TEXT));
    for (const pseudo of ["::before", "::after"]) {
      const p = win.getComputedStyle(node, pseudo);
      if (!/^(none|normal|)$/.test(p.content)) out.push(p.content, p.width, p.height, p.inset, read(p, BOX), read(p, TEXT));
    }
  }
  return out.join("\n");
}

type Rule = { selector: string; style: CSSStyleDeclaration };
/** Mọi quy tắc CSS đang có hiệu lực ở khổ này, tách từng bộ chọn. Tệp khác tên miền trình duyệt không cho đọc → bỏ qua. */
function activeRules(doc: Document): Rule[] {
  const out: Rule[] = [];
  const visit = (rules: CSSRuleList) => {
    for (const rule of rules) {
      const r = rule as CSSStyleRule & CSSMediaRule;
      if (r.media && !doc.defaultView!.matchMedia(r.media.mediaText).matches) continue;
      if (r.selectorText && r.style) for (const one of r.selectorText.split(/,(?![^(]*\))/)) out.push({ selector: one.trim(), style: r.style });
      if (r.cssRules?.length) visit(r.cssRules);
    }
  };
  for (const sheet of doc.styleSheets) try { visit(sheet.cssRules); } catch { /* khác tên miền */ }
  return out;
}
const matches = (el: Element, selector: string) => { try { return el.matches(selector); } catch { return false; } };
const count = (s: string, rx: RegExp) => s.match(rx)?.length ?? 0;
const strength = ({ selector, style }: Rule, prop: string) => (style.getPropertyPriority(prop) === "important" ? 1e6 : 0) + count(selector, /#[\w-]+/g) * 1e4
  + count(selector, /\.[\w-]+|\[[^\]]*\]|(?<!:):(?!:|where|is|not)[\w-]+/g) * 100 + count(selector, /(?:^|[\s>+~(])[a-z][\w-]*/gi);
/** Quy tắc do trình soạn sinh cho một khối: ".x.x…". */
const OWN = /(\.ecx-[\w-]+)\1/;
const fromTheme = (rule: Rule) => !/\.ecx-|\.cms-|data-ecx/.test(rule.selector);
const say = (rule: Rule, prop: string) => `${rule.selector} { ${prop}: ${rule.style.getPropertyValue(prop)}${rule.style.getPropertyPriority(prop) ? " !important" : ""} }`;

/** Kiểu đã đặt cho khối (cả các phần) mà theme đang đè: thuộc tính cần ép + quy tắc thủ phạm. */
export function themeConflicts(el: Element | null | undefined): Array<{ prop: string; rule: string }> {
  if (!el?.ownerDocument.defaultView) return [];
  const rules = activeRules(el.ownerDocument), own = rules.filter((r) => OWN.test(r.selector) && !/:hover|::|:not\(#_\)/.test(r.selector));
  const nodes = [el, ...el.querySelectorAll("*")].filter((n) => n.closest("[data-ecx-block]") === el || n === el).slice(0, LIMIT);
  const theme = rules.filter((r) => fromTheme(r) && !/::/.test(r.selector) && nodes.some((n) => matches(n, r.selector)));
  const out = new Map<string, string>();
  if (theme.length) for (const mine of own) for (const node of nodes) {
    if (!matches(node, mine.selector)) continue;
    for (const prop of mine.style) {
      const name = FORCE_PROPS.find((p) => prop === p || prop.startsWith(`${p}-`));
      if (!name || out.has(name)) continue;
      const winner = theme.find((r) => r.style.getPropertyValue(prop) && matches(node, r.selector) && strength(r, prop) > strength(mine, prop));
      if (winner) out.set(name, say(winner, prop));
    }
  }
  return [...out].map(([prop, rule]) => ({ prop, rule }));
}

/** Quy tắc theme ép thẳng lên khối ở các thuộc tính này (kiểu đặt qua biến CSS nên không ép lại được) → nói tên cho người dùng. */
export function themeOverride(el: Element | null | undefined, props: string[]): string | null {
  if (!el || !props.length) return null;
  const nodes = [el, ...el.querySelectorAll(":scope > a")];
  for (const rule of activeRules(el.ownerDocument).filter(fromTheme)) {
    const prop = props.find((p) => rule.style.getPropertyValue(p) && strength(rule, p) >= 300);
    if (prop && nodes.some((n) => matches(n, rule.selector))) return say(rule, prop);
  }
  return null;
}

/** Khối bị theme đè: ghi các thuộc tính cần ép vào kiểu của khối. Trả các quy tắc đã ép; không tạo bước hoàn tác riêng. */
export function forceOverTheme(store: EditorStore, id: string, el: Element | null | undefined): string[] {
  const block = store.block(id);
  if (!block) return [];
  const loc = store.locate(id)!, style = (block.attrs.style ?? {}) as { force?: string[] };
  const found = themeConflicts(el).filter((x) => !style.force?.includes(x.prop));
  if (!found.length) return [];
  const force = [...new Set([...(style.force ?? []), ...found.map((x) => x.prop)])];
  store.commit(loc.docId, mapBlock(store.getState().docs[loc.docId].blocks, id, (b) => ({ ...b, attrs: { ...b.attrs, style: { ...style, force } } })), { history: false, structural: false });
  return found.map((x) => x.rule);
}

/** Phần tử chứa chữ của khối (nút, trích dẫn… bọc nhiều lớp): kiểu chữ đọc ở đây mới đúng cái người dùng thấy. */
export function textElement(el: HTMLElement): HTMLElement {
  const walker = el.ownerDocument.createTreeWalker(el, 4 /* SHOW_TEXT */);
  for (let n = walker.nextNode(); n; n = walker.nextNode())
    if (n.textContent?.trim() && n.parentElement && !n.parentElement.closest(EDITOR_UI)) return n.parentElement;
  return el;
}

/** Chờ khung soạn vẽ xong: React + chuyển màu của trình soạn. Thẻ trình duyệt chạy nền không có khung hình → không chờ mãi. */
export async function settled(el: Element | null | undefined): Promise<void> {
  const soon = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
  await Promise.race([new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))), soon(120)]);
  const moving = (el?.getAnimations?.({ subtree: true }) ?? []).filter((a) => "transitionProperty" in a);
  if (moving.length) await Promise.race([Promise.allSettled(moving.map((a) => a.finished)), soon(400)]);
}

const PLAIN_TEXT: Record<string, string> = { fontSize: "font-size", lineHeight: "line-height", letterSpacing: "letter-spacing" };
const BOX_VALUE: Record<string, string> = { iconSize: "font-size", radius: "border-top-left-radius", "border.width": "border-top-width", "padding.top": "padding-top", "padding.right": "padding-right", "padding.bottom": "padding-bottom", "padding.left": "padding-left", "margin.top": "margin-top", "margin.right": "margin-right", "margin.bottom": "margin-bottom", "margin.left": "margin-left" };
const tenth = (n: number) => Math.round(n * 10) / 10;
/** Giá trị đang hiện của một ô chưa đặt, theo cách người dùng gõ ("24px", "1.5"). Chữ đọc ở phần tử chứa chữ, khung đọc ở chính phần tử. */
export function shownValue(el: HTMLElement | null | undefined, path: string): string | undefined {
  const win = el?.ownerDocument.defaultView;
  if (!el || !win) return undefined;
  if (path === "width" || path === "minHeight") { const n = path === "width" ? el.offsetWidth : el.offsetHeight; return n ? `${tenth(n)}px` : undefined; }
  const text = PLAIN_TEXT[path], prop = text ?? BOX_VALUE[path];
  if (!prop) return undefined;
  const st = win.getComputedStyle(text ? textElement(el) : el), v = st.getPropertyValue(prop);
  if (v === "normal" || !v) return path === "letterSpacing" ? "0px" : undefined;
  const px = parseFloat(v);
  if (!Number.isFinite(px)) return undefined;
  if (path === "lineHeight") return String(Math.round((px / parseFloat(st.fontSize)) * 100) / 100);
  return `${tenth(px)}${v.endsWith("%") ? "%" : "px"}`;
}

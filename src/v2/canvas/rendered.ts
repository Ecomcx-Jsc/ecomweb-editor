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
/** Giá trị đang hiện của một ô chưa đặt, theo cách người dùng gõ ("24px", "1.5"). */
export function shownValue(el: HTMLElement | null | undefined, path: string): string | undefined {
  const prop = PLAIN_TEXT[path], win = el?.ownerDocument.defaultView;
  if (!el || !win || !prop) return undefined;
  const st = win.getComputedStyle(textElement(el)), v = st.getPropertyValue(prop);
  if (v === "normal" || !v) return path === "letterSpacing" ? "0px" : undefined;
  const px = parseFloat(v);
  if (path === "lineHeight") return String(Math.round((px / parseFloat(st.fontSize)) * 100) / 100);
  return `${Math.round(px * 10) / 10}px`;
}

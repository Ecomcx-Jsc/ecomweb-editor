/** Thuộc tính kiểu dáng theo khổ màn hình (fix20): đường dẫn trong `style` có giá trị `{ base, tablet, mobile }` (hoặc giá trị đơn = khổ gốc). Dùng chung Kiểu dáng của khối và bảng Phần. */
export const RESPONSIVE = new Set(["padding", "margin", "gap", "width", "maxWidth", "minHeight", "fontSize", "lineHeight", "letterSpacing", "textAlign", "order", "textShadow",
  // fix20: kiểu chữ, màu, nền, viền, bo góc, bóng, hover — mỗi khổ một giá trị (đường dẫn trong style)
  "fontFamily", "fontWeight", "fontStyle", "textDecoration", "textTransform", "color.text", "color.background", "link.color", "link.hover", "gradient", "textGradient",
  "border.width", "border.style", "border.color", "radius", "shadow", "hover.color.text", "hover.color.background", "hover.border.color", "hover.shadow", "hover.lift"]);
export const pathGet = (o: any, path: string): any => path.split(".").reduce((x, k) => (x == null ? undefined : x[k]), o);
/** Ghi giá trị tại đường dẫn (sao chép dọc đường, xoá nhánh rỗng). */
export function pathSet(o: any, path: string, v: unknown): any {
  const [h, ...rest] = path.split(".");
  const out = { ...(o ?? {}) };
  const nv = rest.length ? pathSet(o?.[h], rest.join("."), v) : v;
  if (nv === undefined || (nv && typeof nv === "object" && !Array.isArray(nv) && !Object.keys(nv).length)) delete out[h]; else out[h] = nv;
  return Object.keys(out).length ? out : undefined;
}
/** Các khoá theo khổ nằm dưới một đường dẫn (`color` → color.text, color.background…); khoá lẻ → chính nó. */
export const respUnder = (k: string) => [...RESPONSIVE].filter((x) => x === k || x.startsWith(`${k}.`));

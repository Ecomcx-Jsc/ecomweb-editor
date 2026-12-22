/**
 * Thứ tự ô trong bảng cài đặt, khai MỘT chỗ: thứ hay dùng đứng trên, thứ ít dùng nằm sau "Thêm tuỳ chọn" hoặc mục gập.
 * Chỉ đổi chỗ hiện — không đổi tên thuộc tính, dữ liệu hay CSS. Ô nằm sau "Thêm tuỳ chọn" tự mở khi đã có giá trị.
 */
export interface PanelOrder {
  /** Ô tự sinh của tab Cài đặt: khoá nêu ở đây đứng trước, theo đúng thứ tự. */
  attrs?: string[];
  /** Ô tự sinh nằm sau "Thêm tuỳ chọn". */
  moreAttrs?: string[];
  /** Ô trong moreAttrs có giá trị sẵn (vd cỡ gốc ảnh do thư viện điền) nên không tính để tự mở. */
  quietAttrs?: string[];
  /** Mục riêng của khối (mã `section` của core-controls) gập sẵn / mở sẵn. */
  folded?: string[];
  opened?: string[];
  /** Ô đứng đầu trong mục riêng của khối. */
  controls?: string[];
  /** Phần của khối (attrs.parts) đứng đầu. */
  parts?: string[];
  /** Thứ tự ô trong một phần (ghi đè PART_FIELDS). */
  partFields?: Record<string, readonly string[]>;
  /** Mục riêng của khối đứng trước các phần và mục Màu chung. */
  blockFirst?: boolean;
  /** Mục Màu mở sẵn (khối chứa: Nền là mục đầu nên Màu vốn gập). */
  openColor?: boolean;
}

/** Ô của một phần: Màu chữ, Nền, Cỡ chữ, Độ đậm, Căn → Bo góc, Viền → khoảng cách. */
export const PART_FIELDS: readonly string[] = ["color", "background", "iconSize", "fontSize", "fontWeight", "textAlign", "radius", "borderWidth", "borderColor", "width", "minHeight", "padding", "margin"];
/** Ô ít dùng của một phần: sau "Thêm tuỳ chọn". */
export const PART_MORE: readonly string[] = ["textDecoration", "textTransform", "fontFamily", "lineHeight", "letterSpacing", "textGradient", "gradient", "borderStyle", "shadow"];

const ICON = ["icon", "iconPosition", "iconTitle"];
const text: PanelOrder = { moreAttrs: ICON, folded: ["textLayout"] };
const list: PanelOrder = { opened: ["list"] };
const faq: PanelOrder = { parts: ["title", "content", "item", "icon"] };

export const PANEL_ORDER: Record<string, PanelOrder> = {
  paragraph: text,
  heading: text,
  image: { attrs: ["src", "size", "align", "caption", "href", "linkTarget", "lightbox", "alt", "ratio"], moreAttrs: ["title", "width", "height"], quietAttrs: ["width", "height"] },
  button: { partFields: { button: ["color", "background", "fontSize", "radius", "fontWeight", "textAlign", "borderWidth", "borderColor", "padding"] } },
  table: { attrs: ["caption", "striped", "lines", "density"], blockFirst: true, opened: ["table"], controls: ["tableHeaderBg", "tableHeaderColor", "tableCellColor", "tableStripe"] },
  bulletList: list,
  orderedList: list,
  group: { openColor: true },
  tabs: { parts: ["tab", "panel", "list"] },
  accordion: { ...faq, attrs: ["multiple", "startOpen", "icon"] },
  details: faq,
};

/** Xếp theo danh sách ưu tiên; khoá không nêu giữ thứ tự cũ, đứng sau. */
export function inOrder<T>(items: readonly T[], keyOf: (x: T) => string, first: readonly string[] = []): T[] {
  const rank = (x: T) => { const i = first.indexOf(keyOf(x)); return i < 0 ? first.length : i; };
  return [...items].sort((a, b) => rank(a) - rank(b));
}

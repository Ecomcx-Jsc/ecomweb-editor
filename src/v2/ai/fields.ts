import { DIVIDER_SHAPES, MOTION_EASE, MOTION_HOVER, MOTION_IN, MOTION_LOOP, MOTION_PARALLAX, OVERLAY_BLENDS, PLACE_TYPES, TRANSFORM_ORIGINS, type PartProp } from "@ecomcx/ecomweb-content";
import { RESPONSIVE } from "../ui/device-style";

/**
 * Bảng DUY NHẤT các ô Kiểu dáng AI dùng được: mọi lá của `BlockStyle` (test/ai-field-coverage duyệt kiểu thật của
 * @ecomcx/ecomweb-content, thiếu ô nào là đỏ). `group` = mục của Inspector, để AI chỉ thấy ô khối đó thật sự có.
 */
export type AiControlKind = "color" | "length" | "enum" | "number" | "boolean" | "text" | "url" | "devices" | "gradient" | "shadow" | "textShadow" | "icon";
export type FieldGroup = "typography" | "color" | "colorbg" | "background" | "spacing" | "structure" | "container" | "border" | "effects" | "hover" | "motion" | "visibility" | "layout" | "advanced" | "divider";
export interface FieldSpec {
  path: string;
  vi: string;
  en: string;
  kind: AiControlKind;
  group: FieldGroup;
  options?: readonly string[];
  /** Có bản "Rê chuột" (`hover.<path>`). */
  hover?: boolean;
}

const f = (path: string, vi: string, en: string, kind: AiControlKind, group: FieldGroup, options?: readonly string[], hover?: boolean): FieldSpec =>
  ({ path, vi, en, kind, group, ...(options ? { options } : {}), ...(hover ? { hover } : {}) });
const ALIGN = ["start", "center", "end", "stretch"];
const DIVIDERS = (side: "top" | "bottom", vi: string, en: string): FieldSpec[] => [
  f(`divider.${side}.shape`, `Đường chia ${vi}: hình`, `${en} divider shape`, "enum", "divider", DIVIDER_SHAPES),
  f(`divider.${side}.color`, `Đường chia ${vi}: màu`, `${en} divider colour`, "color", "divider"),
  f(`divider.${side}.height`, `Đường chia ${vi}: cao (px)`, `${en} divider height (px)`, "number", "divider"),
  f(`divider.${side}.flip`, `Đường chia ${vi}: lật ngang`, `${en} divider flip`, "boolean", "divider"),
];

export const STYLE_FIELDS: readonly FieldSpec[] = [
  f("color.text", "Màu chữ", "Text colour", "color", "color", undefined, true),
  f("color.background", "Màu nền", "Background colour", "color", "colorbg", undefined, true),
  f("textGradient", "Chữ chuyển màu", "Text gradient", "gradient", "color"),
  f("gradient", "Nền chuyển màu", "Background gradient", "gradient", "colorbg"),
  f("link.color", "Màu liên kết", "Link colour", "color", "color"),
  f("link.hover", "Màu liên kết khi rê chuột", "Link hover colour", "color", "color"),
  f("fontSize", "Cỡ chữ", "Font size", "length", "typography"),
  f("fontWeight", "Độ đậm chữ", "Font weight", "enum", "typography", ["300", "400", "500", "600", "700", "800", "900"]),
  f("fontFamily", "Phông chữ", "Font", "enum", "typography", ["body", "heading", "mono"]),
  f("fontStyle", "Chữ nghiêng", "Italic", "enum", "typography", ["normal", "italic"]),
  f("lineHeight", "Giãn dòng", "Line height", "number", "typography"),
  f("letterSpacing", "Giãn chữ", "Letter spacing", "length", "typography"),
  f("textAlign", "Căn chữ", "Text align", "enum", "typography", ["left", "center", "right", "justify"]),
  f("textTransform", "Chữ hoa / thường", "Letter case", "enum", "typography", ["none", "uppercase", "lowercase", "capitalize"]),
  f("textDecoration", "Gạch chữ", "Text decoration", "enum", "typography", ["none", "underline", "line-through"]),
  f("textShadow", "Bóng chữ", "Text shadow", "textShadow", "typography"),
  f("writingMode", "Chữ xếp dọc", "Vertical text", "enum", "typography", ["horizontal", "vertical"]),
  f("padding", "Khoảng đệm trong", "Padding", "length", "spacing"),
  f("margin", "Khoảng cách ngoài", "Margin", "length", "spacing"),
  f("width", "Chiều rộng", "Width", "length", "structure"),
  f("maxWidth", "Rộng tối đa", "Max width", "length", "structure"),
  f("minHeight", "Cao tối thiểu", "Min height", "length", "structure"),
  f("aspectRatio", "Tỉ lệ khung", "Aspect ratio", "enum", "structure", ["1/1", "4/3", "3/2", "16/9", "21/9", "3/4", "2/3", "9/16"]),
  f("gap", "Khoảng cách giữa các khối con", "Gap", "length", "container"),
  f("zIndex", "Lớp xếp chồng", "Layer (z-index)", "number", "container"),
  f("grow", "Hệ số giãn", "Grow", "number", "container"),
  f("order", "Thứ tự hiển thị", "Display order", "number", "container"),
  f("border.width", "Độ dày viền", "Border width", "length", "border"),
  f("border.style", "Kiểu viền", "Border style", "enum", "border", ["solid", "dashed", "dotted", "double"]),
  f("border.color", "Màu viền", "Border colour", "color", "border", undefined, true),
  f("radius", "Bo góc", "Corner radius", "length", "border"),
  f("shadow", "Đổ bóng", "Shadow", "shadow", "effects", ["none", "sm", "md", "lg", "xl"], true),
  f("hover.lift", "Nhấc lên khi rê chuột", "Lift on hover", "boolean", "hover"),
  f("background.color", "Màu nền theo khổ", "Background colour per device", "color", "background"),
  f("background.image", "Ảnh nền", "Background image", "url", "background"),
  f("background.size", "Cỡ ảnh nền", "Background size", "enum", "background", ["cover", "contain", "auto"]),
  f("background.position", "Điểm lấy nét ảnh nền", "Background position", "text", "background"),
  f("background.repeat", "Lặp ảnh nền", "Repeat background", "boolean", "background"),
  f("background.fixed", "Ảnh nền đứng yên khi cuộn", "Fixed background", "boolean", "background"),
  f("background.video", "Video nền", "Background video", "url", "background"),
  f("background.overlay", "Lớp phủ: màu", "Overlay colour", "color", "background"),
  f("background.overlayOpacity", "Lớp phủ: độ đậm (0-100)", "Overlay opacity (0-100)", "number", "background"),
  f("background.overlayGradient", "Lớp phủ: chuyển màu", "Overlay gradient", "gradient", "background"),
  f("background.overlayImage", "Lớp phủ: ảnh", "Overlay image", "url", "background"),
  f("background.overlayBlend", "Lớp phủ: hoà trộn", "Overlay blend", "enum", "background", OVERLAY_BLENDS),
  f("background.imageOpacity", "Ảnh nền: độ rõ (0-100)", "Background image opacity", "number", "background"),
  f("background.imageBlur", "Ảnh nền: làm mờ (px)", "Background image blur", "number", "background"),
  f("background.imageBlend", "Ảnh nền: hoà trộn", "Background image blend", "enum", "background", OVERLAY_BLENDS),
  f("layout.type", "Kiểu bố cục", "Layout type", "enum", "layout", ["flex", "grid"]),
  f("layout.direction", "Hướng xếp khối con", "Direction", "enum", "layout", ["row", "column", "row-reverse", "column-reverse"]),
  f("layout.justify", "Căn ngang khối con", "Justify", "enum", "layout", ["start", "center", "end", "between", "around", "evenly"]),
  f("layout.align", "Căn dọc khối con", "Align items", "enum", "layout", ALIGN),
  f("layout.wrap", "Cho xuống dòng", "Wrap", "boolean", "layout"),
  f("layout.columns", "Số cột lưới", "Grid columns", "number", "layout"),
  f("layout.minColumnWidth", "Bề rộng cột tối thiểu", "Min column width", "length", "layout"),
  f("motion.in", "Hiệu ứng khi cuộn tới", "Entrance animation", "enum", "motion", ["none", ...MOTION_IN]),
  f("motion.duration", "Tốc độ hiệu ứng", "Animation speed", "enum", "motion", ["fast", "normal", "slow"]),
  f("motion.durationMs", "Thời gian hiệu ứng (ms)", "Animation duration (ms)", "number", "motion"),
  f("motion.delay", "Độ trễ hiệu ứng (ms)", "Animation delay (ms)", "number", "motion"),
  f("motion.repeat", "Chạy lại mỗi lần cuộn tới", "Repeat on scroll", "boolean", "motion"),
  f("motion.stagger", "Khối con hiện lần lượt", "Stagger children", "boolean", "motion"),
  f("motion.staggerStep", "Khoảng giữa hai khối con (ms)", "Stagger step (ms)", "number", "motion"),
  f("motion.hover", "Hiệu ứng khi rê chuột", "Hover animation", "enum", "motion", ["none", ...MOTION_HOVER]),
  f("motion.ease", "Nhịp chạy hiệu ứng", "Easing", "enum", "motion", MOTION_EASE),
  f("motion.loop", "Hiệu ứng lặp liên tục", "Looping animation", "enum", "motion", ["none", ...MOTION_LOOP]),
  f("motion.parallax", "Trôi chậm khi cuộn", "Parallax", "enum", "motion", ["none", ...MOTION_PARALLAX]),
  f("position.type", "Ghim khi cuộn", "Sticky", "enum", "effects", ["sticky"]),
  f("position.top", "Ghim: cách mép trên", "Sticky top offset", "length", "effects"),
  f("place.type", "Định vị tuỳ ý", "Placement", "enum", "advanced", PLACE_TYPES),
  f("place.top", "Định vị: cách trên", "Offset top", "length", "advanced"),
  f("place.right", "Định vị: cách phải", "Offset right", "length", "advanced"),
  f("place.bottom", "Định vị: cách dưới", "Offset bottom", "length", "advanced"),
  f("place.left", "Định vị: cách trái", "Offset left", "length", "advanced"),
  f("transform.rotate", "Xoay (độ)", "Rotate (deg)", "number", "advanced"),
  f("transform.scale", "Phóng to / thu nhỏ", "Scale", "number", "advanced"),
  f("transform.skewX", "Nghiêng ngang (độ)", "Skew X", "number", "advanced"),
  f("transform.skewY", "Nghiêng dọc (độ)", "Skew Y", "number", "advanced"),
  f("transform.x", "Dịch ngang", "Move X", "length", "advanced"),
  f("transform.y", "Dịch dọc", "Move Y", "length", "advanced"),
  f("transform.origin", "Điểm xoay", "Transform origin", "enum", "advanced", TRANSFORM_ORIGINS),
  f("backdropBlur", "Làm mờ phía sau (px)", "Backdrop blur", "length", "advanced"),
  f("audience", "Ai thấy khối", "Audience", "enum", "advanced", ["guest", "user"]),
  f("schedule.from", "Hiện từ lúc", "Show from", "text", "advanced"),
  f("schedule.until", "Hiện tới lúc", "Show until", "text", "advanced"),
  f("hide", "Ẩn trên khổ", "Hide on", "devices", "visibility"),
  f("customCss", "CSS riêng", "Custom CSS", "text", "advanced"),
  ...DIVIDERS("top", "trên", "Top"),
  ...DIVIDERS("bottom", "dưới", "Bottom"),
];

/** Lá của BlockStyle không cần ô riêng cho AI — mỗi mục phải nói lý do (test phủ đọc). */
export const STYLE_FIELD_EXCEPTIONS: Record<string, string> = {
  force: "trình soạn tự ghi khi theme đè kiểu của khối (forceOverTheme), không phải ô người dùng hay AI đặt",
  "background.imageSet": "trình soạn tự ghi các cỡ ảnh khi chọn ảnh từ thư viện, không phải ô người dùng gõ",
};

/** Lá có giá trị theo khổ nhưng nằm sâu trong nhóm (kiểu của content là Responsive<…>). */
const RESPONSIVE_LEAVES = /^(transform\.(?!origin)|place\.(?!type)|background\.(color|image|size|position)$|layout\.(direction|justify|align|columns)$)/;
export const isResponsivePath = (path: string) => RESPONSIVE.has(path) || RESPONSIVE_LEAVES.test(path);

/** Ô chỉ có nghĩa khi ô đi kèm đã đặt: đặt hộ giá trị mặc định (như Inspector làm khi bật mục đó). */
export const COMPANIONS: Array<[RegExp, string, unknown]> = [
  [/^layout\.(?!type)/, "layout.type", "flex"],
  [/^place\.(?!type)/, "place.type", "relative"],
  [/^position\.top$/, "position.type", "sticky"],
  [/^divider\.(top|bottom)\.shape$/, "divider.$1.color", "#e5e7eb"],
  [/^divider\.(top|bottom)\.(color|height|flip)$/, "divider.$1.shape", "wave"],
  [/^divider\.(top|bottom)\.(height|flip)$/, "divider.$1.color", "#e5e7eb"],
  [/^background\.(overlayOpacity|overlayBlend)$/, "background.overlay", "#000000"],
  [/^motion\.(duration|durationMs|delay|repeat|stagger|staggerStep|ease)$/, "motion.in", "fade"],
  [/^motion\.staggerStep$/, "motion.stagger", true],
];

/** Thuộc tính CSS mà một ô đặt (để biết CSS riêng có đang che ô đó không). */
export const CSS_PROPS: Record<string, string[]> = {
  "color.text": ["color"], "color.background": ["background", "background-color"], gradient: ["background", "background-image"], textGradient: ["background", "background-image"],
  fontSize: ["font-size"], fontWeight: ["font-weight"], fontFamily: ["font-family"], fontStyle: ["font-style"], lineHeight: ["line-height"], letterSpacing: ["letter-spacing"],
  textAlign: ["text-align"], textTransform: ["text-transform"], textDecoration: ["text-decoration"], textShadow: ["text-shadow"],
  padding: ["padding"], margin: ["margin"], width: ["width"], maxWidth: ["max-width"], minHeight: ["min-height"], gap: ["gap"],
  "border.width": ["border-width", "border"], "border.style": ["border-style", "border"], "border.color": ["border-color", "border"], radius: ["border-radius"], shadow: ["box-shadow"],
};

// ---------------------------------------------------------------- phần (parts)
/** Nhóm thuộc tính của phần (content PartSpec.props) → đường dẫn trong kiểu của phần (như bảng Phần của Inspector). */
export const PART_PATHS: Record<PartProp, string[]> = {
  typography: ["fontFamily", "fontSize", "fontWeight", "fontStyle", "lineHeight", "letterSpacing", "textTransform", "textDecoration", "textAlign", "textShadow"],
  color: ["color.text", "textGradient"],
  background: ["color.background", "gradient"],
  border: ["border.width", "border.style", "border.color"],
  radius: ["radius"],
  shadow: ["shadow"],
  padding: ["padding"],
  margin: ["margin"],
  size: ["width"],
  iconSize: ["fontSize"],
};
/** Ô "Rê chuột" của phần. */
export const PART_HOVER = new Set(["color.text", "color.background", "border.color", "shadow"]);

// ---------------------------------------------------------------- một thuộc tính nhìn thấy, nhiều chỗ lưu
/**
 * Với vài loại khối, cùng một thứ người dùng nhìn thấy có thể lưu ở nhiều chỗ (ô riêng, phần, Kiểu dáng của khung bọc).
 * Mỗi nhóm: chỗ ĐẦU là chỗ đúng (ô chung của AI ghi vào đó); ghi chỗ nào thì xoá các chỗ còn lại để không che nhau.
 * "part:<tên>:<đường dẫn>" | "attr:<khoá>" | "style:<đường dẫn>"
 */
const mainPart = (part: string, paths: string[]) => paths.map((p) => [`part:${part}:${p}`, `style:${p}`]);
const join = (groups: string[][], extra: Record<string, string>) => groups.map((g) => {
  const path = g[1].slice("style:".length);
  return extra[path] ? [...g, `attr:${extra[path]}`] : g;
});
export const HOMES: Record<string, string[][]> = {
  button: [
    ...join(mainPart("button", ["color.text", "color.background", "textGradient", "gradient", "fontFamily", "fontSize", "fontWeight", "fontStyle", "lineHeight", "letterSpacing", "textTransform", "textDecoration", "textAlign", "textShadow", "border.width", "border.style", "border.color", "radius", "shadow", "padding"]),
      { "color.text": "buttonColor", "color.background": "buttonBg", fontWeight: "buttonWeight", radius: "buttonRadius", shadow: "buttonShadow", textDecoration: "buttonUnderline" }),
    ["part:button:hover.color.text", "style:hover.color.text", "attr:buttonHoverColor"],
    ["part:button:hover.color.background", "style:hover.color.background", "attr:buttonHoverBg"],
    ["part:button:hover.border.color", "style:hover.border.color"],
    ["part:button:hover.shadow", "style:hover.shadow"],
  ],
  image: join(mainPart("image", ["border.width", "border.style", "border.color", "radius", "shadow", "padding", "color.background"]),
    { "border.width": "imageBorderWidth", "border.color": "imageBorderColor", radius: "imageRadius", shadow: "imageShadow" }),
  table: [
    ["attr:tableBorderWidth", "style:border.width"], ["attr:tableBorderStyle", "style:border.style"], ["attr:tableBorderColor", "style:border.color"],
    ["attr:tableRadius", "style:radius"],
  ],
  blockquote: [["style:color.text", "attr:quoteColor"]],
};
/** Ô riêng phủ lên Màu chữ / Màu nền chung (bộ chọn mạnh hơn): đặt ô chung thì gỡ các ô này. */
export const COVERED_BY: Record<string, Record<string, string[]>> = {
  table: { "color.text": ["tableCellColor", "tableHeaderColor"] },
  iconList: { "color.text": ["iconListTextColor"], fontSize: ["iconListTextSize"] },
};

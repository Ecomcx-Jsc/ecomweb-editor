import type { BlockType } from "../core/registry";

/** Nhóm của tab Kiểu dáng. Khối chỉ hiện nhóm nó hỗ trợ (như `supports` trong block.json của WordPress). */
export type StyleGroup = "typography" | "color" | "background" | "spacing" | "border" | "effects" | "hover" | "motion" | "visibility";

export const STYLE_GROUPS: readonly StyleGroup[] = ["typography", "color", "background", "spacing", "border", "effects", "hover", "motion", "visibility"];
const NO_BACKGROUND = STYLE_GROUPS.filter((g) => g !== "background");
const MEDIA: StyleGroup[] = ["spacing", "border", "effects", "hover", "motion", "visibility"];
const MINIMAL: StyleGroup[] = ["spacing", "visibility"];

/** Khối lõi có bộ nhóm riêng; khối khác: khối chứa có đủ (kể cả ảnh nền), khối còn lại có mọi nhóm trừ ảnh nền. */
const CORE: Record<string, StyleGroup[]> = {
  spacer: MINIMAL, customHtml: MINIMAL, shortcode: MINIMAL, audio: MINIMAL,
  image: MEDIA, gallery: MEDIA, video: MEDIA, embed: MEDIA, featuredImage: MEDIA, siteLogo: MEDIA, avatar: MEDIA,
  icon: ["color", "spacing", "hover", "motion", "visibility"],
  socialLinks: ["color", "spacing", "motion", "visibility"],
  // Màu nút (Thường / Rê chuột) ở mục Nút riêng (core-controls) — không lặp nhóm Màu chung (dữ liệu cũ có màu vẫn hiện để sửa)
  button: NO_BACKGROUND.filter((g) => g !== "color"),
};

/**
 * Nhóm kiểu dáng của một loại khối. Khối plugin khai `supports.style` là mảng nhóm để chọn; `true` / không khai = mặc định như trên.
 * Nhóm khối đã có giá trị vẫn hiện (để sửa / xoá) dù không nằm trong danh sách — xem StyleTab.
 */
export function styleGroups(name: string, type?: BlockType): Set<StyleGroup> {
  const s = type?.supports?.style;
  if (Array.isArray(s)) return new Set(s.filter((g): g is StyleGroup => STYLE_GROUPS.includes(g as StyleGroup)));
  if (CORE[name]) return new Set(CORE[name]);
  return new Set(type?.kind === "container" ? STYLE_GROUPS : NO_BACKGROUND);
}

/**
 * Mã ổn định (không theo ngôn ngữ) của mục / ô trong tab Kiểu dáng, Nâng cao và ô Nền — nơi dùng editor ẩn bớt qua
 * `host.controls.hide` (cả trình soạn) hoặc `supports.hideControls` (một loại khối). Ẩn mã mục → ẩn cả mục.
 */
export const STYLE_SECTION_IDS = ["typography", "color", "background", "overlay", "spacing", "structure", "border", "place", "transform",
  "backdrop", "sticky", "audience", "schedule", "customCss", "motion", "visibility", "advanced"] as const;
export const STYLE_FIELD_IDS = ["fontFamily", "fontSize", "appearance", "lineHeight", "textAlign", "letterSpacing", "textDecoration", "textTransform",
  "writingMode", "textShadow", "textGradient", "gradient", "link", "linkHover", "padding", "margin", "width", "maxWidth", "minHeight", "gap",
  "zIndex", "grow", "order", "aspectRatio", "borderWidth", "borderStyle", "borderColor", "radius", "shadow", "anchor", "className"] as const;
export const STYLE_CONTROL_IDS: readonly string[] = [...STYLE_SECTION_IDS, ...STYLE_FIELD_IDS];

/** Ô thuộc mục nào (ẩn mục → ẩn ô). Ô không có ở đây chỉ ẩn theo mã của chính nó. */
const FIELD_SECTION: Record<string, string> = {
  fontFamily: "typography", fontSize: "typography", appearance: "typography", lineHeight: "typography", textAlign: "typography",
  letterSpacing: "typography", textDecoration: "typography", textTransform: "typography", writingMode: "typography", textShadow: "typography",
  textGradient: "color", link: "color", linkHover: "color", padding: "spacing", margin: "spacing",
  width: "structure", maxWidth: "structure", minHeight: "structure", gap: "structure", zIndex: "structure", grow: "structure", order: "structure", aspectRatio: "structure",
  borderWidth: "border", borderStyle: "border", borderColor: "border", radius: "border", shadow: "border", anchor: "advanced", className: "advanced",
};

/** Hàm cho biết mã mục / ô có được hiện không: gộp danh sách ẩn của trình soạn và của loại khối. */
export function controlFilter(hostHide?: readonly string[], type?: BlockType): (id: string) => boolean {
  const hidden = new Set([...(hostHide ?? []), ...(type?.supports?.hideControls ?? [])]);
  if (!hidden.size) return () => true;
  return (id) => !hidden.has(id) && !(FIELD_SECTION[id] && hidden.has(FIELD_SECTION[id]));
}

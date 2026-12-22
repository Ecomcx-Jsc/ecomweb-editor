import { CORE_CONTROLS, partsFor, type PartProp } from "@ecomcx/ecomweb-content";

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

// ---------------------------------------------------------------- mỗi thứ một ô
/**
 * Cùng một thứ người dùng nhìn thấy có thể lưu ở nhiều chỗ (ô riêng của khối, phần có tên, Kiểu dáng của khung bọc).
 * Mỗi nhóm chỉ có MỘT ô trên bảng và trong aiControls: `at` = ô chính (ghi vào đây), `also` = nơi lưu còn lại — vẫn đọc
 * được (bài cũ), bị gỡ khi sửa ô chính; khoá cũ vẫn gọi được. Nơi lưu: "part:<tên>:[hover.|active.]<đường dẫn>" |
 * "attr:<khoá>" | "style:[hover.]<đường dẫn>". Đo bằng e2e/one-home.spec.ts.
 */
export interface OneHome { at: string; also: string[] }
const one = (at: string, ...also: string[]): OneHome => ({ at, also });
const attr = (key: string) => `attr:${key}`;
const style = (path: string) => `style:${path}`;
const part = (name: string, path: string) => `part:${name}:${path}`;
/** Phần thắng ô riêng cũ (content: "ô màu rời giữ cho nội dung cũ"). */
const legacy = (name: string, pairs: Record<string, string>) => Object.entries(pairs).map(([path, key]) => one(part(name, path), attr(key)));
/** Chữ của cả khối chỉ nhìn thấy ở đúng một phần: giữ ô của phần. */
const inherited = (name: string, ...paths: string[]) => paths.map((p) => one(part(name, p), style(p)));

/** Phần trùng với chính khung khối (bộ chọn là cả khối): viền / nền / đệm… của Kiểu dáng chung nhập vào phần. */
const FRAME_PART: Record<string, string> = { tableOfContents: "box", iconBox: "box", imageBox: "box", imageOverlay: "box", counter: "box", testimonial: "box", details: "item", button: "button", image: "image" };
function frameGroups(type: string): OneHome[] {
  const name = FRAME_PART[type];
  const spec = name ? partsFor(CORE_CONTROLS, type).find(([n]) => n === name)?.[1] : undefined;
  if (!spec) return [];
  const paths = spec.props.flatMap((p) => PART_PATHS[p] ?? []);
  return [
    ...paths.map((p) => one(part(name, p), style(p))),
    ...(spec.hover ? paths.filter((p) => PART_HOVER.has(p)).map((p) => one(part(name, `hover.${p}`), style(`hover.${p}`))) : []),
  ];
}

/** Khối căn chữ bằng cả thuộc tính riêng lẫn Kiểu dáng: giữ Kiểu dáng (đặt được theo khổ). */
const ALIGNED = ["paragraph", "heading", "copyright", "iconBox", "imageBox", "loginout", "postDate", "postTitle", "queryTitle", "readMore", "siteTagline", "siteTitle", "testimonial", "commentsCount", "queryTotal", "termDescription"];
const ALIGN_ATTR: Record<string, string> = { ...Object.fromEntries(ALIGNED.map((t) => [t, "textAlign"])), bulletList: "listAlign", orderedList: "listAlign", blockquote: "quoteAlign", popup: "triggerAlign" };

const ACCORDION = [
  ...legacy("item", { "border.color": "accBorderColor", padding: "accPadding" }),
  ...legacy("title", { "color.background": "accTitleBg", "color.text": "accTitleColor", "active.color.text": "accActiveColor" }),
  ...inherited("content", "fontWeight"),
];

const OWN: Record<string, OneHome[]> = {
  accordion: ACCORDION,
  details: [...ACCORDION, one(part("item", "color.background"), style("color.background"), style("background.color"))],
  blockquote: [one(style("color.text"), attr("quoteColor"))],
  button: [
    ...Object.entries({ "color.text": "buttonColor", "color.background": "buttonBg", fontWeight: "buttonWeight", radius: "buttonRadius", shadow: "buttonShadow", textDecoration: "buttonUnderline" })
      .map(([p, key]) => one(part("button", p), attr(key))),
    one(part("button", "hover.color.text"), attr("buttonHoverColor")),
    one(part("button", "hover.color.background"), attr("buttonHoverBg")),
    ...["textGradient", "gradient", "fontFamily", "fontSize", "fontStyle", "lineHeight", "letterSpacing", "textTransform", "textAlign", "textShadow"].map((p) => one(part("button", p), style(p))),
    one(attr("buttonWidth"), style("width")),
  ],
  codeBlock: [one(style("color.text"), attr("codeColor"))],
  counter: [
    ...legacy("number", { "color.text": "counterNumberColor", fontSize: "counterNumberSize" }),
    ...legacy("title", { "color.text": "counterTitleColor" }),
    ...inherited("title", "fontWeight"),
  ],
  form: [...inherited("input", "fontWeight"), ...inherited("label", "textAlign")],
  heading: [one(attr("textMaxWidth"), style("maxWidth"))],
  icon: [one(attr("iconColor"), style("color.text")), one(style("padding"), attr("iconPad"))],
  iconBox: [
    ...legacy("icon", { "color.background": "iconBoxIconBg", "border.width": "iconBoxIconBorderWidth", "border.color": "iconBoxIconBorderColor", "color.text": "iconBoxIconColor",
      padding: "iconBoxIconPad", fontSize: "iconBoxIconSize", radius: "iconBoxIconRadius", "hover.color.text": "iconBoxIconHoverColor", "hover.color.background": "iconBoxIconHoverBg" }),
    ...legacy("text", { "color.text": "iconBoxTextColor" }),
    ...legacy("title", { "hover.color.text": "iconBoxTitleHoverColor" }),
    one(part("title", "color.text"), attr("iconBoxTitleColor"), style("color.text")),
  ],
  iconList: [
    ...legacy("icon", { "color.text": "iconListIconColor", fontSize: "iconListIconSize" }),
    one(part("item", "color.text"), attr("iconListTextColor"), style("color.text")),
    ...legacy("item", { fontSize: "iconListTextSize" }),
    ...inherited("item", "fontFamily", "fontStyle", "fontWeight", "letterSpacing", "textTransform", "textAlign"),
  ],
  image: [
    ...Object.entries({ "border.width": "imageBorderWidth", "border.color": "imageBorderColor", radius: "imageRadius", shadow: "imageShadow" }).map(([p, key]) => one(part("image", p), attr(key))),
  ],
  imageBox: [
    ...legacy("text", { "color.text": "imageBoxTextColor" }),
    ...legacy("media", { radius: "imageBoxRadius" }),
    one(part("title", "color.text"), attr("imageBoxTitleColor"), style("color.text")),
    ...inherited("text", "fontWeight"),
  ],
  map: [...legacy("frame", { radius: "mapRadius" })],
  paragraph: [one(attr("textMaxWidth"), style("maxWidth"))],
  progressBar: [
    ...legacy("bar", { "color.background": "progressBarColor" }),
    ...legacy("track", { "color.background": "progressTrackColor" }),
    ...legacy("label", { "color.text": "progressTitleColor" }),
    ...inherited("label", "fontFamily", "fontStyle", "letterSpacing", "textTransform", "textAlign"),
  ],
  search: [one(part("input", "color.text"), style("color.text")), ...inherited("input", "fontFamily", "fontStyle", "fontWeight")],
  table: [
    // Ô riêng của bảng là ô chính; "style:_…" = không có ô Kiểu dáng chung tương ứng (lệnh AI cũ cần một mục style trong nhóm)
    ...Object.entries({ tableCellColor: ["cell", "color.text"], tableHeadAlign: ["head", "textAlign"], tableHeaderBg: ["head", "color.background"], tableHeaderColor: ["head", "color.text"] })
      .map(([key, [name, p]]) => one(attr(key), part(name, p), style(`_.${key}`))),
    one(style("fontWeight"), part("cell", "fontWeight")),
  ],
  tableOfContents: [...inherited("title", "fontFamily", "fontStyle")],
  tabs: [
    ...legacy("panel", { padding: "tabsContentPadding" }),
    ...legacy("tab", { "color.background": "tabsTitleBg", "color.text": "tabsTitleColor", "active.color.text": "tabsActiveColor", "active.color.background": "tabsActiveBg" }),
    ...inherited("panel", "fontWeight", "textAlign"),
  ],
  testimonial: [
    ...legacy("box", { "color.background": "testimonialBg" }),
    ...legacy("name", { "color.text": "testimonialNameColor" }),
    ...legacy("quote", { "color.text": "testimonialQuoteColor" }),
    ...legacy("role", { "color.text": "testimonialRoleColor" }),
    ...inherited("role", "fontStyle"),
  ],
};

/** Gộp các nhóm cùng ô chính. */
function merged(list: OneHome[]): OneHome[] {
  const by = new Map<string, Set<string>>();
  for (const g of list) by.set(g.at, new Set([...(by.get(g.at) ?? []), ...g.also]));
  return [...by].map(([at, also]) => ({ at, also: [...also] }));
}
const extra: Record<string, OneHome[]> = { testimonial: [one(part("box", "border.color"), attr("testimonialBorderColor"))] };
export const ONE_HOME: Record<string, OneHome[]> = Object.fromEntries(
  [...new Set([...Object.keys(FRAME_PART), ...Object.keys(OWN), ...Object.keys(ALIGN_ATTR)])].map((type) => [type, merged([
    ...frameGroups(type), ...(OWN[type] ?? []), ...(extra[type] ?? []),
    ...(ALIGN_ATTR[type] ? [one(style("textAlign"), attr(ALIGN_ATTR[type]))] : []),
  ])]),
);

/** Nơi lưu của một ô AI, cùng dạng với ONE_HOME. */
export function locOfControl(c: { target: "attr" | "style" | "part"; key: string; path?: string; part?: string; state?: string }): string {
  if (c.target === "attr") return `attr:${c.key}`;
  if (c.target === "style") return `style:${c.path}`;
  return `part:${c.part}:${c.state === "hover" || c.state === "active" ? `${c.state}.` : ""}${c.path}`;
}

/** Đường đi trong attrs của một nơi lưu. */
export function pathOfLoc(loc: string): string[] {
  const [kind, ...rest] = loc.split(":");
  if (kind === "attr") return [rest[0]];
  if (kind === "style") return ["style", ...rest[0].split(".")];
  const state = /^(hover|active)\./.exec(rest[1])?.[1];
  return ["parts", rest[0], state ?? "style", ...(state ? rest[1].slice(state.length + 1) : rest[1]).split(".")];
}

export const readLoc = (attrs: Record<string, unknown>, loc: string): unknown =>
  pathOfLoc(loc).reduce<unknown>((o, k) => (o && typeof o === "object" ? (o as Record<string, unknown>)[k] : undefined), attrs);

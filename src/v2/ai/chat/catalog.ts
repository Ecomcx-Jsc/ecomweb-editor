import { CORE_BLOCK_STYLES, CORE_NODES, DYNAMIC_NODES, coreControlsFor } from "@ecomcx/ecomweb-content";
import { registeredBlocks } from "../../../shared/block-defs";
import { patternNodes, registeredPatterns } from "../../../shared/patterns";
import { coreBlockTypes } from "../../blocks";
import { BlockTypeRegistry, styleLayouts, type BlockType } from "../../core/registry";
import { canContain } from "../../core/structure";
import type { DynamicData } from "../../core/host";
import { labelsV2 } from "../../labels";
import { bindingSources, CORE_BINDABLE } from "../../ui/bindings";
import { controlFilter } from "../../ui/style-supports";

interface CatalogAttr {
  type?: unknown; enum?: unknown; min?: unknown; max?: unknown; pattern?: unknown; default?: unknown;
  /** Ô Kiểu dáng của khối (core-controls): loại ô, theo khổ màn hình, trạng thái, mục trong Inspector. */
  ctl?: string; resp?: boolean; state?: string; section?: string; tab?: string;
}
export interface CatalogBlock {
  name: string; title: string; description?: string; kind: string; attrs: Record<string, CatalogAttr>;
  children?: readonly string[]; parents?: readonly string[]; dynamic: boolean; source: string; noInsert: boolean;
  supports: { style: false | { groups: string[]; fields: string[]; responsive: string[]; devices: string[]; states: string[] }; align?: unknown; anchor: boolean; className: boolean };
  hiddenAttrs: string[]; variations: { name: string; title: string; attrs?: Record<string, unknown> }[];
  transforms: string[]; layouts: { name: string; title: string; attrs: Record<string, unknown> }[];
  /** Mẫu dựng sẵn khi chèn: block.insert "preset". */
  presets?: { name: string; title: string }[];
  blockStyle: string[]; bindable: readonly string[];
}
export interface CatalogPattern { name: string; title: string; category: string; description?: string; content: unknown[] }

const Fields = {
  typography: ["fontFamily", "fontSize", "lineHeight", "letterSpacing", "fontWeight", "fontStyle", "textDecoration", "textTransform", "textAlign", "textShadow", "writingMode"],
  color: ["color", "gradient", "textGradient", "link"],
  background: ["background"],
  spacing: ["padding", "margin"],
  border: ["border", "radius", "shadow"],
  effects: ["position", "place", "transform", "backdropBlur"],
  hover: ["hover"],
  motion: ["motion"],
  visibility: ["hide", "audience", "schedule"],
};
const MediaGroups = ["spacing", "border", "effects", "hover", "motion", "visibility"];
const MinimalGroups = ["spacing", "visibility"];
const StyleControl: Record<string, string> = {
  fontWeight: "appearance", fontStyle: "appearance", writingMode: "writingMode", zIndex: "zIndex",
  position: "sticky", backdropBlur: "backdrop", layout: "{type:flex|grid, direction:row|column|row-reverse|column-reverse, justify:start|center|end|between|around|evenly, align:start|center|end|stretch, wrap:bool, columns:1-12, minColumnWidth:length}; direction/justify/align/columns per device", border: "border",
  link: "link", hide: "visibility",
};
const StructureFields = ["gap", "width", "maxWidth", "minHeight", "zIndex", "grow", "order", "aspectRatio"];
const Responsive = new Set([
  "fontFamily", "fontSize", "lineHeight", "letterSpacing", "fontWeight", "fontStyle", "textDecoration", "textTransform",
  "textAlign", "textShadow", "color", "gradient", "textGradient", "link", "padding", "margin", "gap", "width", "maxWidth",
  "minHeight", "order", "border", "radius", "shadow", "hover",
]);

/**
 * Dạng giá trị của từng ô Kiểu dáng (`parts` của op style), đúng với cách Inspector lưu. Gửi một lần cho cả danh mục.
 * Phủ mọi ô trong `Fields`/`StructureFields` — bộ test aiCatalog kiểm không sót ô nào.
 */
export const STYLE_FORMS: Record<string, string> = {
  fontFamily: "preset name: body|heading|mono", fontSize: "length (16px, 1.25rem) or preset sm..2xl; per device",
  lineHeight: "number 0.5-4 (1.5); per device", letterSpacing: "length (0.05em, 2px); per device",
  fontWeight: "300|400|500|600|700|800|900", fontStyle: "normal|italic", textDecoration: "none|underline|line-through",
  textTransform: "none|uppercase|lowercase|capitalize", textAlign: "left|center|right|justify; per device",
  textShadow: "{x,y,blur (integers px),color}; per device", writingMode: "\"vertical\"",
  color: "{text:colour, background:colour}; per device (set text and background as color.text / color.background)",
  gradient: "linear-gradient(135deg, #a 0%, #b 100%) text; per device", textGradient: "same as gradient, fills the text; per device",
  link: "{color:colour, hover:colour}; per device", background: "{color:colour, image:url, size:cover|contain|auto, position:\"50% 50%\", repeat:bool, fixed:bool, video:url, overlay:colour, overlayOpacity:0-100}; per device for color/image/size/position",
  padding: "length or {top,right,bottom,left}; per device", margin: "length or {top,right,bottom,left}; per device",
  border: "{width:length or {top,right,bottom,left}, style:solid|dashed|dotted, color:colour}; per device",
  radius: "length or {topLeft,topRight,bottomRight,bottomLeft}; per device", shadow: "none|sm|md|lg|xl or theme preset; per device",
  position: "{type:\"sticky\", top:length}", place: "{type:relative|absolute|fixed, top,right,bottom,left: length}",
  transform: "{rotate:-360..360, scale:0.1..3, skewX, skewY, x:length, y:length, origin}", backdropBlur: "0-40px (8px)",
  hover: "use state \"hover\" with plain parts color, border, shadow, lift instead of this field",
  motion: "{in:preset name, duration:fast|normal|slow, delay:ms, ease:smooth|snappy|bounce|linear, repeat:bool, stagger:bool, hover:lift|grow|brighten|glow|rotate|tilt|gray|shrink, loop:float|pulse|spin|swing, parallax:slow|fast|reverse}", hide: "array of desktop|tablet|mobile",
  audience: "guest|user", schedule: "{from, until} ISO date-times",
  gap: "length; per device", width: "length or % ; per device", maxWidth: "length; per device", minHeight: "length; per device",
  zIndex: "integer -1..9999", grow: "integer 0..10", order: "integer -10..10; per device", aspectRatio: "1/1|4/3|3/2|16/9|21/9|3/4|2/3|9/16",
  layout: "{direction:row|column..., justify:start|center|end|between|around|evenly, align:start|center|end|stretch, columns, wrap}",
  divider: "{top?:{shape:wave|curve|tilt|triangle|zigzag|arrow|stairs|ripple|mountains, color:colour, height:10-300, flip:bool}, bottom?:{...}}",
  customCss: "CSS text using selector; last resort, base device only",
};

function groups(type: BlockType): string[] {
  if (Array.isArray(type.supports?.style)) return type.supports.style;
  if (["spacer", "customHtml", "shortcode", "audio"].includes(type.name)) return MinimalGroups;
  if (["image", "gallery", "video", "embed", "featuredImage", "siteLogo", "avatar"].includes(type.name)) return MediaGroups;
  if (type.name === "icon") return ["color", "spacing", "hover", "motion", "visibility"];
  if (type.name === "socialLinks") return ["color", "spacing", "motion", "visibility"];
  // Nút: màu nền/chữ/hover nằm trong ô "color" (mục Nút của Inspector) nên phải có nhóm color, chỉ không có ảnh nền.
  return Object.keys(Fields).filter((name) => type.kind === "container" || name !== "background");
}

function specs(attrs: Record<string, unknown> | undefined): Record<string, CatalogAttr> {
  const out: Record<string, CatalogAttr> = {};
  for (const [key, value] of Object.entries(attrs ?? {})) {
    if (!value || typeof value !== "object") continue;
    const { type, enum: en, min, max, pattern, default: def } = value as Record<string, unknown>;
    out[key] = { type, enum: en, min, max, pattern, default: def };
  }
  return out;
}

export function catalogBlock(type: BlockType, source: string, options: CatalogOptions = {}): CatalogBlock {
  const sourceAttrs = { ...(type.attributes ?? CORE_NODES[type.name]?.attrs), ...type.inspectorAttributes };
  const allow = controlFilter(options.hideControls, type);
  const supportedGroups = groups(type);
  const fields = supportedGroups.flatMap((group) =>
    allow(group) ? (Fields[group as keyof typeof Fields] ?? []).filter((field) => allow(StyleControl[field] ?? field)) : []);
  if (allow("structure")) {
    fields.push(...StructureFields.filter(allow));
    if (type.kind === "container") fields.push("layout");
  }
  if (["group", "columns"].includes(type.name) && allow("advanced")) fields.push("divider");
  if (allow("advanced") && allow("customCss")) fields.push("customCss");
  const anchor = type.supports?.anchor !== false && allow("advanced") && allow("anchor");
  const className = type.supports?.className !== false && allow("advanced") && allow("className");
  const attrs = specs(sourceAttrs);
  // Ô riêng của khối (Kiểu dáng / Cài đặt theo khối): ẩn khỏi form thuộc tính nhưng người dùng sửa được → AI dùng được, kèm loại ô.
  const controls = coreControlsFor(type.name);
  for (const [key, c] of Object.entries(controls)) {
    const options = c.type === "enum" ? c.options?.map((o) => (typeof o === "string" ? o : o.value)) : undefined;
    attrs[key] = {
      ...attrs[key],
      type: c.type === "number" ? "number" : c.type === "boolean" ? "boolean" : "string",
      ...(options ? { enum: options } : {}),
      ...(c.type === "number" ? { min: c.min, max: c.max } : {}),
      ctl: c.type, ...(c.responsive ? { resp: true } : {}), ...(c.state ? { state: c.state } : {}),
      ...(c.section ? { section: c.section } : {}), ...(c.tab ? { tab: c.tab } : {}),
    };
  }
  return {
    name: type.name, title: type.title, description: type.description, kind: type.kind, attrs,
    children: type.structure?.allowedChildren, parents: type.structure?.parents,
    dynamic: !!type.serverRender || (DYNAMIC_NODES as readonly string[]).includes(type.name), source,
    noInsert: (!!type.templateOnly && options.scope !== "template") || (!!type.hidden && !type.structure?.parents?.length),
    hiddenAttrs: [
      ...Object.entries(type.attributes ?? {}).filter(([key, spec]) =>
        (spec.control === "hidden" && !controls[key]) || !allow(key) || type.layoutOwns?.includes(key)).map(([key]) => key),
      ...(!allow("link") ? ["link"] : []), ...(!anchor ? ["anchor"] : []), ...(!className ? ["className"] : []),
      ...(!allow("overlay") ? ["overlay", "overlayGradient", "overlayImage", "overlayOpacity", "overlayBlend"] : []),
      ...(!allow("linkHover") ? ["linkHover"] : []),
      ...(["borderWidth", "borderStyle", "borderColor"].filter((key) => !allow(key))),
    ],
    supports: {
      style: type.supports?.style === false ? false : {
        groups: supportedGroups, fields, responsive: fields.filter((field) => Responsive.has(field)),
        devices: ["base", "tablet", "mobile"], states: ["normal", ...(supportedGroups.includes("hover") ? ["hover"] : [])],
      },
      align: type.supports?.align === false ? undefined : attrs.align?.enum, anchor, className,
    },
    variations: (type.variations ?? []).filter((item) => !item.legacy)
      .map(({ name, title, attrs }) => ({ name, title, attrs })),
    transforms: (type.transforms ?? []).map(({ to }) => to),
    layouts: styleLayouts(type).map(({ id, label, attrs }) => ({ name: id, title: label, attrs })),
    ...(type.layouts?.some((l) => l.create) ? { presets: type.layouts.filter((l) => l.create).map(({ id, label }) => ({ name: id, title: label })) } : {}),
    blockStyle: type.supports?.style === false || type.supports?.blockStyle === false ? [] :
      [...new Set([...(CORE_BLOCK_STYLES[type.name] ?? []), ...(options.blockStyles?.[type.name] ?? []).map(({ name }) => name)])],
    bindable: type.bindable ?? CORE_BINDABLE[type.name] ?? [],
  };
}

interface CatalogOptions {
  types?: BlockType[];
  hideControls?: readonly string[];
  scope?: "content" | "template";
  blockStyles?: Record<string, Array<{ name: string }>>;
}

export function designCatalog(lang: string, options: CatalogOptions = {}) {
  const pluginDefs = registeredBlocks();
  const core = coreBlockTypes(labelsV2(lang));
  const coreNames = new Set(core.map(({ name }) => name));
  const plugins = new BlockTypeRegistry();
  if (!options.types) for (const def of pluginDefs) plugins.registerDefinition(def);
  const types = options.types ?? [...core, ...plugins.all().filter((type) => !coreNames.has(type.name))];
  // Khối ẩn chỉ sống trong một khối cha (Nút trong Nhóm nút, mục trong accordion…): người dùng thêm được bên trong cha đó → AI cũng vậy
  const blocks = types.map((type) => {
    const block = catalogBlock(type, coreNames.has(type.name) && type.source !== "plugin" ? "core" : "plugin", options);
    const inside = block.noInsert && type.hidden && !canContain(null, type.name)
      ? types.filter((host) => host.name !== type.name && !host.hidden && canContain(host.name, type.name)).map((host) => host.name) : undefined;
    return block.noInsert && type.hidden && !type.templateOnly && inside?.length ? { ...block, noInsert: false, parents: block.parents ?? inside } : block;
  });
  const patterns: CatalogPattern[] = [];
  for (const p of registeredPatterns()) {
    if (p.synced || patterns.length >= 120) continue;
    try {
      const content = patternNodes(p);
      if (content.length && JSON.stringify(content).length <= 30_000)
        patterns.push({ name: p.name, title: p.title, category: p.category, description: p.description, content });
    } catch { /* Ignore patterns that cannot be decoded. */ }
  }
  return { blocks, patterns, styleForms: STYLE_FORMS };
}

type Args = Record<string, string | number | boolean>;
export interface BindingValues { dynamic: DynamicData; post: Record<string, unknown>; meta: Record<string, unknown>; siteUrl?: string }

export function bindingCatalog(values: BindingValues) {
  const sources = bindingSources();
  async function resolve(name: string, args: Args): Promise<string | undefined> {
    const src = sources.find((source) => source.name === name);
    if (!src) return;
    const direct = name === "core/post" ? values.post[String(args.field)] :
      name === "core/post-meta" ? (!String(args.key).startsWith("_") ? values.meta[String(args.key)] : undefined) :
      name === "core/site" && args.field === "url" ? values.siteUrl : undefined;
    if (typeof direct === "string" || typeof direct === "number" || typeof direct === "boolean") return String(direct).slice(0, 240);
    if (name === "core/post" || name === "core/post-meta") return;
    try {
      const preview = await src.preview?.(args, { dynamic: values.dynamic });
      return typeof preview === "string" ? preview.slice(0, 240) : undefined;
    } catch { return undefined; }
  }

  async function catalog() {
    return Promise.all(sources.map(async ({ name, label, fields, attributes, argKey }) => ({
      name, label, attributes, argKey,
      fields: await Promise.all((fields ?? (name === "core/post-meta" ? Object.keys(values.meta)
        .filter((key) => !key.startsWith("_") && ["string", "number", "boolean"].includes(typeof values.meta[key]))
        .map((key) => ({ value: key, label: key, kind: "text" as const })) : [])).map(async (field) => ({
        ...field, sample: await resolve(name, { [argKey ?? "field"]: field.value }),
      }))).then((fields) => fields.length || name === "core/post-meta" ? fields : undefined),
    })));
  }
  return { catalog, resolve };
}

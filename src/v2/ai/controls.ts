import { coreControlsFor, partsFor, type BlockAttrSpec, type ControlSpec, type PartSpec } from "@ecomcx/ecomweb-content";
import { messages } from "../../i18n";
import { blockControls, blockPanels } from "../../shared/panel-store";
import type { BlockTypeRegistry } from "../core/registry";
import { hintOf, hintText, optionLabel } from "../ui/attr-hints";
import { CONTAINERS } from "../ui/layout-panel";
import { controlFilter, styleGroups } from "../ui/style-supports";
import { locOfControl } from "../core/one-home";
import { pluginAnimations } from "../../shared/animation-store";
import { HOMES, ONE_HOME, PART_HOVER, PART_PATHS, STYLE_FIELDS, isResponsivePath, type AiControlKind, type FieldGroup, type FieldSpec } from "./fields";
import { fold, str } from "./values";

export type { AiControlKind } from "./fields";
export interface AiControl {
  key: string; label: string; kind: AiControlKind; options?: string[]; optionLabels?: Record<string, string | undefined>; perDevice?: boolean; state?: string;
  tab: "settings" | "style" | "advanced"; target: "attr" | "style" | "part";
  /** Đường dẫn trong kiểu (style / part). */
  path?: string; part?: string;
  /** Mục của bảng thiết lập chứa ô (tên ô không được trùng trong một mục). */
  section?: string;
  /** Ô cũ cùng việc với ô này (ONE_HOME): khoá / nhãn vẫn gọi được. */
  aliases?: AiControl[];
}

/** Controls whose target appears only after an icon is chosen. */
export function needsOptionalIcon(type: string, control: AiControl, attrs: Record<string, unknown>): boolean {
  if (control.target !== "attr" || control.key === "icon") return false;
  if ((type === "heading" || type === "paragraph") && coreControlsFor(type)[control.key]?.section === "icon") return true;
  if (!control.key.startsWith("icon")) return false;
  const when = hintOf(type, control.key).when;
  return !!when && !when({ ...attrs, icon: undefined }) && when({ ...attrs, icon: "heart" });
}

const NOT_AT_ONCE = /^(motion\.|background\.(size|position|repeat)$|transform\.origin|position\.|place\.)|hover|active/i;
/** Ô mà đặt xong là mắt phải thấy ngay trên trang (màu, cỡ, viền, chuyển màu, bóng) — không tính trạng thái rê chuột, khổ khác, chuyển động. */
export function showsAtOnce(c: AiControl, state?: string): boolean {
  return !c.state && !state && !NOT_AT_ONCE.test(c.path ?? c.key) && ["color", "length", "gradient", "shadow", "textShadow"].includes(c.kind);
}

const STYLE_TAB = new Set<FieldGroup>(["typography", "color", "colorbg", "border"]);
/** Thuộc tính sửa ở chỗ khác / dữ liệu kỹ thuật (như attr-form). */
const SKIP_ATTRS = new Set(["style", "blockStyle", "bindings", "lock", "templateLock", "metadata", "mediaId", "srcset", "webpSrcset", "images", "links", "colwidth", "colspan", "rowspan", "_v", "id", "items", "parts"]);
/** Khoá lưu cũ của Kiểu dáng ↔ mã ẩn của Inspector (controlFilter). */
const HIDE_ID: Record<string, string> = {
  fontWeight: "appearance", fontStyle: "appearance", "link.color": "link", "link.hover": "linkHover", "border.width": "borderWidth", "border.style": "borderStyle",
  "border.color": "borderColor", hide: "visibility",
};
const HIDE_PREFIX: Array<[string, string]> = [["motion.", "motion"], ["position.", "sticky"], ["place.", "place"], ["transform.", "transform"], ["background.", "background"], ["schedule.", "schedule"], ["layout.", "structure"]];

const partLabel = (label: string, lang: string) => {
  const m = /^%part\.(\w+)%$/.exec(label);
  return m ? String((messages("parts", lang) as Record<string, unknown>)[m[1]] ?? m[1]) : label;
};

function attrKind(spec: Partial<BlockAttrSpec> | undefined, c: ControlSpec | undefined, key: string): AiControlKind {
  if (c) return c.type === "color" ? "color" : c.type === "length" ? "length" : c.type === "enum" ? "enum" : c.type === "number" ? "number" : c.type === "boolean" ? "boolean" : c.type === "url" ? "url" : "text";
  if (spec?.enum) return "enum";
  if (key === "icon") return "icon";
  return spec?.type === "boolean" ? "boolean" : spec?.type === "number" || spec?.type === "integer" ? "number" : spec?.type === "url" ? "url" : /Color$|Bg$/.test(key) ? "color" : "text";
}

/** Mục Kiểu dáng này khối có không (cùng luật với tab Kiểu dáng / Nâng cao của Inspector). */
function groupOk(group: FieldGroup, type: string, groups: Set<string>, kind: string | undefined): boolean {
  switch (group) {
    case "colorbg": return groups.has("color") || groups.has("background");
    case "structure": return groups.has("spacing");
    case "container": return kind === "container";
    case "border": return groups.has("border") || groups.has("effects");
    case "layout": return CONTAINERS.has(type);
    case "divider": return type === "group" || type === "columns";
    case "advanced": return true;
    default: return groups.has(group);
  }
}

const SECRET_WORDS = /^(?:pass|passwd|password|passphrase|pwd|secret|secrets|token|tokens|credential|credentials|otp|cvv|cvc)$/;
const SECRET_KEYS = /(?:api|private|access|secret|license|licence|signing|encryption|service|account|checksum|merchant|hash|webhook|partner|master|consumer|activation|purchase|bot|server)(?:key|keys)$/;
/** Tên gọi cho biết giá trị là bí mật (apiKey, access_token, clientSecret…), kể cả khi plugin quên khai. */
export function secretName(key: string): boolean {
  const words = key.replace(/([a-z\d])([A-Z])/g, "$1 $2").toLowerCase().split(/[^a-z\d]+/).filter(Boolean);
  return words.some((word) => SECRET_WORDS.test(word)) || SECRET_KEYS.test(words.join(""));
}
type Spec = { role?: string; [key: string]: unknown };
/** Thuộc tính không bao giờ gửi cho AI: plugin khai role "secret", hoặc tên là bí mật mà không khai rõ đó là chữ hiện trên trang. */
const secretAttr = (key: string, spec?: Spec) => spec?.role === "secret" || spec?.role !== "text" && spec?.role !== "label" && secretName(key);

/** Bật / tắt và con số ("showToken", "maxTokens") không phải bí mật, trừ khi plugin khai rõ. */
const hiddenValue = (key: string, value: unknown, spec?: Spec) => secretAttr(key, spec) && (spec?.role === "secret" || typeof value === "string" || typeof value === "object");

/** Giá trị bất kỳ của plugin, đã bỏ phần bí mật nằm trong mảng / object lồng nhau. */
export function aiSafeValue(value: unknown, spec?: Spec): unknown {
  if (spec?.itemRole === "secret") return undefined;
  if (Array.isArray(value)) return value.map((x) => aiSafeValue(x, spec));
  if (!value || typeof value !== "object") return value;
  const inner = spec?.fields as Record<string, Spec> | undefined;
  return Object.fromEntries(Object.entries(value).filter(([key, x]) => !hiddenValue(key, x, inner?.[key])).map(([key, x]) => [key, aiSafeValue(x, inner?.[key])]));
}

/** Thuộc tính của khối, đã bỏ mọi giá trị bí mật. Mọi chỗ gửi khối cho AI đi qua đây. */
export function aiSafeAttrs(registry: BlockTypeRegistry, type: string, attrs: Record<string, unknown>): Record<string, unknown> {
  const specs: Record<string, unknown> = { ...panelAttrs(type, registry), ...registry.get(type)?.attributes };
  return Object.fromEntries(Object.entries(attrs).filter(([key, value]) => key === "style" || !hiddenValue(key, value, specs[key] as Spec | undefined))
    .map(([key, value]) => [key, key === "style" ? value : aiSafeValue(value, specs[key] as Spec | undefined)]));
}

/**
 * Ô plugin thêm vào khối có sẵn (registerBlockPanel), dạng lược đồ thuộc tính. Panel tự vẽ giao diện có thể chỉ khai giá trị mặc định:
 * đoán kiểu từ đó — người chỉnh được trong bảng bên phải thì AI cũng chỉnh được.
 */
export function panelAttrs(type: string, registry?: BlockTypeRegistry): Record<string, Partial<BlockAttrSpec> & { responsive?: boolean }> {
  const out: Record<string, Partial<BlockAttrSpec> & { responsive?: boolean }> = { ...registry?.get(type)?.inspectorAttributes };
  for (const panel of blockPanels()) {
    if (panel.blocks !== undefined && panel.blocks !== "*" && !panel.blocks.includes(type)) continue;
    for (const [key, spec] of Object.entries(panel.attributes ?? {})) {
      const c = "type" in spec && spec.type ? spec as ControlSpec : undefined;
      const kind = c ? (c.type === "number" || c.type === "boolean" ? c.type : "string") : spec.default == null ? "string" : typeof spec.default;
      out[key] = { type: (["string", "number", "boolean"].includes(kind) ? kind : "json") as BlockAttrSpec["type"], ...(spec.label ? { label: spec.label } : {}), ...((spec as Spec).role ? { role: (spec as Spec).role as BlockAttrSpec["role"] } : {}),
        ...(c?.type === "enum" ? { enum: c.options?.map((o) => (typeof o === "string" ? o : o.value)) } : {}),
        ...(c?.type === "number" ? { min: c.min, max: c.max } : {}), ...(c?.responsive ? { responsive: true } : {}) };
    }
  }
  return out;
}

/**
 * Ô dùng được của một loại khối, từ đúng nguồn của Inspector: thuộc tính block.json + ô riêng (core + plugin),
 * mọi ô Kiểu dáng khối đó hỗ trợ (ai/fields.ts) và từng PHẦN có tên của khối.
 */
export function aiControls(registry: BlockTypeRegistry, type: string, lang = "vi"): AiControl[] {
  const t = registry.get(type);
  if (!t) return [];
  const en = !lang.startsWith("vi");
  const styleLabels = ((messages("blockStyle", lang) as Record<string, unknown>).attr ?? {}) as Record<string, string>;
  const attrLabels = messages("attrs", lang) as Record<string, unknown>;
  const registered = blockControls().filter((c) => c.blocks === "*" || c.blocks.includes(type));
  const core: Record<string, ControlSpec & { label?: string }> = Object.assign({}, coreControlsFor(type), ...registered.map((c) => c.attributes));
  const attributes: Record<string, Partial<BlockAttrSpec>> = { ...(t.attributes ?? {}) };
  for (const key of Object.keys(core)) attributes[key] ??= {};
  for (const [key, spec] of Object.entries(panelAttrs(type, registry))) attributes[key] ??= spec;
  const allow = controlFilter(registry.hideControls, t);
  if (t.supports?.anchor !== false && allow("anchor")) attributes.anchor ??= { type: "string", label: en ? "Anchor" : "Liên kết neo" };
  if (t.supports?.className !== false && allow("className")) attributes.className ??= { type: "string", label: en ? "Extra CSS class" : "Lớp CSS thêm" };
  const out: AiControl[] = [];
  for (const [key, spec] of Object.entries(attributes)) {
    const c = core[key];
    if (secretAttr(key, spec as Spec) && ((spec as Spec).role === "secret" || spec.type !== "number" && spec.type !== "boolean")) continue;
    if (SKIP_ATTRS.has(key) || (type !== "column" || key !== "width") && (!c && (spec.type === "json" || spec.control === "hidden"))) continue;
    const hint = hintOf(type, key);
    const label = hintText(hint, "label", lang) || (c && styleLabels[key]) || [spec.label, c?.label].find((x) => x && !x.startsWith("%")) || str(attrLabels[key]) || key;
    const kind = attrKind(spec, c, key);
    const options = c?.type === "enum" ? c.options?.map((o) => (typeof o === "string" ? o : o.value)) : spec.enum?.map(String);
    const optionLabels = c?.type === "enum"
      ? Object.fromEntries((c.options ?? []).filter((o) => typeof o !== "string").map((o) => [(o as { value: string }).value, (o as { label?: string }).label]))
      : Object.fromEntries((options ?? []).map((o, i) => [o, spec.enumLabels?.[i] ?? optionLabel(hint, o, lang)]));
    const intrinsic = type === "image" && (key === "width" || key === "height");
    const width = type === "column" && key === "width" ? (en ? "Column width (%)" : "Bề rộng cột (%)") : undefined;
    out.push({ key: intrinsic ? (key === "width" ? "intrinsicWidth" : "intrinsicHeight") : key,
      label: width ?? (intrinsic ? (en ? `Intrinsic image ${key} (px)` : `Kích thước ảnh gốc ${key} (px)`) : label), kind,
      ...(intrinsic ? { path: key } : {}), ...(options?.length ? { options, optionLabels } : {}), ...(c?.responsive ? { perDevice: true } : {}), ...(c?.state ? { state: c.state } : {}),
      tab: c ? (c.tab === "settings" ? "settings" : "style") : key === "anchor" || key === "className" ? "advanced" : "settings", target: "attr",
      section: c?.section ?? (key === "anchor" || key === "className" ? "advanced" : "settings") });
  }
  if (type === "columns") out.push({ key: "widths", kind: "text", label: en ? "Column ratios (array)" : "Tỉ lệ cột (mảng số)", tab: "settings", target: "attr", section: "columns" });
  // Hàng cột: hướng xếp theo khổ (Inspector › Bố cục) — "xếp dọc 1 cột trên điện thoại" = column + device mobile
  if (type === "columns" && !out.some((c) => c.key === "columnsDirection"))
    out.push({ key: "columnsDirection", label: en ? "Direction (stack columns)" : "Hướng xếp (xếp dọc các cột)", kind: "enum", options: ["row", "column", "column-reverse"],
      optionLabels: en ? { row: "Side by side", column: "Stacked", "column-reverse": "Stacked, reversed" } : { row: "Cạnh nhau", column: "Xếp dọc", "column-reverse": "Xếp dọc, đảo thứ tự" },
      perDevice: true, tab: "settings", target: "attr", section: "columns" });
  if (t.supports?.style !== false) {
    const groups = styleGroups(type, t) as Set<string>;
    const homed = new Set((HOMES[type] ?? []).flatMap((g) => g.filter((x) => x.startsWith("style:")).map((x) => x.slice(6).replace(/^hover\./, ""))));
    const hidden = (path: string) => !allow(HIDE_ID[path] ?? HIDE_PREFIX.find(([p]) => path.startsWith(p))?.[1] ?? path);
    const tabOf = (s: FieldSpec) => (STYLE_TAB.has(s.group) ? "style" : "advanced") as "style" | "advanced";
    for (const s of STYLE_FIELDS) {
      if (type === "column" && ["width", "grow"].includes(s.path)) continue;
      if (hidden(s.path) || !(homed.has(s.path) || groupOk(s.group, type, groups, t.kind))) continue;
      // Trùng khoá với ô riêng của khối (vd "width" của ảnh): ô Kiểu dáng gọi bằng "style.<khoá>"
      const key = (type === "image" && s.path === "width") || out.some((c) => c.target === "attr" && c.key === s.path) ? `style.${s.path}` : s.path;
      out.push({ key, path: s.path, label: en ? s.en : s.vi, kind: s.kind, ...(s.options ? { options: [...s.options, ...(s.path === "motion.in" ? pluginAnimations().map((x) => x.id) : [])] } : {}),
        ...(s.path === "motion.in" && pluginAnimations().length ? { optionLabels: Object.fromEntries(pluginAnimations().map((x) => [x.id, x.label])) } : {}), ...(isResponsivePath(s.path) ? { perDevice: true } : {}), tab: tabOf(s), target: "style", section: s.group });
    }
    for (const [name, spec] of partsFor(blockControls(), type)) out.push(...partControls(name, spec, lang));
  }
  const controls = oneHome(type, out);
  const imageWidth = type === "image" ? controls.find((c) => c.key === "imageWidth") : undefined;
  if (imageWidth) (imageWidth.aliases ??= []).push({ ...imageWidth, key: "width", aliases: undefined });
  return controls;
}

/** Mỗi nhóm ONE_HOME chỉ còn ô chính; ô cũ đi theo làm bí danh. */
function oneHome(type: string, list: AiControl[]): AiControl[] {
  const at = new Map(list.map((c) => [locOfControl(c), c]));
  const gone = new Set<AiControl>();
  for (const group of ONE_HOME[type] ?? []) {
    const main = at.get(group.at);
    if (!main) continue;
    for (const loc of group.also) {
      const old = at.get(loc);
      if (old && !gone.has(old)) { gone.add(old); (main.aliases ??= []).push(old); }
    }
    // Ô Kiểu dáng phải mang khoá "style.x" vì trùng ô riêng; ô riêng đã gộp thì lấy lại khoá gọn
    if (main.target === "style" && main.key !== main.path && main.aliases?.some((a) => a.key === main.path)) main.key = main.path!;
  }
  return list.filter((c) => !gone.has(c));
}

function partControls(name: string, spec: PartSpec, lang: string): AiControl[] {
  const en = !lang.startsWith("vi");
  const title = partLabel(spec.label, lang);
  const paths = [...new Set(spec.props.flatMap((p) => PART_PATHS[p] ?? []))];
  const make = (path: string, state?: "hover" | "active"): AiControl => {
    const s = STYLE_FIELDS.find((x) => x.path === path)!;
    const suffix = state === "hover" ? (en ? " (hover)" : " (rê chuột)") : state === "active" ? (en ? " (open)" : " (đang mở)") : "";
    return {
      key: `parts.${name}.${state ? `${state}.` : ""}${path}`, label: `${title}${suffix}: ${en ? s.en : s.vi}`, kind: s.kind, ...(s.options ? { options: [...s.options] } : {}),
      ...(isResponsivePath(path) ? { perDevice: true } : {}), ...(state ? { state } : {}), tab: "style", target: "part", path, part: name, section: `part:${name}`,
    };
  };
  const out = paths.map((p) => make(p));
  if (spec.hover) out.push(...paths.filter((p) => PART_HOVER.has(p)).map((p) => make(p, "hover")));
  if (spec.active) out.push(...paths.filter((p) => PART_HOVER.has(p)).map((p) => make(p, "active")));
  if (spec.toggle) out.push({ key: `parts.${name}.hidden`, label: en ? `${title}: hide` : `${title}: ẩn đi`, kind: "boolean", tab: "style", target: "part", part: name, path: "hidden", section: `part:${name}` });
  return out;
}

/** Trường Kiểu dáng chung (một lần trong dàn bài): nhãn=khoá. */
export function aiStyleFields(lang = "vi") {
  const en = !lang.startsWith("vi");
  return STYLE_FIELDS.map((s) => ({ key: s.path, label: en ? s.en : s.vi, kind: s.kind, perDevice: isResponsivePath(s.path), hover: !!s.hover }));
}

export function findControl(controls: AiControl[], name: string, state?: string): AiControl | { error: string } {
  // Tìm trên cả ô cũ (bí danh) rồi trả ô chính
  const main = new Map<AiControl, AiControl>();
  const list = controls.flatMap((c) => [c, ...(c.aliases ?? []).map((old) => { main.set(old, c); return old; })]);
  const found = findIn(list, name, state, main);
  if ("error" in found) return found;
  const owner = main.get(found);
  // Gọi đúng khoá ô thường của một phần mà nói "khi rê chuột": là ô rê chuột của phần đó, không phải đổi màu lúc bình thường
  if (state === "hover" && !owner && found.target === "part" && found.state !== "hover")
    return ONE_HOME_HOVER(controls, found) ?? { error: `“${found.label}” không có kiểu riêng khi rê chuột` };
  if (!owner) return found;
  if (state !== "hover" || owner.state === "hover") return owner;
  // Ô cũ + "khi rê chuột": sang ô rê chuột tương ứng nếu nó cũng được gộp
  if (found.target !== "attr") {
    const hover = ONE_HOME_HOVER(controls, found);
    return hover ?? found;
  }
  return found;
}

/** Ô chính đang giữ "khi rê chuột" của một ô Kiểu dáng / phần cũ. */
function ONE_HOME_HOVER(controls: AiControl[], old: AiControl): AiControl | undefined {
  return controls.find((c) => c.state === "hover" && c.aliases?.some((a) => a.target === old.target && a.path === old.path && a.part === old.part))
    ?? controls.find((c) => c.state === "hover" && c.target === "part" && c.path === old.path && c.part === (old.part ?? c.part));
}

function findIn(list: AiControl[], name: string, state: string | undefined, main: Map<AiControl, AiControl>): AiControl | { error: string } {
  const exact = list.filter((c) => c.key === name || c.key.toLowerCase() === name.toLowerCase());
  // Nhãn đủ trước (ô có ngoặc trong nhãn), rồi mới tới nhãn bỏ phần trong ngoặc
  const full = fold(name);
  const byFull = exact.length ? exact : list.filter((c) => fold(c.label) === full);
  const want = fold(name.replace(/\(.*?\)/g, ""));
  const byLabel = byFull.length ? byFull : list.filter((c) => c.target !== "part" && fold(c.label) === want);
  // Khớp gần đúng chỉ trên ô của cả khối; ô của một phần phải gọi đủ nhãn hoặc khoá
  const loose = byLabel.length ? byLabel : want.length > 2 ? list.filter((c) => c.target !== "part" && (fold(c.label).includes(want) || want.includes(fold(c.label)))) : [];
  if (!loose.length) {
    // "layout.justify" trên hàng nút: khối có ô căn riêng của nó
    const own = /^(layout\.)?(justify(content)?|align(items)?)$/i.test(name) ? list.find((c) => c.target === "attr" && !c.state && c.key === "align") : undefined;
    if (own) return own;
    // "maxWidth" trên khối có ô rộng tối đa của riêng nó (textMaxWidth, rowMaxWidth…): cùng một việc
    const kin = /^[a-z]+[A-Z]?[A-Za-z]*$/.test(name) ? list.filter((c) => c.target === "attr" && !c.state && c.key.toLowerCase().endsWith(name.toLowerCase())) : [];
    if (kin.length === 1 && name.length > 4) return kin[0];
    // Kể các ô khối thật sự có để AI chọn lại, khỏi kết luận nhầm là "không làm được"
    const keys = list.filter((c) => c.target !== "part" && !c.state).sort((a, b) => Number(b.target === "attr") - Number(a.target === "attr")).map((c) => c.key);
    return { error: `khối này không có ô “${name}”${keys.length ? `; các ô có: ${keys.slice(0, 40).join(", ")}` : ""}` };
  }
  const pick = loose.filter((c) => (state === "hover" ? c.state === "hover" : !c.state));
  const pool = pick.length ? pick : loose;
  // Cùng nhãn ở ô riêng của khối và ở Kiểu dáng chung: ô riêng thắng (như Inspector đặt ô riêng lên đầu)
  const own = pool.filter((c) => c.target === "attr");
  const final = own.length === 1 ? own : pool;
  if (new Set(final.map((c) => main.get(c) ?? c)).size > 1 && !exact.length) return { error: `“${name}” trùng nhiều ô: ${final.slice(0, 5).map((c) => `${c.label} (${c.key})`).join(", ")} — dùng khoá` };
  return final[0];
}

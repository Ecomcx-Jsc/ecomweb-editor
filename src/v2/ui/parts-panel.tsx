import { useSizeName } from "./size-names";
import { overridesOf } from "./device-logic";
import { deviceValue, effectiveValue, withDevice, normalizeParts, normalizeStyle, partsFor, type BlockStyle, type Device, type PartProp, type PartSpec, type PartValue } from "@ecomcx/ecomweb-content";
import { AlignCenter, AlignLeft, AlignRight } from "lucide-react";
import { Fragment, useState, type ReactNode } from "react";
import { blockControls } from "../../shared/panel-store";
import { labelsLegacy } from "../../shared/labels";
import { useEditor } from "../context";
import { useMsgs } from "../i18n";
import { ColorInput } from "./color-field";
import { GradientField } from "./layout-panel";
import { Row, Section, Seg, Tabs } from "./style-controls";
import { PANEL_ORDER, PART_FIELDS, PART_MORE, inOrder } from "./panel-order";
import { SIDE_PATHS, sidesNow, useNow } from "./now";
import { byStep } from "./style-tab";
import { FourInput, SpacingControl, UnitInput } from "./unit-controls";
import { Select, TextInput } from "../../kit";
import { useHidden } from "./one-home-context";

type Style = BlockStyle & Record<string, any>;
import { RESPONSIVE, pathGet, pathSet, respUnder } from "./device-style";
const WEIGHTS = ["400", "500", "600", "700", "800"];
const SHADOWS = ["sm", "md", "lg", "xl"];

/** Nhãn phần: "%part.box%" → chữ theo ngôn ngữ của trình soạn; nhãn của plugin dịch qua host.translate. */
function usePartLabel() {
  const { host } = useEditor();
  const t = useMsgs("parts") as Record<string, string>;
  return (label: string) => { const m = /^%part\.(\w+)%$/.exec(label); return m ? t[m[1]] ?? m[1] : host.translate ? host.translate(label) : label; };
}

/** Phần tử của phần trong khung soạn (đọc giá trị đang hiện, tô vùng đệm / lề). Bộ chọn có thể là danh sách: khối tự là phần (":is(a)") hoặc phần nằm bên trong. */
const partEl = (blockEl: HTMLElement | null, spec: PartSpec) => {
  if (!blockEl) return null;
  for (const one of spec.selector.split(/,\s*(?=\{\{WRAPPER\}\})/)) {
    const suffix = one.slice("{{WRAPPER}}".length).trim();
    try {
      if (!suffix || (suffix.startsWith(":") && blockEl.matches(suffix))) return blockEl;
      const found = suffix.startsWith(":") ? null : blockEl.querySelector<HTMLElement>(`:scope ${suffix}`);
      if (found) return found;
    } catch { /* bộ chọn giả (::after) không tìm được phần tử */ }
  }
  return null;
};

/**
 * Các mục của tab Kiểu dáng theo PHẦN của khối (content PartSpec): Khung, Icon, Tiêu đề… — mỗi phần một bộ kiểu dáng đầy đủ,
 * công tắc "Hiện", thẻ Thường / Rê chuột (rê lên cả khối). Lưu ở attrs.parts; CSS sinh bằng controlsCss (khung soạn = website).
 */
export function PartsSections({ blockId, type, attrs, setAttrs, device }: { blockId: string; type: string; attrs: Record<string, unknown>; setAttrs(a: Record<string, unknown>): void; device: Device }) {
  const parts = partsFor(blockControls(), type);
  const label = usePartLabel();
  if (!parts.length) return null;
  const values = normalizeParts(attrs.parts) ?? {};
  const write = (name: string, v: PartValue | undefined) => {
    const next = { ...values };
    if (v && Object.keys(v).length) next[name] = v; else delete next[name];
    setAttrs({ parts: Object.keys(next).length ? next : undefined });
  };
  const captioned = !!attrs.caption || !!(attrs.bindings as Record<string, unknown> | undefined)?.caption
    || (Array.isArray(attrs.images) && attrs.images.some((x) => !!(x as { caption?: string })?.caption));
  const shownParts = parts.filter(([name]) => name !== "caption" || (type !== "image" && type !== "gallery") || captioned || !!values[name]);
  return <>{inOrder(shownParts, ([name]) => name, PANEL_ORDER[type]?.parts).map(([name, spec]) => <PartSection key={name} fields={PANEL_ORDER[type]?.partFields?.[name]} blockId={blockId} name={name} spec={spec} title={label(spec.label)} value={values[name] ?? {}} onChange={(v) => write(name, v)} device={device} />)}</>;
}

function PartSection({ fields, blockId, name, spec, title, value, onChange, device }: { fields?: readonly string[]; blockId: string; name: string; spec: PartSpec; title: string; value: PartValue; onChange(v: PartValue | undefined): void; device: Device }) {
  const { ui } = useEditor();
  const t = useMsgs("parts") as Record<string, string>;
  const [state, setState] = useState<"normal" | "hover" | "active">("normal");
  const states = (["normal", ...(spec.hover ? ["hover"] : []), ...(spec.active ? ["active"] : [])] as Array<"normal" | "hover" | "active">);
  const shown = !value.hidden;
  const modified = !!(value.style || value.hover || value.active || value.hidden);
  const toggle = spec.toggle ? (
    <input type="checkbox" role="switch" className="ecx-switch" checked={shown} title={t.show} aria-label={`${t.show}: ${title}`}
      onChange={() => onChange({ ...value, hidden: shown ? true : undefined })} />
  ) : undefined;
  const key = state === "normal" ? "style" : state;
  const style = (value[key] ?? {}) as Style;
  const setStyle = (next: Style) => onChange({ ...value, [key]: normalizeStyle(next) });
  const rows = usePartRows({ fields, prefix: `part:${name}:${state === "normal" ? "" : `${state}.`}`, props: spec.props, style, onChange: setStyle, device, hover: state !== "normal", target: () => partEl(ui.blockEl(blockId), spec) });
  return (
    <Section title={title} head={toggle} modified={modified} onReset={() => onChange(value.hidden ? { hidden: true } : undefined)} defaultOpen={undefined} more={shown && rows.more.length ? <>{rows.more}</> : undefined} moreOpen={rows.moreOpen}>
      {!shown ? <p className="ecx-muted">{t.hiddenNote}</p> : <>
        <Tabs<typeof state> show={states.length > 1} className="ecx-seg is-text ecx-state-tabs" tabs={states.map((s) => [s, t[s]] as [typeof state, string])} value={state} onChange={setState}>
          {rows.main}
        </Tabs>
      </>}
    </Section>
  );
}

/** Ô của một phần theo nhóm thuộc tính khai (typography, color, background, border, radius, shadow, padding, margin, size, iconSize). */
function usePartRows({ fields = PART_FIELDS, prefix, props, style, onChange, device, hover, target }: { fields?: readonly string[]; prefix: string; props: readonly PartProp[]; style: Style; onChange(s: Style): void; device: Device; hover: boolean; target(): HTMLElement | null }) {
  const { host, labels: v2 } = useEditor();
  const hidden = useHidden();
  const sizeName = useSizeName();
  const vis = (path: string) => !hidden(prefix + path);
  const L = labelsLegacy(v2.lang);
  const fonts = host.presets?.fonts ? Object.keys(host.presets.fonts) : ["body", "heading", "mono"];
  const t = useMsgs("parts") as Record<string, string>;
  const ct = useMsgs("controls");
  const sizes = host.presets?.fontSizes ? byStep(Object.keys(host.presets.fontSizes)) : ["sm", "md", "lg", "xl", "2xl"];
  const spaces = host.presets?.spacing ? ["0", ...byStep(Object.keys(host.presets.spacing))] : ["0", "xs", "sm", "md", "lg", "xl", "2xl"];
  const rawOf = (k: string): any => pathGet(style, k);
  const get = (k: string): any => (RESPONSIVE.has(k) ? deviceValue(rawOf(k), device) : rawOf(k));
  const inh = (k: string): any => (!RESPONSIVE.has(k) || device === "base" || get(k) !== undefined ? undefined : effectiveValue(rawOf(k), device));
  const shown = (k: string): any => get(k) ?? inh(k);
  const dim = (k: string, node: ReactNode): ReactNode => (inh(k) !== undefined ? <div className="ecx-inherited-dim">{node}</div> : node);
  const setMany = (pairs: Array<[string, unknown]>) => {
    let next: Style = { ...style };
    for (const [k, v] of pairs) next = pathSet(next, k, RESPONSIVE.has(k) ? withDevice(pathGet(next, k), device, v as never) : v === "" ? undefined : v) ?? {};
    onChange(next);
  };
  const set = (k: string, v: unknown) => setMany([[k, v]]);
  // Ở khổ khác Máy tính chỉ bỏ giá trị của khổ đang chọn (khoá dùng chung không bị xoá)
  const reset = (k: string) => () => {
    if (device === "base") { set(k, undefined); return; }
    let next: Style = { ...style };
    for (const u of respUnder(k)) next = pathSet(next, u, withDevice(pathGet(next, u), device, undefined)) ?? {};
    onChange(next);
  };
  const has = (k: string) => (device === "base" ? rawOf(k) !== undefined : respUnder(k).some((u) => deviceValue(rawOf(u), device) !== undefined));
  const dev = (k: string) => (RESPONSIVE.has(k) ? device : undefined);
  const ov = (k: string) => (RESPONSIVE.has(k) ? overridesOf(rawOf(k), device) : undefined);
  // Rê chuột: chỉ nhóm đổi được khi rê (màu, nền, viền, bóng); gạch chân cũng đặt được khi rê (liên kết "không gạch, rê mới gạch")
  const p = hover ? props.filter((x) => ["color", "background", "border", "shadow"].includes(x)) : props;
  const labels = { vertical: ct.vertical, horizontal: ct.horizontal, top: ct.sideTop, right: ct.sideRight, bottom: ct.sideBottom, left: ct.sideLeft, link: ct.linkSides, unlink: ct.unlinkSides };
  // Ô trống ở trạng thái thường: gợi ý giá trị đang hiện trên trang (khi rê chuột thì trang đang hiện giá trị thường, không gợi ý)
  const now = useNow(() => (hover ? null : target()), ["fontSize", "lineHeight", "letterSpacing", "iconSize", "radius", "border.width", "width", "minHeight", ...SIDE_PATHS("padding"), ...SIDE_PATHS("margin")], [JSON.stringify(style), device, hover]);
  const rows: Record<string, ReactNode> = {};
  const add = (k: string, node: ReactNode) => { rows[k] = <Fragment key={k}>{node}</Fragment>; };
  if (p.includes("typography") || (hover && props.includes("typography"))) add("textDecoration", <Row k="textDecoration" label={L.style_decoration} device={dev("textDecoration")} overrides={ov("textDecoration")} onReset={has("textDecoration") ? reset("textDecoration") : undefined}>
    <Seg text label={L.style_decoration} value={shown("textDecoration")} onChange={(v) => set("textDecoration", v)} options={[["none", L.none, L.none], ["underline", "U̲", L.underlineText], ["line-through", "S̶", L.strikeText]]} />
  </Row>);
  if (p.includes("typography")) {
    add("fontSize", <Row k="fontSize" label={t.fontSize} device={dev("fontSize")} overrides={ov("fontSize")} onReset={has("fontSize") ? reset("fontSize") : undefined}>
      <Seg label={t.fontSize} value={get("fontSize")} onChange={(v) => set("fontSize", v)} options={sizes.map((v) => [v, sizeName(v), sizeName(v)] as [string, string, string])} />
      <UnitInput label={t.fontSize} value={sizes.includes(get("fontSize")) ? undefined : get("fontSize")} now={now.fontSize} units={["px", "rem", "em"]} max={96} onChange={(v) => set("fontSize", v)} />
    </Row>);
    if (vis("fontWeight")) add("fontWeight", <Row k="fontWeight" label={t.weight} device={dev("fontWeight")} overrides={ov("fontWeight")} onReset={has("fontWeight") ? reset("fontWeight") : undefined}>
      <Seg text label={t.weight} value={shown("fontWeight")} onChange={(v) => set("fontWeight", v)} options={WEIGHTS.map((w) => { const n = (L as unknown as Record<string, string>)[`weight_${w}`]; return [w, n, n] as [string, string, string]; })} />
    </Row>);
    if (vis("textAlign")) add("textAlign", <Row k="textAlign" label={t.align} device={dev("textAlign")} overrides={ov("textAlign")} onReset={has("textAlign") ? reset("textAlign") : undefined}>
      <Seg label={t.align} value={get("textAlign")} onChange={(v) => set("textAlign", v)} options={[["left", AlignLeft, t.left], ["center", AlignCenter, t.center], ["right", AlignRight, t.right]]} />
    </Row>);
    add("lineHeight", <Row k="lineHeight" label={L.style_lineHeight} device={dev("lineHeight")} overrides={ov("lineHeight")} onReset={has("lineHeight") ? reset("lineHeight") : undefined}>
          <TextInput type="number" min={0.8} max={3} step={0.05} placeholder={now.lineHeight ?? "1.5"} aria-label={L.style_lineHeight} value={get("lineHeight") ?? ""} onChange={(e) => set("lineHeight", e.target.value === "" ? undefined : Number(e.target.value))} />
        </Row>);
    add("textTransform", <Row k="textTransform" label={L.style_transform} device={dev("textTransform")} overrides={ov("textTransform")} onReset={has("textTransform") ? reset("textTransform") : undefined}>
          <Seg text label={L.style_transform} value={shown("textTransform")} onChange={(v) => set("textTransform", v)} options={[["none", L.none, L.none], ["uppercase", "AB", L.upper], ["lowercase", "ab", L.lower], ["capitalize", "Ab", L.capitalize]]} />
        </Row>);
    add("fontFamily", <Row k="fontFamily" label={L.style_fontFamily} device={dev("fontFamily")} overrides={ov("fontFamily")} onReset={has("fontFamily") ? reset("fontFamily") : undefined}>
          <Select value={shown("fontFamily") ?? ""} aria-label={L.style_fontFamily} onChange={(e) => set("fontFamily", e.target.value || undefined)}>
            <option value="">{L.default}</option>
            {fonts.map((f) => <option key={f} value={f}>{(L as unknown as Record<string, string>)[`font_${f}`] ?? f}</option>)}
          </Select>
        </Row>);
    add("letterSpacing", <Row k="letterSpacing" label={L.style_letterSpacing} device={dev("letterSpacing")} overrides={ov("letterSpacing")} onReset={has("letterSpacing") ? reset("letterSpacing") : undefined}>
          <UnitInput label={L.style_letterSpacing} value={get("letterSpacing")} now={now.letterSpacing} units={["px", "em"]} max={10} min={-10} onChange={(v) => set("letterSpacing", v)} />
        </Row>);
  }
  if (p.includes("iconSize")) add("iconSize", <Row k="fontSize" label={t.iconSize} device={dev("fontSize")} overrides={ov("fontSize")} onReset={has("fontSize") ? reset("fontSize") : undefined}>
    <UnitInput label={t.iconSize} value={get("fontSize")} now={now.iconSize} units={["px", "rem", "em"]} max={160} onChange={(v) => set("fontSize", v)} />
  </Row>);
  if (p.includes("color")) {
    if (vis("color.text")) add("color", <ColorInput label={props.includes("iconSize") ? t.iconColor : t.color} value={shown("color.text")} overrides={ov("color.text")} onChange={(v) => set("color.text", v)} />);
    if (!hover) add("textGradient", <Row k="textGradient" label={t.textGradient} onReset={has("textGradient") ? reset("textGradient") : undefined}><GradientField value={shown("textGradient")} onChange={(v) => set("textGradient", v)} /></Row>);
  }
  if (p.includes("background")) {
    if (vis("color.background")) add("background", <ColorInput label={t.background} value={shown("color.background")} overrides={ov("color.background")} onChange={(v) => set("color.background", v)} />);
    if (!hover) add("gradient", <Row k="gradient" label={t.gradient} onReset={has("gradient") ? reset("gradient") : undefined}><GradientField value={shown("gradient")} onChange={(v) => set("gradient", v)} /></Row>);
  }
  if (p.includes("border")) {
    add("borderWidth", <FourInput label={t.borderWidth} keys={["top", "right", "bottom", "left"]} keyLabels={{ top: ct.sideTop, right: ct.sideRight, bottom: ct.sideBottom, left: ct.sideLeft }} value={shown("border.width")} now={now["border.width"]} device={dev("border.width")} overrides={ov("border.width")} units={["px"]} max={20} onReset={has("border.width") ? reset("border.width") : undefined} onChange={(v) => setMany([["border.width", v], ...(v && !effectiveValue(rawOf("border.style"), device) ? [["border.style", "solid"] as [string, unknown]] : [])])} />);
    add("borderStyle", <Row k="border.style" label={L.style_borderStyle} device={dev("border.style")} overrides={ov("border.style")} onReset={has("border.style") ? reset("border.style") : undefined}>
      <Seg text label={L.style_borderStyle} value={shown("border.style")} onChange={(v) => set("border.style", v)} options={[["solid", L.border_solid, L.border_solid], ["dashed", L.border_dashed, L.border_dashed], ["dotted", L.border_dotted, L.border_dotted], ["double", L.border_double, L.border_double]]} />
    </Row>);
    add("borderColor", <ColorInput label={t.borderColor} value={shown("border.color")} overrides={ov("border.color")} onChange={(v) => set("border.color", v)} />);
  }
  if (p.includes("radius")) add("radius", <FourInput label={t.radius} corners keys={["topLeft", "topRight", "bottomRight", "bottomLeft"]} keyLabels={{ topLeft: ct.cornerTopLeft, topRight: ct.cornerTopRight, bottomRight: ct.cornerBottomRight, bottomLeft: ct.cornerBottomLeft }} value={shown("radius")} now={now.radius} device={dev("radius")} overrides={ov("radius")} units={["px", "%", "rem"]} max={80} onReset={has("radius") ? reset("radius") : undefined} onChange={(v) => set("radius", v)} />);
  if (p.includes("shadow")) add("shadow", <Row k="shadow" label={t.shadow} device={dev("shadow")} overrides={ov("shadow")} onReset={has("shadow") ? reset("shadow") : undefined}>
    <Seg label={t.shadow} value={shown("shadow")} onChange={(v) => set("shadow", v)} options={[["none", t.none, t.none], ...SHADOWS.map((s) => [s, sizeName(s), sizeName(s)] as [string, string, string])]} />
  </Row>);
  if (p.includes("size")) {
    add("width", <Row k="width" label={t.width} device={dev("width")} overrides={ov("width")} onReset={has("width") ? reset("width") : undefined}><UnitInput label={t.width} value={get("width")} now={now.width} units={["px", "%", "rem"]} max={600} onChange={(v) => set("width", v)} /></Row>);
    add("minHeight", <Row k="minHeight" label={t.height} device={dev("minHeight")} overrides={ov("minHeight")} onReset={has("minHeight") ? reset("minHeight") : undefined}><UnitInput label={t.height} value={get("minHeight")} now={now.minHeight} units={["px", "rem"]} max={600} onChange={(v) => set("minHeight", v)} /></Row>);
  }
  if (p.includes("padding")) add("padding", <SpacingControl kind="padding" device={device} overrides={overridesOf(rawOf("padding"), device)} label={t.padding} steps={spaces} value={get("padding")} now={sidesNow(now, "padding")} onChange={(v) => set("padding", v)} onReset={has("padding") ? reset("padding") : undefined} labels={labels} vizTarget={target} />);
  if (p.includes("margin")) add("margin", <SpacingControl kind="margin" device={device} overrides={overridesOf(rawOf("margin"), device)} label={t.margin} steps={spaces} value={get("margin")} now={sidesNow(now, "margin")} onChange={(v) => set("margin", v)} onReset={has("margin") ? reset("margin") : undefined} labels={labels} vizTarget={target} />);
  // Khi rê chuột chỉ có vài ô → hiện hết. Trạng thái thường: ô ít dùng xuống "Thêm tuỳ chọn", tự mở khi đã có giá trị
  const later = hover ? [] : PART_MORE.filter((k) => k in rows);
  const path: Record<string, string> = { borderStyle: "border.style" };
  return {
    main: inOrder(Object.keys(rows).filter((k) => !later.includes(k)), (k) => k, fields).map((k) => rows[k]),
    more: later.map((k) => rows[k]),
    moreOpen: later.some((k) => has(path[k] ?? k)),
  };
}

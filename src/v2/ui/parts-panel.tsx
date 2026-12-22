import { useSizeName } from "./size-names";
import { overridesOf } from "./device-logic";
import { deviceValue, effectiveValue, withDevice, normalizeParts, normalizeStyle, partsFor, type BlockStyle, type Device, type PartProp, type PartSpec, type PartValue } from "@ecomcx/ecomweb-content";
import { AlignCenter, AlignLeft, AlignRight } from "lucide-react";
import { useState, type ReactNode } from "react";
import { blockControls } from "../../shared/panel-store";
import { labelsLegacy } from "../../shared/labels";
import { useEditor } from "../context";
import { useMsgs } from "../i18n";
import { ColorInput } from "./color-field";
import { GradientField } from "./layout-panel";
import { Row, Section, Seg, Tabs, cx } from "./style-controls";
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

/** Phần tử của phần trong khung soạn (để tô vùng đệm / lề đúng phần đó). */
const partEl = (blockEl: HTMLElement | null, spec: PartSpec) => {
  if (!blockEl) return null;
  const suffix = spec.selector.slice(11).trim();
  if (!suffix) return blockEl;
  try { return blockEl.querySelector<HTMLElement>(suffix.startsWith(">") ? `:scope ${suffix}` : suffix); } catch { return null; }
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
  return <>{shownParts.map(([name, spec]) => <PartSection key={name} blockId={blockId} name={name} spec={spec} title={label(spec.label)} value={values[name] ?? {}} onChange={(v) => write(name, v)} device={device} />)}</>;
}

function PartSection({ blockId, name, spec, title, value, onChange, device }: { blockId: string; name: string; spec: PartSpec; title: string; value: PartValue; onChange(v: PartValue | undefined): void; device: Device }) {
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
  return (
    <Section title={title} head={toggle} modified={modified} onReset={() => onChange(value.hidden ? { hidden: true } : undefined)} defaultOpen={undefined}>
      {!shown ? <p className="ecx-muted">{t.hiddenNote}</p> : <>
        <Tabs<typeof state> show={states.length > 1} className="ecx-seg is-text ecx-state-tabs" tabs={states.map((s) => [s, t[s]] as [typeof state, string])} value={state} onChange={setState}>
          <PartControls prefix={`part:${name}:${state === "normal" ? "" : `${state}.`}`} props={spec.props} style={style} onChange={setStyle} device={device} hover={state !== "normal"} target={() => partEl(ui.blockEl(blockId), spec)} />
        </Tabs>
      </>}
    </Section>
  );
}

/** Ô của một phần theo nhóm thuộc tính khai (typography, color, background, border, radius, shadow, padding, margin, size, iconSize). */
function PartControls({ prefix, props, style, onChange, device, hover, target }: { prefix: string; props: readonly PartProp[]; style: Style; onChange(s: Style): void; device: Device; hover: boolean; target(): HTMLElement | null }) {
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
  // Rê chuột: chỉ nhóm đổi được khi rê (màu, nền, viền, bóng)
  const p = hover ? props.filter((x) => ["color", "background", "border", "shadow"].includes(x)) : props;
  const labels = { vertical: ct.vertical, horizontal: ct.horizontal, top: ct.sideTop, right: ct.sideRight, bottom: ct.sideBottom, left: ct.sideLeft, link: ct.linkSides, unlink: ct.unlinkSides };
  // Gạch chân: đặt được cả ở trạng thái rê chuột (liên kết "không gạch, rê mới gạch")
  const decoration = props.includes("typography") && (
    <Row k="textDecoration" label={L.style_decoration} device={dev("textDecoration")} overrides={ov("textDecoration")} onReset={has("textDecoration") ? reset("textDecoration") : undefined}>
      <Seg label={L.style_decoration} value={shown("textDecoration")} onChange={(v) => set("textDecoration", v)} options={[["none", "—", L.none], ["underline", "U̲", L.underlineText], ["line-through", "S̶", L.strikeText]]} />
    </Row>
  );
  return (
    <>
      {hover && decoration}
      {p.includes("typography") && <>
        {decoration}
        <Row k="fontSize" label={t.fontSize} device={dev("fontSize")} overrides={ov("fontSize")} onReset={has("fontSize") ? reset("fontSize") : undefined}>
          <Seg label={t.fontSize} value={get("fontSize")} onChange={(v) => set("fontSize", v)} options={sizes.map((v) => [v, sizeName(v), sizeName(v)] as [string, string, string])} />
          <UnitInput label={t.fontSize} value={sizes.includes(get("fontSize")) ? undefined : get("fontSize")} units={["px", "rem", "em"]} max={96} onChange={(v) => set("fontSize", v)} />
        </Row>
        {vis("fontWeight") && <Row k="fontWeight" label={t.weight} device={dev("fontWeight")} overrides={ov("fontWeight")} onReset={has("fontWeight") ? reset("fontWeight") : undefined}>
          <Seg label={t.weight} value={shown("fontWeight")} onChange={(v) => set("fontWeight", v)} options={WEIGHTS.map((w) => [w, w, w] as [string, string, string])} />
        </Row>}
        {vis("textAlign") && <Row k="textAlign" label={t.align} device={dev("textAlign")} overrides={ov("textAlign")} onReset={has("textAlign") ? reset("textAlign") : undefined}>
          <Seg label={t.align} value={get("textAlign")} onChange={(v) => set("textAlign", v)} options={[["left", AlignLeft, t.left], ["center", AlignCenter, t.center], ["right", AlignRight, t.right]]} />
        </Row>}
        <Row k="lineHeight" label={L.style_lineHeight} device={dev("lineHeight")} overrides={ov("lineHeight")} onReset={has("lineHeight") ? reset("lineHeight") : undefined}>
          <TextInput type="number" min={0.8} max={3} step={0.05} placeholder="1.5" aria-label={L.style_lineHeight} value={get("lineHeight") ?? ""} onChange={(e) => set("lineHeight", e.target.value === "" ? undefined : Number(e.target.value))} />
        </Row>
        <Row k="textTransform" label={L.style_transform} device={dev("textTransform")} overrides={ov("textTransform")} onReset={has("textTransform") ? reset("textTransform") : undefined}>
          <Seg label={L.style_transform} value={shown("textTransform")} onChange={(v) => set("textTransform", v)} options={[["none", "—", L.none], ["uppercase", "AB", L.upper], ["lowercase", "ab", L.lower], ["capitalize", "Ab", L.capitalize]]} />
        </Row>
        <Row k="fontFamily" label={L.style_fontFamily} device={dev("fontFamily")} overrides={ov("fontFamily")} onReset={has("fontFamily") ? reset("fontFamily") : undefined}>
          <Select value={shown("fontFamily") ?? ""} aria-label={L.style_fontFamily} onChange={(e) => set("fontFamily", e.target.value || undefined)}>
            <option value="">{L.default}</option>
            {fonts.map((f) => <option key={f} value={f}>{(L as unknown as Record<string, string>)[`font_${f}`] ?? f}</option>)}
          </Select>
        </Row>
        <Row k="letterSpacing" label={L.style_letterSpacing} device={dev("letterSpacing")} overrides={ov("letterSpacing")} onReset={has("letterSpacing") ? reset("letterSpacing") : undefined}>
          <UnitInput label={L.style_letterSpacing} value={get("letterSpacing")} units={["px", "em"]} max={10} min={-10} onChange={(v) => set("letterSpacing", v)} />
        </Row>
      </>}
      {p.includes("iconSize") && <Row k="fontSize" label={t.iconSize} device={dev("fontSize")} overrides={ov("fontSize")} onReset={has("fontSize") ? reset("fontSize") : undefined}>
        <UnitInput label={t.iconSize} value={get("fontSize")} units={["px", "rem", "em"]} max={160} onChange={(v) => set("fontSize", v)} />
      </Row>}
      {p.includes("color") && vis("color.text") && <ColorInput label={props.includes("iconSize") ? t.iconColor : t.color} value={shown("color.text")} overrides={ov("color.text")} onChange={(v) => set("color.text", v)} />}
      {p.includes("color") && !hover && <Row k="textGradient" label={t.textGradient} onReset={has("textGradient") ? reset("textGradient") : undefined}><GradientField value={shown("textGradient")} onChange={(v) => set("textGradient", v)} /></Row>}
      {p.includes("background") && vis("color.background") && <ColorInput label={t.background} value={shown("color.background")} overrides={ov("color.background")} onChange={(v) => set("color.background", v)} />}
      {p.includes("background") && !hover && <Row k="gradient" label={t.gradient} onReset={has("gradient") ? reset("gradient") : undefined}><GradientField value={shown("gradient")} onChange={(v) => set("gradient", v)} /></Row>}
      {p.includes("border") && <>
        <FourInput label={t.borderWidth} keys={["top", "right", "bottom", "left"]} keyLabels={{ top: ct.sideTop, right: ct.sideRight, bottom: ct.sideBottom, left: ct.sideLeft }} value={shown("border.width")} device={dev("border.width")} overrides={ov("border.width")} units={["px"]} max={20} onReset={has("border.width") ? reset("border.width") : undefined} onChange={(v) => setMany([["border.width", v], ...(v && !effectiveValue(rawOf("border.style"), device) ? [["border.style", "solid"] as [string, unknown]] : [])])} />
        <Row k="border.style" label={L.style_borderStyle} device={dev("border.style")} overrides={ov("border.style")} onReset={has("border.style") ? reset("border.style") : undefined}>
          <Seg label={L.style_borderStyle} value={shown("border.style")} onChange={(v) => set("border.style", v)} options={[["solid", "—", L.border_solid], ["dashed", "- -", L.border_dashed], ["dotted", "···", L.border_dotted], ["double", "═", L.border_double]]} />
        </Row>
        <ColorInput label={t.borderColor} value={shown("border.color")} overrides={ov("border.color")} onChange={(v) => set("border.color", v)} />
      </>}
      {p.includes("radius") && <FourInput label={t.radius} corners keys={["topLeft", "topRight", "bottomRight", "bottomLeft"]} keyLabels={{ topLeft: ct.cornerTopLeft, topRight: ct.cornerTopRight, bottomRight: ct.cornerBottomRight, bottomLeft: ct.cornerBottomLeft }} value={shown("radius")} device={dev("radius")} overrides={ov("radius")} units={["px", "%", "rem"]} max={80} onReset={has("radius") ? reset("radius") : undefined} onChange={(v) => set("radius", v)} />}
      {p.includes("shadow") && <Row k="shadow" label={t.shadow} device={dev("shadow")} overrides={ov("shadow")} onReset={has("shadow") ? reset("shadow") : undefined}>
        <Seg label={t.shadow} value={shown("shadow")} onChange={(v) => set("shadow", v)} options={[["none", "0", t.none], ...SHADOWS.map((s) => [s, sizeName(s), sizeName(s)] as [string, string, string])]} />
      </Row>}
      {p.includes("size") && <>
        <Row k="width" label={t.width} device={dev("width")} overrides={ov("width")} onReset={has("width") ? reset("width") : undefined}><UnitInput label={t.width} value={get("width")} units={["px", "%", "rem"]} max={600} onChange={(v) => set("width", v)} /></Row>
        <Row k="minHeight" label={t.height} device={dev("minHeight")} overrides={ov("minHeight")} onReset={has("minHeight") ? reset("minHeight") : undefined}><UnitInput label={t.height} value={get("minHeight")} units={["px", "rem"]} max={600} onChange={(v) => set("minHeight", v)} /></Row>
      </>}
      {p.includes("padding") && <SpacingControl kind="padding" device={device} overrides={overridesOf(rawOf("padding"), device)} label={t.padding} steps={spaces} value={get("padding")} onChange={(v) => set("padding", v)} onReset={has("padding") ? reset("padding") : undefined} labels={labels} vizTarget={target} />}
      {p.includes("margin") && <SpacingControl kind="margin" device={device} overrides={overridesOf(rawOf("margin"), device)} label={t.margin} steps={spaces} value={get("margin")} onChange={(v) => set("margin", v)} onReset={has("margin") ? reset("margin") : undefined} labels={labels} vizTarget={target} />}
    </>
  );
}

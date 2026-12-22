import { useSizeName } from "./size-names";
import { rovingKeys } from "./roving";
import { normalizeStyle, scopeCustomCss, CUSTOM_CSS_MAX, deviceValue, effectiveValue, withDevice, type BlockStyle, type Device, type TextShadow } from "@ecomcx/ecomweb-content";
import { AlignCenter, AlignJustify, AlignLeft, AlignRight } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { labelsLegacy, type EditorLabels } from "../../shared/labels";
import { useEditor } from "../context";
import { SIDE_PATHS, sidesNow, useNow } from "./now";
import { PANEL_ORDER } from "./panel-order";
import { ColorInput } from "./color-field";
import { GradientField } from "./layout-panel";
import { MotionPanel } from "./motion-panel";
import { PlaceTransformPanels } from "./transform-panel";
import { Row, Section, Seg, StateTabs, cx } from "./style-controls";
import { controlFilter, styleGroups, type StyleGroup } from "./style-supports";
import { FourInput, SpacingControl, UnitInput } from "./unit-controls";
import { useMsgs } from "../i18n";
import { AudiencePicker } from "./audience-picker";
import { DateTimeField } from "./date-time-field";
import { overridesOf } from "./device-logic";
import { Checkbox, Select, TextInput, Textarea } from "../../kit";
import { useHidden } from "./one-home-context";

/**
 * Tab Kiểu dáng của khối (attrs.style, @ecomcx/ecomweb-content): một giao diện thống nhất cho chữ, màu, khoảng cách,
 * viền, bố cục, nền / hiệu ứng, hover và hiển thị. Thuộc tính theo khổ màn hình sửa theo khổ đang chọn ở đầu tab;
 * chưa đặt cho khổ nhỏ thì hiện giá trị kế thừa từ khổ lớn hơn.
 */
type Style = BlockStyle & Record<string, any>;
import { RESPONSIVE, pathGet, pathSet, respUnder } from "./device-style";
const SIZES = ["sm", "md", "lg", "xl", "2xl"];
const SPACES = ["0", "xs", "sm", "md", "lg", "xl", "2xl"];
const WEIGHTS = ["300", "400", "500", "600", "700", "800", "900"];
const TYPO = ["fontFamily", "fontSize", "lineHeight", "letterSpacing", "fontWeight", "fontStyle", "textDecoration", "textTransform", "textAlign", "textShadow", "writingMode"];
const SPACING = ["padding", "margin"];
const STRUCTURE = ["gap", "width", "maxWidth", "minHeight", "aspectRatio", "zIndex", "grow", "order"];
type State = "normal" | "hover";

/** Bậc preset theo cỡ tăng dần (theme có thể khai lộn thứ tự: lg trước md). Tên lạ giữ thứ tự khai, đứng sau. */
const STEP_ORDER = ["0", "none", "3xs", "2xs", "xxs", "xs", "sm", "md", "base", "lg", "xl", "2xl", "xxl", "3xl", "4xl", "5xl", "6xl"];
export const byStep = (keys: string[]) => [...keys].sort((a, b) => { const i = STEP_ORDER.indexOf(a), j = STEP_ORDER.indexOf(b); return (i < 0 ? 99 : i) - (j < 0 ? 99 : j); });

/** Ô giá trị (preset như `lg` hoặc `16px`, `1.5rem`…): lưu khi rời ô / Enter; sai thì viền đỏ, không lưu. */
/** CSS riêng của khối: ô soạn có nháp riêng (chỉ ghi vào khối khi rời ô — không chen từng phím vào lịch sử hoàn tác), báo ngay phần bị lọc bỏ. */
function CustomCssField({ value, onCommit, lt }: { value: string; onCommit(v: string | undefined): void; lt: Record<string, string> }) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const report = scopeCustomCss(draft, ".x");
  return (
    <>
      <Textarea className="ecx-css-input" rows={6} spellCheck={false} aria-label={lt.customCss} placeholder={lt.customCssExample} maxLength={CUSTOM_CSS_MAX} value={draft}
        onChange={(e) => setDraft(e.target.value)} onBlur={() => { if (draft !== value) onCommit(draft.trim() ? draft : undefined); }} />
      <p className="ecx-field-help">{lt.customCssHelp}</p>
      {report.dropped.length > 0 && <ul className="ecx-field-warn" role="alert">{report.dropped.map((d) => <li key={d}>{lt.customCssDropped}: {d}</li>)}</ul>}
    </>
  );
}

function ValueInput({ value, onCommit, check, placeholder, label, inherited }: { value?: string | number; onCommit(v: string | null): void; check(v: string): boolean; placeholder?: string; label: string; inherited?: string }) {
  const [text, setText] = useState(value == null ? "" : String(value));
  const [bad, setBad] = useState(false);
  useEffect(() => { setText(value == null ? "" : String(value)); setBad(false); }, [value]);
  const commit = () => {
    const v = text.trim();
    if (v === "") { setBad(false); if (value != null) onCommit(null); return; }
    if (!check(v)) { setBad(true); return; }
    setBad(false);
    if (v !== String(value ?? "")) onCommit(v);
  };
  return <TextInput type="text" value={text} placeholder={inherited ?? placeholder} aria-label={label} aria-invalid={bad || undefined}
    onChange={(e) => setText(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); commit(); } }} />;
}

/** CSS riêng của khối — ô kỹ thuật, đứng cuối tab Nâng cao. */
export function CustomCssSection({ type, style: raw, onChange }: { type: string; style: unknown; onChange(style: BlockStyle | null): void }) {
  const { host, registry } = useEditor();
  const lt = useMsgs("layout");
  const style: Style = (normalizeStyle(raw) ?? {}) as Style;
  if (!controlFilter(host.controls?.hide, registry.get(type))("customCss")) return null;
  return (
    <Section title={lt.customCss} modified={!!style.customCss} defaultOpen={!!style.customCss}>
      <CustomCssField value={style.customCss ?? ""} onCommit={(v) => onChange(normalizeStyle({ ...style, customCss: v }) ?? null)} lt={lt as Record<string, string>} />
    </Section>
  );
}

/**
 * `part`: "style" = biến thể, chữ, màu (tab Kiểu dáng); "advanced" = khoảng cách, viền, bố cục / hiệu ứng, hover, chuyển động, ẩn hiện
 * (tab Nâng cao — lớp chung của mọi khối như Advanced của Elementor); bỏ trống = tất cả. Ô Nền vẽ ở BackgroundControl.
 */
function TextShadowRow({ style, set, device, inheritedLabel }: { style: BlockStyle; set(k: "textShadow", v: TextShadow | undefined): void; device: "base" | "tablet" | "mobile"; inheritedLabel: string }) {
  const lt = useMsgs("layout") as Record<string, string>;
  const all = style.textShadow ?? {};
  // Khổ nhỏ kế thừa khổ lớn như cỡ chữ: máy tính bảng ← máy tính; điện thoại ← máy tính bảng ← máy tính
  const own = all[device];
  const inherited = device === "mobile" ? all.tablet ?? all.base : device === "tablet" ? all.base : undefined;
  const sh = own ?? inherited;
  const off = (v: typeof sh) => !v || (v.x === 0 && v.y === 0 && v.blur === 0);
  const on = !off(sh);
  const put = (p: Partial<NonNullable<typeof sh>>) => set("textShadow", { x: 0, y: 2, blur: 4, color: "black/30", ...(off(sh) ? {} : sh), ...p });
  const toggle = (checked: boolean) => {
    if (checked) return set("textShadow", { x: 0, y: 2, blur: 4, color: "black/30" });
    // Tắt ở khổ nhỏ khi khổ lớn đang có bóng → ghi đè bằng "không bóng" (không đụng khổ lớn)
    set("textShadow", device !== "base" && inherited && !off(inherited) ? { x: 0, y: 0, blur: 0, color: "black/0" } : undefined);
  };
  return (
    <>
      <label className="ecx-check-row"><input type="checkbox" role="switch" className="ecx-switch" aria-label={lt.textShadow} checked={on} onChange={(e) => toggle(e.target.checked)} /> {lt.textShadow}{device !== "base" && own === undefined && inherited ? <span className="cms-ed-inherit"> ({inheritedLabel})</span> : null}</label>
      {on && sh && (
        <div className="ecx-textshadow">
          {([["x", lt.tsX, -20, 20], ["y", lt.tsY, -20, 20], ["blur", lt.tsBlur, 0, 40]] as const).map(([k, label, min, max]) => (
            <label key={k} className="ecx-textshadow-row"><span>{label}: {sh[k]}px</span><input type="range" className="ecx-range" min={min} max={max} aria-label={label} value={sh[k]} onChange={(e) => put({ [k]: Number(e.target.value) })} /></label>
          ))}
          <ColorInput label={lt.tsColor} value={sh.color} onChange={(c) => put({ color: c ?? "black/30" })} />
        </div>
      )}
    </>
  );
}

export function StyleTab({ type, style: raw, onChange, device, onDeviceChange, variants, variant, onVariantChange, part, lead, parts, structure }: {
  type: string; style: unknown; onChange(style: BlockStyle | null): void; device: Device; onDeviceChange(d: Device): void;
  variants?: Array<{ name: string; label: string }>; variant?: string | null; onVariantChange?(v: string | null): void; part?: "style" | "advanced";
  /** Mục vẽ sau Chữ / Màu (mục riêng của khối, ô Nền). */
  lead?: ReactNode;
  /** Ô đứng đầu mục Cấu trúc (vd thẻ HTML của khối chứa — là thuộc tính của khối, không nằm trong style). */
  structure?: ReactNode;
  /** Khối chia phần: các phần đứng đầu; Kiểu chữ / Màu chung của cả khối chỉ hiện khi đã có giá trị (nội dung cũ). */
  parts?: boolean;
}) {
  const { host, labels, registry } = useEditor();
  const t = labelsLegacy(labels.lang);
  const ct = useMsgs("controls");
  const lt = useMsgs("layout");
  const [colorState, setColorState] = useState<State>("normal");
  const [borderState, setBorderState] = useState<State>("normal");
  const presets = host.presets;
  const sizes = presets?.fontSizes ? byStep(Object.keys(presets.fontSizes)) : SIZES;
  const spaces = presets?.spacing ? ["0", ...byStep(Object.keys(presets.spacing))] : SPACES;
  const fonts = presets?.fonts ? Object.keys(presets.fonts) : ["body", "heading", "mono"];
  const style: Style = (normalizeStyle(raw) ?? {}) as Style;
  // Ô đã có ở nơi khác (ONE_HOME: phần của khối, ô riêng) thì không vẽ lại ở đây
  const hidden = useHidden();
  const sizeName = useSizeName();
  const vis = (path: string) => !hidden(`style:${path}`);

  const commit = (next: Style) => onChange(normalizeStyle(next) ?? null);
  const rawOf = (k: string): any => pathGet(style, k);
  const get = (k: string): any => (RESPONSIVE.has(k) ? deviceValue(rawOf(k), device) : rawOf(k));
  /** Giá trị kế thừa từ khổ lớn hơn (chỉ khi ô khổ này chưa đặt). */
  const inheritedValue = (k: string): any => (!RESPONSIVE.has(k) || device === "base" || get(k) !== undefined ? undefined : effectiveValue(rawOf(k), device));
  const inherited = (k: string): string | undefined => {
    const v = inheritedValue(k);
    return v === undefined ? undefined : `${t.inherited}: ${typeof v === "object" ? "…" : sizes.includes(v) ? sizeName(v) : v}`;
  };
  /** Ô chưa đặt ở khổ này: hiện giá trị kế thừa (mờ); sửa là ghi giá trị riêng của khổ. */
  const shown = (k: string): any => get(k) ?? inheritedValue(k);
  const dim = (k: string, node: ReactNode): ReactNode => (inheritedValue(k) !== undefined ? <div className="ecx-inherited-dim">{node}</div> : node);
  const setMany = (pairs: Array<[string, unknown]>) => {
    let next: Style = { ...style };
    for (const [k, v] of pairs) {
      const leaf = RESPONSIVE.has(k) ? withDevice(pathGet(next, k), device, v as never) : v === "" ? undefined : v;
      next = pathSet(next, k, leaf) ?? {};
    }
    commit(next);
  };
  const set = (k: string, v: unknown) => setMany([[k, v]]);
  const setGroup = (k: "color" | "border" | "link", sub: string, v: unknown) => set(`${k}.${sub}`, v);
  // Khoá theo khổ: ở Máy tính xoá cả khoá; ở khổ khác chỉ bỏ giá trị của khổ đang chọn, KHÔNG đụng khoá dùng chung / các khổ khác
  const reset = (keys: string[]) => {
    let next: Style = { ...style };
    for (const k of keys) {
      const under = respUnder(k);
      if (device === "base") { if (under.length && !RESPONSIVE.has(k)) for (const u of under) next = pathSet(next, u, undefined) ?? {}; else next = pathSet(next, k, undefined) ?? {}; continue; }
      for (const u of under) next = pathSet(next, u, withDevice(pathGet(next, u), device, undefined)) ?? {};
    }
    commit(next);
  };
  const has = (keys: string[]) => keys.some((k) => {
    const under = respUnder(k);
    if (device === "base") return rawOf(k) !== undefined;
    return under.some((u) => deviceValue(rawOf(u), device) !== undefined);
  });
  const ok = (k: string) => (v: string) => !!normalizeStyle({ [k]: v });
  // Ô chuẩn: cụm khổ màn hình nếu ô chỉnh theo khổ; nút ↶ khi ô (ở khổ đang xem) đã có giá trị
  const KEYS: Record<string, string[]> = { appearance: ["fontWeight", "fontStyle"], decoration: ["textDecoration"], transform: ["textTransform"], borderWidth: ["border.width"], borderStyle: ["border.style"], borderColor: ["border.color"] };
  const ROW_ID: Record<string, string> = { decoration: "textDecoration", transform: "textTransform" };
  const row = (k: string, label: string, control: ReactNode) => {
    if (!allow(ROW_ID[k] ?? k)) return null;
    const keys = KEYS[k] ?? [k];
    if (!keys.some(vis) || (onlyAlign && TYPO.includes(keys[0]) && keys[0] !== "textAlign")) return null;
    const rk = keys[0] ?? k, resp = RESPONSIVE.has(rk);
    return <Row key={k} k={rk} label={label} device={resp ? device : undefined} overrides={resp ? [...new Set(keys.flatMap((x) => overridesOf(rawOf(x), device)))] : undefined} onReset={keys.length && has(keys) ? () => reset(keys) : undefined} extra={!resp && device !== "base" ? <small className="ecx-shared-tag">{ct.sharedAllDevices}</small> : undefined}>{resp ? dim(rk, control) : control}</Row>;
  };
  // Nhóm khối hỗ trợ; nhóm đã có giá trị vẫn hiện để sửa / xoá (dữ liệu cũ, khối dán từ nơi khác)
  const groups = styleGroups(type, registry.get(type));
  // Nơi dùng ẩn bớt mục / ô (host.controls.hide, supports.hideControls)
  const allow = controlFilter(host.controls?.hide, registry.get(type));
  // Như bộ khối lớn: Kiểu dáng = chữ, màu, viền, nền & hiệu ứng, khi rê chuột; Nâng cao = khoảng cách, bố cục, ghim, chuyển động, hiển thị
  const inPart = (g: StyleGroup) => !part || (part === "style") === ["typography", "color", "border"].includes(g);
  // Khối chia phần mà Căn chữ là ô của cả khối (khối cũng nhận thuộc tính căn chữ): mục Kiểu chữ chỉ có ô đó
  const align = groups.has("typography") && hidden("attr:textAlign") && vis("textAlign");
  const onlyAlign = !!parts && align && !TYPO.some((k) => k !== "textAlign" && style[k] !== undefined);
  const show = (g: StyleGroup, keys: string[]) => allow(g) && inPart(g) && ((groups.has(g) && !(parts && (g === "typography" || g === "color"))) || (g === "typography" && align) || keys.some((k) => style[k] !== undefined));
  const container = registry.get(type)?.kind === "container";
  // Trạng thái rê chuột nằm ngay trong mục Màu / Viền (công tắc Thường · Rê chuột), không còn mục "Khi rê chuột" riêng
  const hoverOk = groups.has("hover") || style.hover !== undefined;
  const { store: hvStore, ui: hvUi } = useEditor();
  const hvId = hvStore.currentIds[hvStore.currentIds.length - 1] ?? null;
  const onlyLift = !["border.width", "border.style", "border.color", "radius", "shadow"].some(vis);
  const fxOk = groups.has("effects") || ["gradient", "shadow", "aspectRatio", "position"].some((k) => style[k] !== undefined);
  // Ô chưa đặt: gợi ý đúng giá trị đang hiện trên trang (theme / mặc định), đọc lại sau khi khung soạn vẽ xong
  const now = useNow(() => (hvId ? hvUi.blockEl(hvId) : null), ["fontSize", "lineHeight", "letterSpacing", "radius", "border.width", "width", "minHeight", ...SIDE_PATHS("padding"), ...SIDE_PATHS("margin")], [hvId, hvUi, raw, device]);
  const order = PANEL_ORDER[type] ?? {};
  const colorAt = (k: string, label: string) => vis(k) && <div key={k} data-ecx-key={k}>{dim(k, <ColorInput label={label} value={shown(k)} overrides={RESPONSIVE.has(k) ? overridesOf(rawOf(k), device) : undefined} onChange={(v) => set(k, v)} />)}</div>;
  const shadows = ["sm", "md", "lg", "xl", ...Object.keys(presets?.shadows ?? {}).filter((x) => !["sm", "md", "lg", "xl"].includes(x))];
  const shadowSelect = (value: string | undefined, onPick: (v: string | undefined) => void, label: string, none = true) => (
    <Select aria-label={label} value={value ?? ""} onChange={(e) => onPick(e.target.value || undefined)}>
      <option value="">{t.default}</option>{none && <option value="none">{lt.none}</option>}
      {shadows.map((x) => <option key={x} value={x}>{sizeName(x)}</option>)}
    </Select>
  );
  const gradientOk = !groups.has("background") && fxOk && allow("gradient") && vis("gradient");
  const textGradientOk = allow("textGradient") && vis("textGradient");
  const appearance = `${shown("fontWeight") ?? ""}${shown("fontStyle") === "italic" ? "i" : ""}`;

  // Khối chứa (Section, Hàng, Cột, Nhóm…): Màu / Nền / Viền lên trước, Kiểu chữ xuống sau — việc người dùng cần trước hết; khối chữ thì ngược lại
  const typographySection = (
    show("typography", TYPO) && <Section title={t.style_typography} modified={has(TYPO)} onReset={() => reset(TYPO)} defaultOpen={container ? undefined : true} moreOpen={has(["lineHeight", "fontFamily", "letterSpacing", "textDecoration", "textTransform", "textShadow", "writingMode"])}
        more={<>
          {row("lineHeight", t.style_lineHeight, <ValueInput label={t.style_lineHeight} value={get("lineHeight")} inherited={inherited("lineHeight")} check={ok("lineHeight")} placeholder={now.lineHeight ?? "1.5"} onCommit={(v) => set("lineHeight", v == null ? undefined : Number(v))} />)}
          {row("fontFamily", t.style_fontFamily,
            <Select value={shown("fontFamily") ?? ""} aria-label={t.style_fontFamily} onChange={(e) => set("fontFamily", e.target.value || undefined)}>
              <option value="">{t.default}</option>
              {fonts.map((f) => <option key={f} value={f}>{(t as unknown as Record<string, string>)[`font_${f}`] ?? f}</option>)}
            </Select>)}
          {row("letterSpacing", t.style_letterSpacing, <ValueInput label={t.style_letterSpacing} value={get("letterSpacing")} inherited={inherited("letterSpacing")} check={ok("letterSpacing")} placeholder={now.letterSpacing ?? "1px, 0.05em"} onCommit={(v) => set("letterSpacing", v)} />)}
          {row("decoration", t.style_decoration, <Seg text label={t.style_decoration} value={shown("textDecoration")} onChange={(v) => set("textDecoration", v)}
            options={[["none", t.none, t.none], ["underline", "U̲", t.underlineText], ["line-through", "S̶", t.strikeText]]} />)}
          {row("transform", t.style_transform, <Seg text label={t.style_transform} value={shown("textTransform")} onChange={(v) => set("textTransform", v)}
            options={[["none", t.none, t.none], ["uppercase", "AB", t.upper], ["lowercase", "ab", t.lower], ["capitalize", "Ab", t.capitalize]]} />)}
          {row("writingMode", lt.writingMode, <Seg label={lt.writingMode} value={style.writingMode ?? "horizontal"} onChange={(v) => set("writingMode", v === "vertical" ? "vertical" : undefined)}
            options={[["horizontal", lt.wmHorizontal, lt.wmHorizontal], ["vertical", lt.wmVertical, lt.wmVertical]]} />)}
          {allow("textShadow") && !onlyAlign && vis("textShadow") && <TextShadowRow style={style} set={set} device={device} inheritedLabel={t.inherited} />}
        </>}>
        {row("fontSize", t.style_fontSize, <>
          <Seg label={t.style_fontSize} value={get("fontSize")} onChange={(v) => set("fontSize", v)} options={sizes.map((v) => [v, sizeName(v), presets?.fontSizes?.[v] ? `${sizeName(v)} · ${presets.fontSizes[v]}` : sizeName(v)] as [string, string, string])} />
          {/* Cỡ tuỳ chỉnh: ô số + đơn vị + thanh kéo (preset chọn ở hàng trên; giá trị clamp() cũ hiện làm gợi ý) */}
          <UnitInput label={`${t.style_fontSize}: ${t.custom}`} value={sizes.includes(get("fontSize")) ? undefined : get("fontSize")} placeholder={inherited("fontSize")} now={now.fontSize} units={["px", "rem", "em"]} max={96} onChange={(v) => set("fontSize", v)} />
        </>)}
        {row("appearance", t.style_appearance,
          <Select value={appearance} aria-label={t.style_appearance} onChange={(e) => {
            const v = e.target.value;
            setMany([["fontWeight", v.replace("i", "") || undefined], ["fontStyle", v.endsWith("i") ? "italic" : undefined]]);
          }}>
            <option value="">{t.default}</option>
            {WEIGHTS.flatMap((w) => [<option key={w} value={w}>{t[`weight_${w}` as keyof EditorLabels]}</option>, <option key={`${w}i`} value={`${w}i`}>{t[`weight_${w}` as keyof EditorLabels]} {t.italicSuffix}</option>])}
          </Select>)}
        {row("textAlign", t.textAlign, <Seg label={t.textAlign} value={get("textAlign")} onChange={(v) => set("textAlign", v)}
          options={[["left", AlignLeft, t.alignLeft], ["center", AlignCenter, t.alignCenter], ["right", AlignRight, t.alignRight], ["justify", AlignJustify, t.alignJustify]]} />)}
      </Section>
  );
  return (
    <div className="ecx-style-tab">
      {part !== "advanced" && variants && variants.length > 0 && (
        <div className="ecx-style-row">
          <span className="ecx-field-label">{t.blockVariant}</span>
          <div role="radiogroup" aria-label={t.blockVariant} className="ecx-seg is-text" onKeyDown={rovingKeys}>
            {[{ name: "", label: t.variant_default }, ...variants].map((v) => (
              <button key={v.name || "default"} type="button" role="radio" aria-checked={(variant ?? "") === v.name} tabIndex={(variant ?? "") === v.name || (!variants.some((x) => x.name === (variant ?? "")) && !v.name) ? 0 : -1} className={cx("ecx-seg-btn", (variant ?? "") === v.name && "is-active")}
                onClick={() => onVariantChange?.(v.name || null)}>{v.label}</button>
            ))}
          </div>
        </div>
      )}

      {(parts || order.blockFirst) && lead}

      {show("color", ["color", "textGradient", "link"]) && <Section title={t.style_color} modified={has(["color", "textGradient", "link", "hover.color"])} onReset={() => reset(["color", "textGradient", "link", "hover.color"])} defaultOpen={order.openColor ? true : undefined}
        moreOpen={has([...(gradientOk ? ["gradient"] : []), ...(textGradientOk ? ["textGradient"] : [])])} more={colorState === "normal" && (gradientOk || textGradientOk) ? <>
          {gradientOk && <Row k="gradient" label={lt.gradient} device={device} overrides={overridesOf(rawOf("gradient"), device)} onReset={has(["gradient"]) ? () => reset(["gradient"]) : undefined}>{dim("gradient", <GradientField value={shown("gradient")} onChange={(v) => set("gradient", v)} />)}</Row>}
          {textGradientOk && <Row k="textGradient" label={t.style_textGradient} device={device} overrides={overridesOf(rawOf("textGradient"), device)} onReset={has(["textGradient"]) ? () => reset(["textGradient"]) : undefined}>{dim("textGradient", <GradientField value={shown("textGradient")} onChange={(v) => set("textGradient", v)} />)}</Row>}
        </> : undefined}>
        <StateTabs show={hoverOk} value={colorState} onChange={setColorState}>
        {hoverOk && colorState === "hover" ? <>
          {colorAt("hover.color.text", t.style_text)}
          {!groups.has("background") && colorAt("hover.color.background", t.style_background)}
          {container && allow("linkHover") && colorAt("link.hover", t.style_linkHover)}
        </> : <>
          {colorAt("color.text", t.style_text)}
          {/* Khối có ô Nền: màu nền / nền chuyển màu sửa ở đó (một chỗ) */}
          {!groups.has("background") && colorAt("color.background", t.style_background)}
          {/* Khối chứa: màu liên kết của nội dung bên trong (Đoạn / Tiêu đề có mục Liên kết riêng) */}
          {container && allow("link") && colorAt("link.color", t.style_link)}
          {container && !hoverOk && allow("linkHover") && colorAt("link.hover", t.style_linkHover)}
        </>}
        </StateTabs>
      </Section>}

      {!container && typographySection}

      {!(parts || order.blockFirst) && lead}

      {show("spacing", SPACING) && <Section title={t.style_spacing} modified={has(SPACING)} onReset={() => reset(SPACING)}>
        {allow("padding") && vis("padding") && <div data-ecx-key="padding"><SpacingControl kind="padding" device={device} overrides={overridesOf(style.padding, device)} onReset={has(["padding"]) ? () => reset(["padding"]) : undefined} label={t.style_padding} steps={spaces} value={get("padding")} now={sidesNow(now, "padding")} inherited={inherited("padding")} onChange={(v) => set("padding", v)} labels={{ vertical: ct.vertical, horizontal: ct.horizontal, top: ct.sideTop, right: ct.sideRight, bottom: ct.sideBottom, left: ct.sideLeft, link: t.linkSides, unlink: t.unlinkSides }} /></div>}
        {allow("margin") && vis("margin") && <div data-ecx-key="margin"><SpacingControl kind="margin" device={device} overrides={overridesOf(style.margin, device)} onReset={has(["margin"]) ? () => reset(["margin"]) : undefined} label={t.style_margin} steps={spaces} value={get("margin")} now={sidesNow(now, "margin")} inherited={inherited("margin")} onChange={(v) => set("margin", v)} labels={{ vertical: ct.vertical, horizontal: ct.horizontal, top: ct.sideTop, right: ct.sideRight, bottom: ct.sideBottom, left: ct.sideLeft, link: t.linkSides, unlink: t.unlinkSides }} /></div>}
      </Section>}

      {/* Cấu trúc: kích thước khối (rộng, rộng tối đa, cao tối thiểu, tỉ lệ khung), khe giữa khối con */}
      {inPart("spacing") && allow("structure") && (groups.has("spacing") || has(STRUCTURE)) && <Section title={ct.structure} modified={has(STRUCTURE)} onReset={() => reset(STRUCTURE)} defaultOpen={has(STRUCTURE)}>
        {structure}
        {(["width", "maxWidth", "minHeight", ...(container ? ["gap" as const] : [])] as const).map((k) =>
          row(k, t[`style_${k}`], <ValueInput label={t[`style_${k}`]} value={get(k)} inherited={inherited(k)} check={ok(k)} placeholder={(k === "width" || k === "minHeight" ? now[k] : undefined) ?? (k === "gap" ? "md, 24px" : "100%, 640px, 60vh")} onCommit={(v) => set(k, v)} />))}
        {container && ([["zIndex", -1, 9999], ["grow", 0, 10], ["order", -10, 10]] as const).map(([k, min, max]) =>
          row(k, ct[k], <TextInput type="number" min={min} max={max} step={1} aria-label={ct[k]} value={get(k) ?? ""} placeholder={inherited(k)}
            onChange={(e) => set(k, e.target.value === "" ? undefined : Number(e.target.value))} />))}
        {container && allow("order") && <p className="ecx-field-help">{ct.orderHelp}</p>}
        {fxOk && row("aspectRatio", lt.ratio,
          <Select aria-label={lt.ratio} value={style.aspectRatio ?? ""} onChange={(e) => set("aspectRatio", e.target.value || undefined)}>
            <option value="">{t.default}</option>
            {["1/1", "4/3", "3/2", "16/9", "21/9", "3/4", "2/3", "9/16"].map((r) => <option key={r} value={r}>{r.replace("/", ":")}</option>)}
          </Select>)}
      </Section>}

      {inPart("border") && allow("border") && (groups.has("border") || fxOk || has(["border", "radius"]) || !!(style.hover?.border || style.hover?.shadow || style.hover?.lift)) && <Section title={t.style_border} modified={has(["border", "radius", "shadow", "hover.border", "hover.shadow", "hover.lift"])}
        onReset={() => reset(["border", "radius", "shadow", "hover.border", "hover.shadow", "hover.lift"])}
        defaultOpen={has(["border", "radius", "shadow"])}
        moreOpen={has(["border.style", "shadow"])} more={hoverOk && (borderState === "hover" || onlyLift) ? undefined : <>
          {(groups.has("border") || has(["border", "radius"])) && <>
            {row("borderStyle", t.style_borderStyle, <Seg text label={t.style_borderStyle} value={shown("border.style")} onChange={(v) => set("border.style", v)}
              options={[["solid", t.border_solid, t.border_solid], ["dashed", t.border_dashed, t.border_dashed], ["dotted", t.border_dotted, t.border_dotted], ["double", t.border_double, t.border_double]]} />)}
          </>}
          {fxOk && row("shadow", lt.shadow, shadowSelect(shown("shadow"), (v) => set("shadow", v), lt.shadow))}
        </>}>
        <StateTabs show={hoverOk && !onlyLift} value={borderState} onChange={setBorderState}>
        {hoverOk && (borderState === "hover" || onlyLift) ? <>
          {colorAt("hover.border.color", t.style_borderColor)}
          {vis("hover.shadow") && <Row k="hover.shadow" label={lt.shadow} device={device} overrides={overridesOf(rawOf("hover.shadow"), device)}>{dim("hover.shadow", shadowSelect(shown("hover.shadow"), (v) => set("hover.shadow", v), `${lt.hover} ${lt.shadow}`, false))}</Row>}
          <Checkbox data-ecx-key="hover.lift" checked={!!shown("hover.lift")} onChange={(e) => set("hover.lift", e.target.checked ? true : device !== "base" && effectiveValue(rawOf("hover.lift"), "base") ? false : undefined)} label={lt.lift} />
        </> : <>
          {(groups.has("border") || has(["border", "radius"])) && <>
            {allow("radius") && vis("radius") && <FourInput label={t.style_radius} corners keys={["topLeft", "topRight", "bottomRight", "bottomLeft"]} keyLabels={{ topLeft: ct.cornerTopLeft, topRight: ct.cornerTopRight, bottomRight: ct.cornerBottomRight, bottomLeft: ct.cornerBottomLeft }} value={shown("radius")} now={now.radius} inherited={inherited("radius")} device={device} overrides={overridesOf(rawOf("radius"), device)} max={60} units={["px", "%", "em", "rem"]} onReset={has(["radius"]) ? () => reset(["radius"]) : undefined} onChange={(v) => set("radius", v)} />}
            {allow("borderWidth") && vis("border.width") && <FourInput label={t.style_borderWidth} keys={["top", "right", "bottom", "left"]} keyLabels={{ top: ct.sideTop, right: ct.sideRight, bottom: ct.sideBottom, left: ct.sideLeft }} value={shown("border.width")} now={now["border.width"]} inherited={inherited("border.width")} device={device} overrides={overridesOf(rawOf("border.width"), device)} max={20} units={["px", "em", "rem"]} onReset={has(["border.width"]) ? () => reset(["border.width"]) : undefined} onChange={(v) => set("border.width", v)} />}
            {allow("borderColor") && colorAt("border.color", t.style_borderColor)}
          </>}
        </>}
        </StateTabs>
      </Section>}

      {container && typographySection}

      {part === "advanced" && <PlaceTransformPanels style={style} device={device} commit={commit} allow={allow} />}

      {part === "advanced" && allow("backdrop") && <Section title={lt.backdrop} modified={!!style.backdropBlur} defaultOpen={!!style.backdropBlur} onReset={() => set("backdropBlur", undefined)}>
        <label className="ecx-textshadow-row"><span>{lt.backdropBlur}: {style.backdropBlur ?? "0px"}</span>
          <input type="range" className="ecx-range" min={0} max={40} step={1} aria-label={lt.backdropBlur} value={parseInt(style.backdropBlur ?? "0", 10) || 0}
            onChange={(e) => set("backdropBlur", Number(e.target.value) > 0 ? `${e.target.value}px` : undefined)} /></label>
        <p className="ecx-field-help">{lt.backdropHelp}</p>
      </Section>}

      {part === "advanced" && fxOk && allow("sticky") && <Section title={lt.sticky} modified={!!style.position} defaultOpen={!!style.position}>
        <Checkbox data-ecx-key="position" checked={!!style.position} onChange={(e) => set("position", e.target.checked ? { type: "sticky" } : undefined)} label={lt.sticky} />
      </Section>}

      {part === "advanced" && allow("audience") && <Section title={lt.audience} modified={!!style.audience} defaultOpen={!!style.audience} onReset={() => set("audience", undefined)}>
        <AudiencePicker value={style.audience ?? ""} label={lt.audience} options={[["", lt.audienceAll], ["guest", lt.audienceGuest], ["user", lt.audienceUser]]} onChange={(k) => set("audience", k ? (k as "guest" | "user") : undefined)} />
        <p className="ecx-field-help">{lt.audienceHelp}</p>
      </Section>}

      {part === "advanced" && allow("schedule") && <Section title={lt.schedule} modified={!!style.schedule} defaultOpen={!!style.schedule} onReset={() => set("schedule", undefined)}>
        {(["from", "until"] as const).map((k) => {
          const label = k === "from" ? lt.scheduleFrom : lt.scheduleUntil;
          return row(`schedule-${k}`, label,
            <DateTimeField label={label} value={style.schedule?.[k]}
              onChange={(iso) => { const next = { ...(style.schedule ?? {}) }; if (iso) next[k] = iso; else delete next[k]; set("schedule", Object.keys(next).length ? next : undefined); }} />);
        })}
        <p className="ecx-field-help">{lt.scheduleHelp}</p>
      </Section>}

      {show("motion", ["motion"]) && <MotionPanel type={type} style={raw} onChange={onChange} />}

      {show("visibility", ["hide"]) && <Section title={t.style_visibility} modified={has(["hide"])} onReset={() => reset(["hide"])} defaultOpen={has(["hide"])}>
        {(["desktop", "tablet", "mobile"] as const).map((d) => (
          <label key={d} className="ek-check"><input type="checkbox" checked={!!style.hide?.includes(d)}
            onChange={(e) => set("hide", e.target.checked ? [...(style.hide ?? []), d] : (style.hide ?? []).filter((x) => x !== d))} /> {t[`hide_${d}`]}</label>
        ))}
      </Section>}

      {part !== "advanced" && hvId && (
        <label className="ecx-check-row ecx-hover-preview-toggle">
          <input type="checkbox" role="switch" className="ecx-switch" checked={hvUi.previewHoverId === hvId} onChange={(e) => hvUi.setPreviewHover(e.target.checked ? hvId : null)} />
          <span>{lt.hoverPreview}</span>
        </label>
      )}
    </div>
  );
}

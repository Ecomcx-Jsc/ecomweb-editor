import { normalizeStyle, scopeCustomCss, CUSTOM_CSS_MAX, type BlockStyle, type Device, type TextShadow } from "@ecomcx/ecomweb-content";
import { AlignCenter, AlignJustify, AlignLeft, AlignRight } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { labelsLegacy, type EditorLabels } from "../../shared/labels";
import { useEditor } from "../context";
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

/**
 * Tab Kiểu dáng của khối (attrs.style, @ecomcx/ecomweb-content): một giao diện thống nhất cho chữ, màu, khoảng cách,
 * viền, bố cục, nền / hiệu ứng, hover và hiển thị. Thuộc tính theo khổ màn hình sửa theo khổ đang chọn ở đầu tab;
 * chưa đặt cho khổ nhỏ thì hiện giá trị kế thừa từ khổ lớn hơn.
 */
type Style = BlockStyle & Record<string, any>;
const RESPONSIVE = new Set(["padding", "margin", "gap", "width", "maxWidth", "minHeight", "fontSize", "lineHeight", "letterSpacing", "textAlign", "order", "textShadow"]);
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

  const commit = (next: Style) => onChange(normalizeStyle(next) ?? null);
  const get = (k: string): any => (RESPONSIVE.has(k) ? style[k]?.[device] : style[k]);
  const inherited = (k: string): string | undefined => {
    if (!RESPONSIVE.has(k) || device === "base" || get(k) !== undefined) return undefined;
    const v = device === "mobile" ? style[k]?.tablet ?? style[k]?.base : style[k]?.base;
    return v === undefined ? undefined : `${t.inherited}: ${typeof v === "object" ? "…" : v}`;
  };
  const set = (k: string, v: unknown) => {
    const next: Style = { ...style };
    if (RESPONSIVE.has(k)) {
      const r = { ...(style[k] ?? {}) };
      if (v === undefined || v === null || v === "") delete r[device]; else r[device] = v;
      next[k] = Object.keys(r).length ? r : undefined;
    } else next[k] = v === "" ? undefined : v;
    commit(next);
  };
  const setGroup = (k: "color" | "border" | "link", sub: string, v: unknown) => set(k, { ...(style[k] ?? {}), [sub]: v });
  // Khoá theo khổ (cỡ chữ, khoảng cách…): chỉ bỏ giá trị của khổ đang chọn, không xoá các khổ khác
  const reset = (keys: string[]) => {
    const next: Style = { ...style };
    for (const k of keys) {
      if (RESPONSIVE.has(k) && device !== "base" && style[k] && typeof style[k] === "object") {
        const r = { ...style[k] }; delete r[device];
        next[k] = Object.keys(r).length ? r : undefined;
      } else delete next[k];
    }
    commit(next);
  };
  const has = (keys: string[]) => keys.some((k) => RESPONSIVE.has(k) && device !== "base" ? style[k]?.[device] !== undefined : style[k] !== undefined);
  const ok = (k: string) => (v: string) => !!normalizeStyle({ [k]: v });
  // Ô chuẩn: cụm khổ màn hình nếu ô chỉnh theo khổ; nút ↶ khi ô (ở khổ đang xem) đã có giá trị
  const KEYS: Record<string, string[]> = { appearance: ["fontWeight", "fontStyle"], decoration: ["textDecoration"], transform: ["textTransform"], borderWidth: [], borderStyle: [], borderColor: [] };
  const ROW_ID: Record<string, string> = { decoration: "textDecoration", transform: "textTransform" };
  const row = (k: string, label: string, control: ReactNode) => {
    if (!allow(ROW_ID[k] ?? k)) return null;
    const keys = KEYS[k] ?? [k];
    return <Row key={k} label={label} device={RESPONSIVE.has(k) ? device : undefined} overrides={RESPONSIVE.has(k) ? overridesOf(style[k], device) : undefined} onReset={keys.length && has(keys) ? () => reset(keys) : undefined}>{control}</Row>;
  };
  // Nhóm khối hỗ trợ; nhóm đã có giá trị vẫn hiện để sửa / xoá (dữ liệu cũ, khối dán từ nơi khác)
  const groups = styleGroups(type, registry.get(type));
  // Nơi dùng ẩn bớt mục / ô (host.controls.hide, supports.hideControls)
  const allow = controlFilter(host.controls?.hide, registry.get(type));
  // Như bộ khối lớn: Kiểu dáng = chữ, màu, viền, nền & hiệu ứng, khi rê chuột; Nâng cao = khoảng cách, bố cục, ghim, chuyển động, hiển thị
  const inPart = (g: StyleGroup) => !part || (part === "style") === ["typography", "color", "border"].includes(g);
  const show = (g: StyleGroup, keys: string[]) => allow(g) && inPart(g) && ((groups.has(g) && !(parts && (g === "typography" || g === "color"))) || keys.some((k) => style[k] !== undefined));
  const container = registry.get(type)?.kind === "container";
  // Trạng thái rê chuột nằm ngay trong mục Màu / Viền (công tắc Thường · Rê chuột), không còn mục "Khi rê chuột" riêng
  const hoverOk = groups.has("hover") || style.hover !== undefined;
  const { store: hvStore, ui: hvUi } = useEditor();
  const hvId = hvStore.currentIds[hvStore.currentIds.length - 1] ?? null;
  const fxOk = groups.has("effects") || ["gradient", "shadow", "aspectRatio", "position"].some((k) => style[k] !== undefined);
  const setHover = (patch: NonNullable<BlockStyle["hover"]>) => set("hover", { ...style.hover, ...patch });
  const shadows = ["sm", "md", "lg", "xl", ...Object.keys(presets?.shadows ?? {}).filter((x) => !["sm", "md", "lg", "xl"].includes(x))];
  const shadowSelect = (value: string | undefined, onPick: (v: string | undefined) => void, label: string, none = true) => (
    <Select aria-label={label} value={value ?? ""} onChange={(e) => onPick(e.target.value || undefined)}>
      <option value="">—</option>{none && <option value="none">{lt.none}</option>}
      {shadows.map((x) => <option key={x} value={x}>{x.toUpperCase()}</option>)}
    </Select>
  );
  const appearance = `${style.fontWeight ?? ""}${style.fontStyle === "italic" ? "i" : ""}`;

  // Khối chứa (Section, Hàng, Cột, Nhóm…): Màu / Nền / Viền lên trước, Kiểu chữ xuống sau — việc người dùng cần trước hết; khối chữ thì ngược lại
  const typographySection = (
    show("typography", TYPO) && <Section title={t.style_typography} modified={has(TYPO)} onReset={() => reset(TYPO)} moreOpen={has(["fontFamily", "letterSpacing", "textDecoration", "textTransform", "textShadow", "writingMode"])}
        more={<>
          {row("fontFamily", t.style_fontFamily,
            <Select value={style.fontFamily ?? ""} aria-label={t.style_fontFamily} onChange={(e) => set("fontFamily", e.target.value || undefined)}>
              <option value="">{t.default}</option>
              {fonts.map((f) => <option key={f} value={f}>{(t as unknown as Record<string, string>)[`font_${f}`] ?? f}</option>)}
            </Select>)}
          {row("letterSpacing", t.style_letterSpacing, <ValueInput label={t.style_letterSpacing} value={get("letterSpacing")} inherited={inherited("letterSpacing")} check={ok("letterSpacing")} placeholder="1px, 0.05em" onCommit={(v) => set("letterSpacing", v)} />)}
          {row("decoration", t.style_decoration, <Seg label={t.style_decoration} value={style.textDecoration} onChange={(v) => set("textDecoration", v)}
            options={[["none", "—", t.none], ["underline", "U̲", t.underlineText], ["line-through", "S̶", t.strikeText]]} />)}
          {row("transform", t.style_transform, <Seg label={t.style_transform} value={style.textTransform} onChange={(v) => set("textTransform", v)}
            options={[["none", "—", t.none], ["uppercase", "AB", t.upper], ["lowercase", "ab", t.lower], ["capitalize", "Ab", t.capitalize]]} />)}
          {row("writingMode", lt.writingMode, <Seg label={lt.writingMode} value={style.writingMode ?? "horizontal"} onChange={(v) => set("writingMode", v === "vertical" ? "vertical" : undefined)}
            options={[["horizontal", lt.wmHorizontal, lt.wmHorizontal], ["vertical", lt.wmVertical, lt.wmVertical]]} />)}
          {allow("textShadow") && <TextShadowRow style={style} set={set} device={device} inheritedLabel={t.inherited} />}
        </>}>
        {row("fontSize", t.style_fontSize, <>
          <Seg label={t.style_fontSize} value={get("fontSize")} onChange={(v) => set("fontSize", v)} options={sizes.map((v) => [v, v.toUpperCase(), presets?.fontSizes?.[v] ? `${v} · ${presets.fontSizes[v]}` : v] as [string, string, string])} />
          {/* Cỡ tuỳ chỉnh: ô số + đơn vị + thanh kéo (preset chọn ở hàng trên; giá trị clamp() cũ hiện làm gợi ý) */}
          <UnitInput label={`${t.style_fontSize}: ${t.custom}`} value={sizes.includes(get("fontSize")) ? undefined : get("fontSize")} placeholder={inherited("fontSize") ?? "18px"} units={["px", "rem", "em"]} max={96} onChange={(v) => set("fontSize", v)} />
        </>)}
        {row("appearance", t.style_appearance,
          <Select value={appearance} aria-label={t.style_appearance} onChange={(e) => {
            const v = e.target.value;
            commit({ ...style, fontWeight: v.replace("i", "") || undefined, fontStyle: v.endsWith("i") ? "italic" : undefined });
          }}>
            <option value="">{t.default}</option>
            {WEIGHTS.flatMap((w) => [<option key={w} value={w}>{t[`weight_${w}` as keyof EditorLabels]}</option>, <option key={`${w}i`} value={`${w}i`}>{t[`weight_${w}` as keyof EditorLabels]} {t.italicSuffix}</option>])}
          </Select>)}
        {row("lineHeight", t.style_lineHeight, <ValueInput label={t.style_lineHeight} value={get("lineHeight")} inherited={inherited("lineHeight")} check={ok("lineHeight")} placeholder="1.5" onCommit={(v) => set("lineHeight", v == null ? undefined : Number(v))} />)}
        {row("textAlign", t.textAlign, <Seg label={t.textAlign} value={get("textAlign")} onChange={(v) => set("textAlign", v)}
          options={[["left", AlignLeft, t.alignLeft], ["center", AlignCenter, t.alignCenter], ["right", AlignRight, t.alignRight], ["justify", AlignJustify, t.alignJustify]]} />)}
      </Section>
  );
  return (
    <div className="ecx-style-tab">
      {part !== "advanced" && hvId && (
        <label className="ecx-check-row ecx-hover-preview-toggle">
          <input type="checkbox" role="switch" className="ecx-switch" checked={hvUi.previewHoverId === hvId} onChange={(e) => hvUi.setPreviewHover(e.target.checked ? hvId : null)} />
          <span>{lt.hoverPreview}</span>
        </label>
      )}

      {part !== "advanced" && variants && variants.length > 0 && (
        <div className="ecx-style-row">
          <span className="ecx-field-label">{t.blockVariant}</span>
          <div role="radiogroup" aria-label={t.blockVariant} className="ecx-seg is-text">
            {[{ name: "", label: t.variant_default }, ...variants].map((v) => (
              <button key={v.name || "default"} type="button" role="radio" aria-checked={(variant ?? "") === v.name} className={cx("ecx-seg-btn", (variant ?? "") === v.name && "is-active")}
                onClick={() => onVariantChange?.(v.name || null)}>{v.label}</button>
            ))}
          </div>
        </div>
      )}

      {parts && lead}

      {!container && typographySection}

      {show("color", ["color", "textGradient", "link"]) && <Section title={t.style_color} modified={has(["color", "textGradient", "link"]) || !!style.hover?.color} onReset={() => commit({ ...style, color: undefined, textGradient: undefined, link: undefined, hover: style.hover && { ...style.hover, color: undefined } })}>
        {hoverOk && <StateTabs value={colorState} onChange={setColorState} />}
        {hoverOk && colorState === "hover" ? <>
          <ColorInput label={t.style_text} value={style.hover?.color?.text} onChange={(v) => setHover({ color: { ...style.hover?.color, text: v } })} />
          {!groups.has("background") && <ColorInput label={t.style_background} value={style.hover?.color?.background} onChange={(v) => setHover({ color: { ...style.hover?.color, background: v } })} />}
          {container && allow("linkHover") && <ColorInput label={t.style_linkHover} value={style.link?.hover} onChange={(v) => setGroup("link", "hover", v)} />}
        </> : <>
          <ColorInput label={t.style_text} value={style.color?.text} onChange={(v) => setGroup("color", "text", v)} />
          {/* Khối có ô Nền: màu nền / nền chuyển màu sửa ở đó (một chỗ) */}
          {!groups.has("background") && <ColorInput label={t.style_background} value={style.color?.background} onChange={(v) => setGroup("color", "background", v)} />}
          {!groups.has("background") && fxOk && allow("gradient") && <Row label={lt.gradient} onReset={has(["gradient"]) ? () => reset(["gradient"]) : undefined}><GradientField value={style.gradient} onChange={(v) => set("gradient", v)} /></Row>}
          {allow("textGradient") && <Row label={t.style_textGradient} onReset={has(["textGradient"]) ? () => reset(["textGradient"]) : undefined}><GradientField value={style.textGradient} onChange={(v) => set("textGradient", v)} /></Row>}
          {/* Khối chứa: màu liên kết của nội dung bên trong (Đoạn / Tiêu đề có mục Liên kết riêng) */}
          {container && allow("link") && <ColorInput label={t.style_link} value={style.link?.color} onChange={(v) => setGroup("link", "color", v)} />}
          {container && !hoverOk && allow("linkHover") && <ColorInput label={t.style_linkHover} value={style.link?.hover} onChange={(v) => setGroup("link", "hover", v)} />}
        </>}
      </Section>}

      {!parts && lead}

      {show("spacing", SPACING) && <Section title={t.style_spacing} modified={has(SPACING)} onReset={() => reset(SPACING)}>
        {allow("padding") && <SpacingControl kind="padding" device={device} overrides={overridesOf(style.padding, device)} onReset={has(["padding"]) ? () => reset(["padding"]) : undefined} label={t.style_padding} steps={spaces} value={get("padding")} inherited={inherited("padding")} onChange={(v) => set("padding", v)} labels={{ vertical: ct.vertical, horizontal: ct.horizontal, top: ct.sideTop, right: ct.sideRight, bottom: ct.sideBottom, left: ct.sideLeft, link: t.linkSides, unlink: t.unlinkSides }} />}
        {allow("margin") && <SpacingControl kind="margin" device={device} overrides={overridesOf(style.margin, device)} onReset={has(["margin"]) ? () => reset(["margin"]) : undefined} label={t.style_margin} steps={spaces} value={get("margin")} inherited={inherited("margin")} onChange={(v) => set("margin", v)} labels={{ vertical: ct.vertical, horizontal: ct.horizontal, top: ct.sideTop, right: ct.sideRight, bottom: ct.sideBottom, left: ct.sideLeft, link: t.linkSides, unlink: t.unlinkSides }} />}
      </Section>}

      {/* Cấu trúc: kích thước khối (rộng, rộng tối đa, cao tối thiểu, tỉ lệ khung), khe giữa khối con */}
      {inPart("spacing") && allow("structure") && (groups.has("spacing") || has(STRUCTURE)) && <Section title={ct.structure} modified={has(STRUCTURE)} onReset={() => reset(STRUCTURE)} defaultOpen={has(STRUCTURE)}>
        {structure}
        {(["width", "maxWidth", "minHeight", ...(container ? ["gap" as const] : [])] as const).map((k) =>
          row(k, t[`style_${k}`], <ValueInput label={t[`style_${k}`]} value={get(k)} inherited={inherited(k)} check={ok(k)} placeholder={k === "gap" ? "md, 24px" : "100%, 640px, 60vh"} onCommit={(v) => set(k, v)} />))}
        {container && ([["zIndex", -1, 9999], ["grow", 0, 10], ["order", -10, 10]] as const).map(([k, min, max]) =>
          row(k, ct[k], <TextInput type="number" min={min} max={max} step={1} aria-label={ct[k]} value={get(k) ?? ""} placeholder={inherited(k)}
            onChange={(e) => set(k, e.target.value === "" ? undefined : Number(e.target.value))} />))}
        {container && allow("order") && <p className="ecx-field-help">{ct.orderHelp}</p>}
        {fxOk && row("aspectRatio", lt.ratio,
          <Select aria-label={lt.ratio} value={style.aspectRatio ?? ""} onChange={(e) => set("aspectRatio", e.target.value || undefined)}>
            <option value="">—</option>
            {["1/1", "4/3", "3/2", "16/9", "21/9", "3/4", "2/3", "9/16"].map((r) => <option key={r} value={r}>{r.replace("/", ":")}</option>)}
          </Select>)}
      </Section>}

      {inPart("border") && allow("border") && (groups.has("border") || fxOk || has(["border", "radius"]) || !!(style.hover?.border || style.hover?.shadow || style.hover?.lift)) && <Section title={t.style_border} modified={has(["border", "radius", "shadow"]) || !!(style.hover?.border || style.hover?.shadow || style.hover?.lift)}
        onReset={() => commit({ ...style, border: undefined, radius: undefined, shadow: undefined, hover: style.hover && { ...style.hover, border: undefined, shadow: undefined, lift: undefined } })}
        defaultOpen={has(["border", "radius", "shadow"])}>
        {hoverOk && <StateTabs value={borderState} onChange={setBorderState} />}
        {hoverOk && borderState === "hover" ? <>
          <ColorInput label={t.style_borderColor} value={style.hover?.border?.color} onChange={(v) => setHover({ border: v ? { color: v } : undefined })} />
          <Row label={lt.shadow}>{shadowSelect(style.hover?.shadow, (v) => setHover({ shadow: v }), `${lt.hover} ${lt.shadow}`, false)}</Row>
          <Checkbox checked={!!style.hover?.lift} onChange={(e) => setHover({ lift: e.target.checked || undefined })} label={lt.lift} />
        </> : <>
          {(groups.has("border") || has(["border", "radius"])) && <>
            {allow("borderWidth") && <FourInput label={t.style_borderWidth} keys={["top", "right", "bottom", "left"]} keyLabels={{ top: ct.sideTop, right: ct.sideRight, bottom: ct.sideBottom, left: ct.sideLeft }} value={style.border?.width} max={20} units={["px", "em", "rem"]} onChange={(v) => setGroup("border", "width", v)} />}
            {row("borderStyle", t.style_borderStyle, <Seg label={t.style_borderStyle} value={style.border?.style} onChange={(v) => setGroup("border", "style", v)}
              options={[["solid", "—", t.border_solid], ["dashed", "- -", t.border_dashed], ["dotted", "···", t.border_dotted]]} />)}
            {allow("borderColor") && <ColorInput label={t.style_borderColor} value={style.border?.color} onChange={(v) => setGroup("border", "color", v)} />}
            {allow("radius") && <FourInput label={t.style_radius} corners keys={["topLeft", "topRight", "bottomRight", "bottomLeft"]} keyLabels={{ topLeft: ct.cornerTopLeft, topRight: ct.cornerTopRight, bottomRight: ct.cornerBottomRight, bottomLeft: ct.cornerBottomLeft }} value={style.radius} max={60} units={["px", "%", "em", "rem"]} onReset={has(["radius"]) ? () => reset(["radius"]) : undefined} onChange={(v) => set("radius", v)} />}
          </>}
          {fxOk && row("shadow", lt.shadow, shadowSelect(style.shadow, (v) => set("shadow", v), lt.shadow))}
        </>}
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
        <Checkbox checked={!!style.position} onChange={(e) => set("position", e.target.checked ? { type: "sticky" } : undefined)} label={lt.sticky} />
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

      {part === "advanced" && allow("customCss") && <Section title={lt.customCss} modified={!!style.customCss} defaultOpen={!!style.customCss}>
        <CustomCssField value={style.customCss ?? ""} onCommit={(v) => set("customCss", v)} lt={lt as Record<string, string>} />
      </Section>}

      {show("motion", ["motion"]) && <MotionPanel type={type} style={raw} onChange={onChange} />}

      {show("visibility", ["hide"]) && <Section title={t.style_visibility} modified={has(["hide"])} onReset={() => reset(["hide"])} defaultOpen={has(["hide"])}>
        {(["desktop", "tablet", "mobile"] as const).map((d) => (
          <label key={d} className="ek-check"><input type="checkbox" checked={!!style.hide?.includes(d)}
            onChange={(e) => set("hide", e.target.checked ? [...(style.hide ?? []), d] : (style.hide ?? []).filter((x) => x !== d))} /> {t[`hide_${d}`]}</label>
        ))}
      </Section>}
    </div>
  );
}

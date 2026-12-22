import { overridesOf } from "./device-logic";
import { normalizeGradient, normalizeStyle, type BlockLayout, type BlockStyle, type Device } from "@ecomcx/ecomweb-content";
import { AlignCenterVertical, AlignEndVertical, AlignStartVertical, ArrowDown, ArrowRight, Columns3, LayoutGrid, Rows3, Square, StretchVertical, AlignHorizontalSpaceBetween, AlignHorizontalJustifyCenter, AlignHorizontalJustifyEnd, AlignHorizontalJustifyStart } from "lucide-react";
import { useState } from "react";
import { useEditor } from "../context";
import { useMsgs } from "../i18n";
import { Row, Section, Seg, cx } from "./style-controls";
import { Checkbox, Select, TextInput } from "../../kit";

/**
 * Bố cục, nền chuyển màu, bóng, tỉ lệ, ghim và hover (@ecomcx/ecomweb-content 1.15) — phần thêm của tab Kiểu dáng.
 * Giá trị theo khổ (hướng, căn, số cột) sửa theo khổ đang chọn ở bảng Kiểu dáng (`device`).
 */
/** Khối chứa (có khối con) mới có mục Bố cục. */
export const CONTAINERS = new Set(["group", "cover", "blockquote", "details", "query", "postTemplate"]);

type Kind = "flow" | "row" | "stack" | "grid";
export const layoutKind = (l?: BlockLayout): Kind => (!l ? "flow" : l.type === "grid" ? "grid" : l.direction?.base === "column" ? "stack" : "row");
export function layoutFor(kind: Kind, prev?: BlockLayout): BlockLayout | undefined {
  if (kind === "flow") return undefined;
  if (kind === "grid") return { type: "grid", columns: prev?.type === "grid" && prev.columns ? prev.columns : { base: 3 }, ...(prev?.justify ? { justify: prev.justify } : {}) };
  return { type: "flex", direction: { base: kind === "stack" ? "column" : "row" }, ...(prev?.justify ? { justify: prev.justify } : {}), ...(prev?.align ? { align: prev.align } : {}) };
}

/** Nền chuyển màu: preset của theme hoặc hai màu + góc (dùng ở mục Hiệu ứng và ô Nền). */
export function GradientField({ value, onChange }: { value?: string; onChange(g: string | undefined): void }) {
  const { host } = useEditor();
  const t = useMsgs("layout");
  const gradPresets = Object.keys(host.presets?.gradients ?? {});
  const g = value && !gradPresets.includes(value) ? /^linear-gradient\((\d{1,3})deg, (#[0-9a-f]{3,8}) 0%, (#[0-9a-f]{3,8}) 100%\)$/i.exec(value) : null;
  const [angle, setAngle] = useState(g ? Number(g[1]) : 135);
  const [c1, setC1] = useState(g?.[2] ?? "#1a597b");
  const [c2, setC2] = useState(g?.[3] ?? "#f26251");
  const applyCustom = (a = angle, x = c1, y = c2) => onChange(normalizeGradient(`linear-gradient(${a}deg, ${x} 0%, ${y} 100%)`));
  return (
    <>
      <div className="ecx-chip-row">
        <button type="button" className={cx("ek-chip", !value && "is-active")} onClick={() => onChange(undefined)}>{t.none}</button>
        {gradPresets.map((name) => (
          <button key={name} type="button" className={cx("ek-chip ecx-chip-swatch", value === name && "is-active")} title={name} aria-label={name}
            style={{ background: host.presets!.gradients![name] }} onClick={() => onChange(name)} />
        ))}
        <button type="button" className={cx("ek-chip ecx-chip-swatch", g && "is-active")} title={t.custom}
          style={{ background: `linear-gradient(${angle}deg, ${c1}, ${c2})` }} onClick={() => applyCustom()} />
      </div>
      {g && (
        <div className="ecx-gradient-edit">
          <label>{t.from} <input type="color" value={c1} onChange={(e) => { setC1(e.target.value); applyCustom(angle, e.target.value, c2); }} /></label>
          <label>{t.to} <input type="color" value={c2} onChange={(e) => { setC2(e.target.value); applyCustom(angle, c1, e.target.value); }} /></label>
          <label>{t.angle} <input type="range" min={0} max={360} step={15} value={angle} onChange={(e) => { setAngle(Number(e.target.value)); applyCustom(Number(e.target.value)); }} aria-label={t.angle} /> {angle}°</label>
        </div>
      )}
    </>
  );
}

/** Mục Bố cục của khối chứa (tab Cài đặt): nhóm / hàng ngang / xếp dọc / lưới, hướng, căn, số cột — theo khổ đang chọn. */
export function LayoutSection({ type, style: raw, onChange, device }: { type: string; style: unknown; onChange(style: BlockStyle | null): void; device: Device }) {
  const t = useMsgs("layout");
  const style: BlockStyle = normalizeStyle(raw) ?? {};
  const set = (patch: Partial<BlockStyle>) => {
    const next = { ...style, ...patch } as Record<string, unknown>;
    for (const k of Object.keys(next)) if (next[k] === undefined) delete next[k];
    onChange(normalizeStyle(next) ?? null);
  };
  const l = style.layout;
  const kind = layoutKind(l);
  const setLayout = (patch: Partial<BlockLayout>) => { if (l) set({ layout: { ...l, ...patch } }); };
  /** Giá trị theo khổ đang chọn. */
  const resp = <T,>(v: Partial<Record<Device, T>> | undefined, x: T | undefined) => {
    const next = { ...(v ?? {}) } as Record<string, T>;
    if (x === undefined) delete next[device]; else next[device] = x;
    return Object.keys(next).length ? next : undefined;
  };

  if (!CONTAINERS.has(type)) return null;
  return (
        <Section title={t.layout} defaultOpen={l ? true : undefined}>
          <Row k="layout.type" label={t.type}>
            <Seg<Kind> label={t.type} value={kind} onChange={(k) => set({ layout: layoutFor(k ?? "flow", l) })}
              options={[["flow", Square, t.flow], ["row", Columns3, t.row], ["stack", Rows3, t.stack], ["grid", LayoutGrid, t.grid]]} />
          </Row>
          {l?.type === "flex" && <>
            <Row k="layout.direction" label={t.direction} device={device} overrides={overridesOf(l.direction, device)}>
              <Seg label={t.direction} value={l.direction?.[device] ?? (device === "base" ? "row" : undefined)} onChange={(v) => setLayout({ direction: resp(l.direction, v) as BlockLayout["direction"] })}
                options={[["row", ArrowRight, t.row], ["column", ArrowDown, t.stack]]} />
            </Row>
            <Checkbox data-ecx-key="layout.wrap" checked={l.wrap !== false} onChange={(e) => setLayout({ wrap: e.target.checked ? undefined : false })} label={t.wrap} />
          </>}
          {l && (
            <Row k="layout.justify" label={t.justify} device={device} overrides={overridesOf(l.justify, device)}>
              <Seg label={t.justify} value={l.justify?.[device]} onChange={(v) => setLayout({ justify: resp(l.justify, v) as BlockLayout["justify"] })}
                options={[["start", AlignHorizontalJustifyStart, t.start], ["center", AlignHorizontalJustifyCenter, t.center], ["end", AlignHorizontalJustifyEnd, t.end], ["between", AlignHorizontalSpaceBetween, t.between]]} />
            </Row>
          )}
          {l && (
            <Row k="layout.align" label={t.align} device={device} overrides={overridesOf(l.align, device)}>
              <Seg label={t.align} value={l.align?.[device]} onChange={(v) => setLayout({ align: resp(l.align, v) as BlockLayout["align"] })}
                options={[["start", AlignStartVertical, t.start], ["center", AlignCenterVertical, t.center], ["end", AlignEndVertical, t.end], ["stretch", StretchVertical, t.stretch]]} />
            </Row>
          )}
          {l?.type === "grid" && <>
            <Row k="layout.columns" label={t.columns} device={device} overrides={overridesOf(l.columns, device)}>
              <Select aria-label={t.columns} value={l.columns?.[device] ?? ""} onChange={(e) => setLayout({ columns: resp(l.columns, e.target.value ? Number(e.target.value) : undefined) })}>
                <option value="">{device === "base" ? t.auto : "—"}</option>
                {Array.from({ length: 12 }, (_, i) => <option key={i + 1} value={i + 1}>{i + 1}</option>)}
              </Select>
            </Row>
            {!l.columns?.base && (
              <Row k="layout.minColumnWidth" label={t.minWidth}>
                <TextInput aria-label={t.minWidth} placeholder="12rem" defaultValue={l.minColumnWidth ?? ""} onBlur={(e) => setLayout({ minColumnWidth: e.target.value.trim() || undefined })} />
              </Row>
            )}
          </>}
        </Section>
  );
}

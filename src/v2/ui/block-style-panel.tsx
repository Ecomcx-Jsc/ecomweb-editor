import { coreControlsFor, optionValue, type ControlSpec, type Device } from "@ecomcx/ecomweb-content";
import { useState } from "react";
import { labelsLegacy } from "../../shared/labels";
import { useEditor } from "../context";
import { useMsgs } from "../i18n";
import { ColorInput } from "./color-field";
import { Row, Section, Tabs } from "./style-controls";
import { UnitInput } from "./unit-controls";
import { overridesOf } from "./device-logic";
import { Select } from "../../kit";
import { useHidden } from "./one-home-context";
import { hintOf } from "./attr-hints";
import { PANEL_ORDER, inOrder } from "./panel-order";

type State = "normal" | "hover" | "active";
/** Ô rời mà phần (attrs.parts) chưa thay được — luôn hiện ở khối đã chia phần. */
const KEEP = new Set(["imageFit", "imageOpacity", "imageFilter", "imageHoverEffect", "imageHoverOpacity", "imageHoverFilter", "iconListGap", "iconListColumnGap", "iconListIconGap", "iconListDivider", "tabsGap", "accGap", "buttonSize", "buttonWidth", "buttonIconColor", "buttonIconHoverColor", "buttonIconSize", "progressHeight", "iconBoxImageWidth", "tabsTitleWidth", "tabsPanelMinHeight", "searchPlaceholderColor", "searchMaxWidth", "galleryGap"]);

/**
 * Mục Kiểu dáng riêng của khối lõi (như tab Style của từng widget Elementor: Danh sách › khoảng cách, đường kẻ; Icon › màu, cỡ…).
 * Ô khai ở @ecomcx/ecomweb-content core-controls → website và khung soạn sinh cùng CSS (controlsCss). Ô `responsive` sửa theo khổ
 * đang chọn ở đầu tab; ô có `state` nằm trong thẻ Rê chuột / Đang mở của mục.
 */
/** `legacyOnly`: khối đã chia phần (attrs.parts) — chỉ hiện mục ô rời đã có giá trị (nội dung cũ), để sửa / xoá. */
/** `tab="settings"`: chỉ các ô khai `tab: "settings"` (bố cục / cách hiển thị) — hiện ở tab Cài đặt; mặc định là các ô còn lại (tab Kiểu dáng). */
export function BlockStyleSections({ type, attrs, setAttrs, device, legacyOnly, tab = "style" }: { type: string; attrs: Record<string, any>; setAttrs(a: Record<string, unknown>): void; device: Device; legacyOnly?: boolean; tab?: "style" | "settings" }) {
  const t = useMsgs("blockStyle");
  const hidden = useHidden();
  const sections = new Map<string, Array<[string, ControlSpec]>>();
  for (const [name, spec] of Object.entries(coreControlsFor(type))) {
    if (name === "tabsAlign" || hidden(`attr:${name}`)) continue; // tabsAlign sửa ở tab Cài đặt
    if ((spec.tab ?? "style") !== tab) continue;
    const when = hintOf(type, name).when; // ô phụ thuộc (màu / cỡ biểu tượng…) chỉ hiện khi có thứ nó chỉnh
    if (when && !when(attrs)) continue;
    const k = spec.section ?? "text";
    sections.set(k, [...(sections.get(k) ?? []), [name, spec]]);
  }
  const reduced = new Set<string>(); // mục chỉ còn ô phần chưa thay: tên "… · tuỳ chọn khác" để khỏi trùng tên phần
  sections.delete("columns"); // khe cột / khe hàng / hướng xếp: đã có ở tab Cài đặt (ColumnsInspector)
  if (legacyOnly) for (const [k, list] of sections) {
    if (list.some(([n]) => attrs[n] !== undefined)) continue;
    const keep = list.filter(([n]) => KEEP.has(n));
    if (keep.length) { sections.set(k, keep); if (keep.length < list.length) reduced.add(k); } else sections.delete(k);
  }
  if (!sections.size) return null;
  const order = PANEL_ORDER[type] ?? {};
  return <>{[...sections].map(([key, list]) => <ControlSection key={key} open={order.folded?.includes(key) ? list.some(([n]) => attrs[n] !== undefined) : order.opened?.includes(key) ? true : undefined} title={`${(t.section as Record<string, string>)[key] ?? key}${reduced.has(key) ? ` · ${t.more}` : ""}`} list={inOrder(list, ([n]) => n, order.controls)} attrs={attrs} setAttrs={setAttrs} device={device} />)}</>;
}

function ControlSection({ title, list, attrs, setAttrs, device, open }: { open?: boolean; title: string; list: Array<[string, ControlSpec]>; attrs: Record<string, any>; setAttrs(a: Record<string, unknown>): void; device: Device }) {
  const t = useMsgs("blockStyle");
  const states = [...new Set(list.map(([, s]) => s.state ?? "normal"))] as State[];
  const [state, setState] = useState<State>("normal");
  const modified = list.some(([k]) => attrs[k] !== undefined);
  const shown = list.filter(([, s]) => (s.state ?? "normal") === state);
  return (
    <Section title={title} defaultOpen={open} modified={modified} onReset={() => setAttrs(Object.fromEntries(list.map(([k]) => [k, undefined])))}>
      <Tabs<State> show={states.length > 1} className="ecx-seg is-text ecx-state-tabs" tabs={(["normal", "hover", "active"] as const).filter((s) => states.includes(s)).map((s) => [s, t[s]] as [State, string])} value={state} onChange={setState}>
        {shown.map(([name, spec]) => <ControlField key={name} name={name} spec={spec} value={attrs[name]} device={device} onChange={(v) => setAttrs({ [name]: v })} />)}
      </Tabs>
    </Section>
  );
}

/** Một ô: giá trị theo khổ (`responsive`) lưu `{ base, tablet, mobile }`, khổ chưa đặt hiện giá trị kế thừa làm gợi ý. */
function ControlField({ name, spec, value, device, onChange }: { name: string; spec: ControlSpec; value: unknown; device: Device; onChange(v: unknown): void }) {
  const t = useMsgs("blockStyle");
  const lang = useEditor().labels.lang;
  const label = (t.attr as Record<string, string>)[name] ?? name;
  const map = spec.responsive ? (value && typeof value === "object" ? value as Record<string, unknown> : value === undefined ? {} : { base: value }) : null;
  const v = map ? map[device] : value;
  const inherited = map && device !== "base" && v === undefined ? (device === "mobile" ? map.tablet ?? map.base : map.base) : undefined;
  const set = (x: unknown) => {
    if (!map) return onChange(x === "" ? undefined : x);
    const next = { ...map };
    if (x === undefined || x === "") delete next[device]; else next[device] = x;
    const keys = Object.keys(next);
    onChange(!keys.length ? undefined : keys.length === 1 && keys[0] === "base" ? next.base : next);
  };
  const dev = spec.responsive ? device : undefined;
  const overrides = dev ? overridesOf(value, device) : undefined;
  if (spec.type === "color") return <div data-ecx-key={name}><ColorInput label={label} overrides={overrides} value={typeof v === "string" ? v : undefined} onChange={set} /></div>;
  if (spec.type === "length") return <Row k={name} label={label} device={dev} overrides={overrides}><UnitInput label={label} value={typeof v === "string" ? v : undefined} placeholder={typeof inherited === "string" ? inherited : undefined} units={["px", "rem", "em", "%"]} onChange={set} /></Row>;
  if (spec.type === "number") return (
    <Row k={name} label={`${label}${typeof v === "number" ? `: ${v}` : ""}`} device={dev} overrides={overrides}>
      <input type="range" className="ecx-range" min={spec.min} max={spec.max} step={spec.step ?? 1} value={typeof v === "number" ? v : spec.max ?? 1} aria-label={label}
        onChange={(e) => set(Number(e.target.value) === spec.max ? undefined : Number(e.target.value))} />
    </Row>
  );
  const opts = t.opt as Record<string, string>;
  return (
    <Row k={name} label={label} device={dev} overrides={overrides}>
      <Select aria-label={label} value={typeof v === "string" ? v : ""} onChange={(e) => set(e.target.value || undefined)}>
        <option value="">{typeof inherited === "string" ? `↳ ${opts[inherited] ?? inherited}` : labelsLegacy(lang).default}</option>
        {spec.options?.map((o) => { const x = optionValue(o); return <option key={x} value={x}>{opts[x] ?? x}</option>; })}
      </Select>
    </Row>
  );
}

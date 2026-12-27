import { applyDelta } from "../core/delta";
import type { Device } from "@ecomcx/ecomweb-content";
import { slideTabs } from "./sliding-tabs";
import { DateTimeField } from "./date-time-field";
import { VariationGrid } from "../canvas/variation-picker";
import { styleLayouts } from "../core/registry";
import { CONTAINER_TAGS, CORE_BLOCK_STYLES, controlValue, optionValue } from "@ecomcx/ecomweb-content";
import { Blocks, Info, LayoutPanelTop, Paintbrush, SlidersHorizontal } from "lucide-react";
import { useDeferredValue, useId, useRef, useState, useSyncExternalStore } from "react";
import { blockPanelsFor, onBlockPanelsChange, type BlockPanel } from "../../shared/panel-store";
import { useEditor, useEditorState, useUiTick } from "../context";
import type { BNode } from "../core/model";
import { AiKey, AttrForm, Field, attrName, cx } from "./attr-form";
import { BindingsPanel, CORE_BINDABLE } from "./bindings";
import { OverrideKeySection, PatternOverridesSection } from "./pattern-overrides";
import { CustomCssSection, StyleTab } from "./style-tab";
import { LayoutSection } from "./layout-panel";
import { GroupWidthSection } from "./group-width";
import { DividerSection } from "./divider-panel";
import { Row, Section, SectionGroup } from "./style-controls";
import { BackgroundControl } from "./background-panel";
import { BlockStyleSections } from "./block-style-panel";
import { PartsSections } from "./parts-panel";
import { PresetBar } from "./preset-bar";
import { blockControls } from "../../shared/panel-store";
import { controlFilter, styleGroups } from "./style-supports";
import { ColorInput } from "./color-field";
import { UnitInput } from "./unit-controls";
import { useMsgs } from "../i18n";
import { changedKeys, commitAttrs, hiddenLocs, projectAttrs } from "./one-home";
import { HiddenLocs } from "./one-home-context";
import { DeviceBar } from "./device-bar";
import { PANEL_ORDER } from "./panel-order";
import { Checkbox, Select, TextInput, Textarea } from "../../kit";

// Nền của Nhóm / Cột nằm ở tab Kiểu dáng như bộ khối lớn; ảnh bìa: nền là nội dung chính nên ở Cài đặt
const BG_IN_SETTINGS = new Set(["cover"]);
/** Khối chứa đổi được thẻ HTML (attrs.tagName). */
const TAGGED = new Set(["group", "column", "columns"]);
const BG_FIRST = new Set(["column", "columns", "row", "stack", "grid", "group"]);

/**
 * Bảng cài đặt của khối đang chọn (như Elementor): thẻ khối, tab Cài đặt (nội dung: form + phần riêng của khối), tab Kiểu dáng
 * (mục riêng của khối từ core-controls + ô Nền + chữ / màu) và tab Nâng cao (khoảng cách, viền, hiệu ứng, chuyển động, ẩn hiện, neo / class).
 */
export function Inspector({ blockStyles }: { blockStyles?: Record<string, Array<{ name: string; label: string }>> }) {
  const { store, registry, labels, ui, host } = useEditor();
  useUiTick();
  const t = useMsgs("controls");
  const tb = useMsgs("blocks") as unknown as Record<string, string>;
  // Chọn khối: canvas đổi ngay, Inspector dựng lại ở lượt sau (chia nhỏ, không chặn khung hình của cú bấm — Safari)
  const sel = useDeferredValue(useEditorState((s) => s.selection));
  useEditorState((s) => s.revision);
  const [tab, setTab] = useState<"settings" | "style" | "advanced">("settings");
  // AI chỉnh thuộc tính: mở đúng tab (plan 72)
  const tabReq = ui.tabRequest;
  const seenReq = useRef(0);
  if (tabReq && tabReq.n !== seenReq.current) { seenReq.current = tabReq.n; if (tabReq.tab !== tab) setTab(tabReq.tab); }
  const uid = useId();
  // Khổ dùng chung với khung soạn: chọn "Điện thoại" ở đây thì khung soạn cũng thu về khổ điện thoại
  const device: Device = ui.device === "desktop" ? "base" : ui.device;
  const setDevice = (d: Device) => ui.setDevice(d === "base" ? "desktop" : d);
  const ids = sel.ids.length ? sel.ids : sel.editing ? [sel.editing] : [];
  const nodes = ids.map((id) => store.block(id)).filter(Boolean) as BNode[];
  if (!nodes.length) return <div className="ecx-inspector is-empty"><p className="ecx-muted">{labels.noSelection}</p></div>;
  const first = nodes[0];
  const type = registry.get(first.type);
  // Nơi dùng ẩn bớt ô (host.controls.hide / supports.hideControls)
  const allowCtl = controlFilter(host.controls?.hide, type);
  // Ô thường và ô tiêu đề là một loại khi chỉnh cả hàng / cột
  const kindOf = (n: BNode) => (n.type === "tableHeader" ? "tableCell" : n.type);
  const same = nodes.every((n) => kindOf(n) === kindOf(first));
  const manyCells = nodes.length > 1 && same && kindOf(first) === "tableCell";
  const Icon = type?.icon ?? Blocks;
  const disabled = store.modeOf(first.id) === "disabled";
  // Bảng nhìn khối qua bản chiếu "mỗi thứ một ô" (ui/one-home): ghi vào nơi chính, gỡ nơi cũ
  const view = projectAttrs(first.type, first.attrs);
  const setAttrs = (a: Record<string, unknown>) => store.batch(() => {
    for (const id of ids) {
      const node = store.block(id);
      if (!node) continue;
      const own = projectAttrs(node.type, node.attrs);
      // Nhiều khối: chỉ ghi phần vừa đổi vào từng khối, không chép cả kiểu của khối đầu lên các khối khác
      const mine = nodes.length > 1 && "style" in a ? { ...a, style: applyDelta(own.style, view.style, a.style) } : a;
      const patch = changedKeys(node.attrs, commitAttrs(node.type, node.attrs, own, mine));
      if (Object.keys(patch).length) store.setAttrs([id], patch);
    }
  });
  const rawSetAttrs = (a: Record<string, unknown>) => store.setAttrs(ids, a);
  const single = same && nodes.length === 1;
  // Phần thay hẳn Kiểu chữ / Màu chung (khối ghép) — khối chỉ có phần phụ (tiêu đề: chữ tô sáng, liên kết) vẫn giữ mục chung
  const hasParts = single && blockControls().some((c) => c.partsOnly && c.parts && (c.blocks === "*" || c.blocks.includes(first.type)));
  const Custom = single ? type?.inspector : undefined;
  const styled = type?.supports?.style !== false && !store.isContentOnly(first.id);
  // Nhiều ô của bảng không có gì ở tab Cài đặt: vào thẳng Kiểu dáng
  const shownTab = tab === "style" && !styled ? "settings" : tab === "settings" && manyCells && styled ? "style" : tab;
  const bindable = type?.bindable ?? (CORE_BINDABLE[first.type] as string[] | undefined);
  const variants = [...(CORE_BLOCK_STYLES[first.type] ?? []).map((name) => ({ name, label: (t.blockStyle as Record<string, string>)[name] ?? name })), ...(blockStyles?.[first.type] ?? [])];
  return (
    <div className="ecx-inspector" data-ecx-block={first.id}>
      <div className="ecx-block-card">
        <Icon className="ecx-icon ecx-card-icon" />
        <strong>{nodes.length > 1 ? `${nodes.length} ${same && type?.title ? type.title.toLowerCase() : labels.blocks}` : (typeof first.attrs.customName === "string" && first.attrs.customName) || (type?.titleOf?.(first.attrs) ?? type?.title ?? first.type)}</strong>
        {/* Mô tả khối: nút ⓘ (rê / bấm) thay cho 2–3 dòng chữ chiếm chỗ đầu bảng */}
        {type?.description && nodes.length === 1 && <span className="ecx-card-info" tabIndex={0} role="note" aria-label={type.description} title={type.description}><Info className="ecx-icon" /><span className="ecx-card-tip">{type.description}</span></span>}
      </div>
      {single && styled && !disabled && <PresetBar block={first} setAttrs={rawSetAttrs} />}
      {disabled ? <p className="ecx-muted">{labels.readOnly}</p> : (
        <>
          <div ref={slideTabs} className="ecx-tabs" role="tablist">
            {!manyCells && <button type="button" role="tab" id={`${uid}-t-${"settings"}`} aria-controls={`${uid}-p`} tabIndex={shownTab === "settings" ? 0 : -1} aria-selected={shownTab === "settings"} className={cx(shownTab === "settings" && "is-active")} onClick={() => setTab("settings")}><LayoutPanelTop className="ecx-icon" />{labels.settings}</button>}
            {styled && <button type="button" role="tab" id={`${uid}-t-${"style"}`} aria-controls={`${uid}-p`} tabIndex={shownTab === "style" ? 0 : -1} aria-selected={shownTab === "style"} className={cx(shownTab === "style" && "is-active")} onClick={() => setTab("style")}><Paintbrush className="ecx-icon" />{t.styles}</button>}
            {(styled || nodes.length === 1) && <button type="button" role="tab" id={`${uid}-t-${"advanced"}`} aria-controls={`${uid}-p`} tabIndex={shownTab === "advanced" ? 0 : -1} aria-selected={shownTab === "advanced"} className={cx(shownTab === "advanced" && "is-active")} onClick={() => setTab("advanced")}><SlidersHorizontal className="ecx-icon" />{t.advanced}</button>}
          </div>
          {(styled || tab === "settings") && <DeviceBar />}
          {tab === "settings" && device !== "base" && <p className="ecx-shared-note">{t.sharedAllDevicesNote}</p>}
          <HiddenLocs.Provider value={same ? hiddenLocs(first.type) : new Set<string>()}>
          <SectionGroup key={`${first.id}:${tab}`}>
          {shownTab === "settings" ? (
            <div className="ecx-panel" role="tabpanel" id={`${uid}-p`} aria-labelledby={`${uid}-t-${shownTab}`}>
              {single && first.type === "group" && <GroupWidthSection attrs={view} setAttrs={setAttrs} />}
              {single && styleLayouts(type).length > 0 && !disabled && (type!.layoutsWhen?.(view) ?? true) && <div className="ecx-layout-section"><span className="ecx-field-label">{tb.layoutLabel}</span><VariationGrid type={type!} attrs={view} onPick={(v) => setAttrs(v.attrs)} /></div>}
              {same && type && <AttrForm type={type} attrs={view} onChange={setAttrs} />}
              {single && styled && <BlockStyleSections tab="settings" type={first.type} attrs={view} setAttrs={setAttrs} device={device} />}
              {styled && single && BG_IN_SETTINGS.has(first.type) && <BackgroundControl key={first.id} type={first.type} attrs={view} setAttrs={setAttrs} device={device} />}
              {styled && single && <LayoutSection type={first.type} style={view.style} onChange={(st) => setAttrs({ style: st ?? undefined })} device={device} />}
              {Custom && <Custom block={first} attrs={view} setAttrs={setAttrs} blockProps={null as never} selected editable labels={labels} />}
              {single && first.type === "syncedPattern" && <PatternOverridesSection block={first} setAttrs={setAttrs} />}
              {same && nodes.length === 1 && <PluginPanels type={first.type} attrs={view} setAttrs={setAttrs} />}
              {nodes.length === 1 && bindable?.length && <BindingsPanel block={first} bindable={bindable} onChange={(b) => setAttrs({ bindings: b })} />}
            </div>
          ) : shownTab === "style" ? (
            <div className="ecx-panel" role="tabpanel" id={`${uid}-p`} aria-labelledby={`${uid}-t-${shownTab}`}>
              {/* Khối chứa: Nền là mục đầu của tab Kiểu dáng (như bộ khối lớn) */}
              {single && BG_FIRST.has(first.type) && <BackgroundControl key={first.id} type={first.type} attrs={view} setAttrs={setAttrs} device={device} />}
              <StyleTab type={first.type} style={view.style} onChange={(st) => setAttrs({ style: st ?? undefined })} device={device} onDeviceChange={setDevice} part="style"
                variants={variants.length ? variants : undefined} variant={(view.blockStyle as string) ?? null} onVariantChange={(v) => setAttrs({ blockStyle: v ?? undefined })}
                parts={hasParts}
                lead={single && <>
                  {(() => {
                    // Thứ tự phần / mục riêng của khối theo panel-order (bảng: màu của cả bảng đứng trước từng loại ô)
                    const parts = <PartsSections key="parts" blockId={first.id} type={first.type} attrs={view} setAttrs={setAttrs} device={device} />;
                    const own = <BlockStyleSections key="own" type={first.type} attrs={view} setAttrs={setAttrs} device={device} legacyOnly={hasParts} />;
                    return PANEL_ORDER[first.type]?.blockFirst ? [own, parts] : [parts, own];
                  })()}
                  {!BG_IN_SETTINGS.has(first.type) && !BG_FIRST.has(first.type) && (styleGroups(first.type, type).has("background") || !!(view.style as { background?: unknown } | undefined)?.background) && <BackgroundControl key={first.id} type={first.type} attrs={view} setAttrs={setAttrs} device={device} />}
                </>} />
              {!single && same && styleGroups(first.type, type).has("background") && <BackgroundControl key={`m${ids.join()}`} type={first.type} attrs={view} setAttrs={setAttrs} device={device} />}
              {/* Đường chia ít dùng: đứng sau màu và viền */}
              {single && (first.type === "group" || first.type === "columns") && <DividerSection key={`d${first.id}`} attrs={view} setAttrs={setAttrs} />}
              {single && <PluginPanels type={first.type} attrs={view} setAttrs={setAttrs} tab="style" />}
            </div>
          ) : (
            <div className="ecx-panel" role="tabpanel" id={`${uid}-p`} aria-labelledby={`${uid}-t-${shownTab}`}>
              {styled && <StyleTab type={first.type} style={view.style} onChange={(st) => setAttrs({ style: st ?? undefined })} device={device} onDeviceChange={setDevice} part="advanced" />}
              {single && <OverrideKeySection block={first} setAttrs={setAttrs} />}
              {nodes.length === 1 && <PluginPanels type={first.type} attrs={view} setAttrs={setAttrs} tab="advanced" />}
              {/* Ô kỹ thuật đứng cuối thẻ: thẻ khác, tên trong mục lục, đánh dấu liên kết, liên kết neo, lớp CSS, CSS riêng */}
              {same && type && <Section title={t.advanced} defaultOpen>
                <AttrForm type={type} attrs={view} onChange={setAttrs} technical />
                {single && styled && TAGGED.has(first.type) && (
                  <Row k="tagName" label={t.htmlTag} onReset={view.tagName ? () => setAttrs({ tagName: undefined }) : undefined}>
                    <Select aria-label={t.htmlTag} value={String(view.tagName ?? "div")} onChange={(e) => setAttrs({ tagName: e.target.value === "div" ? undefined : e.target.value })}>
                      {CONTAINER_TAGS.map((x) => <option key={x} value={x}>{x}</option>)}
                    </Select>
                  </Row>
                )}
                {nodes.length === 1 && allowCtl("advanced") && allowCtl("anchor") && <Field data-ecx-key="anchor" label={attrName("anchor", labels.lang) ?? "anchor"}><TextInput value={String(view.anchor ?? "")} onChange={(e) => setAttrs({ anchor: e.target.value.replace(/[^\w-]/g, "") || undefined })} /></Field>}
                {nodes.length === 1 && allowCtl("advanced") && allowCtl("className") && <Field data-ecx-key="className" label={attrName("className", labels.lang) ?? "className"}><TextInput value={String(view.className ?? "")} onChange={(e) => setAttrs({ className: e.target.value || undefined })} /></Field>}
              </Section>}
              {single && styled && <CustomCssSection type={first.type} style={view.style} onChange={(st) => setAttrs({ style: st ?? undefined })} />}
            </div>
          )}
          </SectionGroup>
          </HiddenLocs.Provider>
        </>
      )}
    </div>
  );
}

/** Panel của plugin (registerBlockPanel) cho loại khối đang chọn. */
function PluginPanels({ type, attrs, setAttrs, tab = "block" }: { type: string; attrs: Record<string, any>; setAttrs(a: Record<string, unknown>): void; tab?: "block" | "style" | "advanced" }) {
  const { host } = useEditor();
  useSyncExternalStore(onBlockPanelsChange, () => blockPanelsFor(type, tab).length, () => 0);
  const panels = blockPanelsFor(type, tab);
  if (!panels.length) return null;
  return (
    <>
      {panels.map((p) => (
        <Section key={p.id} title={host.translate ? host.translate(p.title) : p.title} defaultOpen={false}>
          {p.component ? <p.component type={type} attrs={attrs} setAttrs={setAttrs} /> : <ControlFields panel={p} attrs={attrs} setAttrs={setAttrs} />}
        </Section>
      ))}
    </>
  );
}

/** Ô tự vẽ cho thuộc tính khai `type` của panel không có component riêng. */
function ControlFields({ panel, attrs, setAttrs }: { panel: BlockPanel; attrs: Record<string, any>; setAttrs(a: Record<string, unknown>): void }) {
  const { host } = useEditor();
  const tr = (s?: string) => (s && host.translate ? host.translate(s) : s);
  return (
    <>
      {Object.entries(panel.attributes ?? {}).map(([name, spec]) => {
        if (!("type" in spec)) return null;
        return <AiKey key={name} name={name}>{one(name, spec)}</AiKey>;
      })}
    </>
  );
  function one(name: string, spec: Extract<NonNullable<BlockPanel["attributes"]>[string], { type: string }>) {
        const label = tr(spec.label) ?? name;
        const v = attrs[name];
        const set = (x: unknown) => setAttrs({ [name]: x === "" ? undefined : x });
        if (spec.type === "color") return <ColorInput key={name} label={label} value={v} onChange={set} />;
        if (spec.type === "length") return <UnitInput key={name} label={label} value={v} onChange={set} />;
        if (spec.type === "enum") return (
          <Field key={name} label={label}>
            <Select value={v ?? ""} onChange={(e) => set(e.target.value)}>
              <option value="">—</option>
              {spec.options?.map((o) => { const val = optionValue(o); return <option key={val} value={val}>{(typeof o === "object" && tr(o.label)) || val}</option>; })}
            </Select>
          </Field>
        );
        // Kiểu chỉ có ô (content 1.23): giá trị không hợp lệ (controlValue) được báo, vẫn giữ để người soạn sửa
        const invalid = v !== undefined && v !== "" && controlValue(spec, v) === undefined;
        if (spec.type === "boolean") return (
          <Checkbox key={name} data-ecx-key={name} checked={v === true} onChange={(e) => set(e.target.checked || undefined)} label={label} />
        );
        if (spec.type === "string" || spec.type === "url" || spec.type === "textarea" || spec.type === "datetime") return (
          <Field key={name} label={label}>
            {spec.type === "textarea"
              ? <Textarea rows={4} maxLength={spec.maxLength ?? 5000} value={typeof v === "string" ? v : ""} aria-invalid={invalid || undefined} onChange={(e) => set(e.target.value)} />
              : spec.type === "datetime"
                ? <DateTimeField label={label} value={v} invalid={invalid} onChange={set} />
                : <TextInput type={spec.type === "url" ? "url" : "text"} maxLength={spec.type === "string" ? spec.maxLength ?? 200 : 2048} value={typeof v === "string" ? v : ""} aria-invalid={invalid || undefined} onChange={(e) => set(e.target.value)} />}
          </Field>
        );
        return (
          <Field key={name} label={label}>
            <TextInput type="number" min={spec.min} max={spec.max} value={v ?? ""} onChange={(e) => set(e.target.value === "" ? undefined : Number(e.target.value))} />
          </Field>
        );
  }
}

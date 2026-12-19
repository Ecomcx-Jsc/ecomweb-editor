import { Database, Unlink } from "lucide-react";
import { useSyncExternalStore } from "react";
import { useEditor } from "../context";
import { useMsgs } from "../i18n";
import { bindingSources, bindingsOf, subscribeBindingSources, type Binding, type BindingKind, type EditorBindingSource } from "../core/bindings";
import type { BNode } from "../core/model";
import { Checkbox, Select, TextInput } from "../../kit";
// Xem trước giá trị gắn dữ liệu ở tầng text (ô chữ dùng); xuất lại cho ai đang lấy từ đây
export { BoundText, useBindingPreview } from "../text/bound-text";

export { CORE_BINDABLE, registerBindingSource, unregisterBindingSource, bindingSources, type Binding, type EditorBindingSource } from "../core/bindings";

/** Loại giá trị mà mỗi thuộc tính nhận — để chỉ gợi ý nguồn hợp loại (ô ảnh không nhận tiêu đề bài, ô liên kết không nhận ngày…). */
const ATTR_ACCEPTS = (attr: string): BindingKind[] => attr === "src" || attr === "poster" ? ["image"] : attr === "href" ? ["link"] : attr === "target" ? ["date"] : ["text", "date"];
const fieldsFor = (src: EditorBindingSource | undefined, attr: string) => src?.fields?.filter((f) => !f.kind || ATTR_ACCEPTS(attr).includes(f.kind));


/** Mục "Gắn dữ liệu" của bảng cài đặt: mỗi thuộc tính gắn được một dòng chọn nguồn + trường. */
export function BindingsPanel({ block, bindable, onChange }: { block: BNode; bindable: string[]; onChange(bindings: Record<string, Binding> | undefined): void }) {
  const all = useSyncExternalStore(subscribeBindingSources, bindingSources, bindingSources);
  const current = bindingsOf(block) ?? {};
  const t = useMsgs("bindings");
  const { host } = useEditor();
  const ATTR: Record<string, string> = {
    content: t.attrContent, src: t.attrSrc, alt: t.attrAlt, caption: t.attrCaption, text: t.attrText, href: t.attrHref,
    title: t.attrTitle, subtitle: t.attrSubtitle, quote: t.attrQuote, name: t.attrName, role: t.attrRole, poster: t.attrPoster, address: t.attrAddress,
    placeholder: t.attrPlaceholder, buttonText: t.attrButtonText, summary: t.attrSummary, citation: t.attrCitation, label: t.attrLabel, tooltip: t.attrTooltip,
    prefix: t.attrPrefix, suffix: t.attrSuffix, target: t.attrTarget,
  };
  const set = (attr: string, b: Binding | undefined) => {
    const next = { ...current };
    if (b) next[attr] = b; else delete next[attr];
    onChange(Object.keys(next).length ? next : undefined);
  };
  return (
    <details className="ecx-advanced ecx-bindings" open={Object.keys(current).length > 0 || host.scope === "template"}>
      <summary><Database className="ecx-icon ecx-icon-sm" /> {t.panelTitle}</summary>
      <p className="ecx-muted">{t.panelHelp}</p>
      <p className="ecx-muted ecx-binding-example">{t.panelExample}</p>
      {bindable.map((attr) => {
        const b = current[attr];
        const src = b ? all.find((s) => s.name === b.source) : undefined;
        const options = all.filter((s) => (!s.attributes || s.attributes.includes(attr)) && (!s.fields?.length || fieldsFor(s, attr)!.length > 0));
        const argKey = src?.argKey ?? "field";
        const label = attr === "src" ? ({ video: t.attrSrcVideo, audio: t.attrSrcAudio, file: t.attrSrcFile, cover: t.attrSrcCover } as Record<string, string>)[block.type] ?? ATTR.src : ATTR[attr] ?? attr;
        return (
          <div key={attr} className="ecx-binding-row" data-binding={attr} data-ecx-key="bindings">
            <span className="ecx-field-label">{label}</span>
            <div className="ecx-color-row">
              <Select aria-label={`${label}: ${t.source}`} value={b?.source ?? ""}
                onChange={(e) => { const s = all.find((x) => x.name === e.target.value); set(attr, s ? { source: s.name, args: s.fields?.length ? { [s.argKey ?? "field"]: fieldsFor(s, attr)![0].value } : {} } : undefined); }}>
                <option value="">{t.notBound}</option>
                {options.map((s) => <option key={s.name} value={s.name}>{s.label}</option>)}
                {b && !src && <option value={b.source}>{b.source}</option>}
              </Select>
              {b && <button type="button" className="ecx-tool" aria-label={t.unbind} title={t.unbind} onClick={() => set(attr, undefined)}><Unlink className="ecx-icon" /></button>}
            </div>
            {b && (src?.fields?.length
              ? <Select aria-label={`${label}: ${t.field}`} value={String(b.args?.[argKey] ?? "")} onChange={(e) => set(attr, { ...b, args: { ...b.args, [argKey]: e.target.value } })}>
                  {fieldsFor(src, attr)!.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}
                </Select>
              : <TextInput aria-label={`${label}: ${argKey}`} placeholder={argKey} value={String(b.args?.[argKey] ?? "")}
                  onChange={(e) => set(attr, { ...b, args: { ...b.args, [argKey]: e.target.value.replace(/[^\w.-]/g, "").slice(0, 200) } })} />)}
            {b && src?.name === "core/post" && ["date", "modified"].includes(String(b.args?.field)) && (
              <Select aria-label={`${label}: ${t.dateFormat}`} value={String(b.args?.format ?? "")} onChange={(e) => { const { format: _f, ...rest } = b.args ?? {}; set(attr, { ...b, args: e.target.value ? { ...rest, format: e.target.value } : rest }); }}>
                <option value="">{t.dateShort}</option><option value="numeric">{t.dateNumeric}</option><option value="long">{t.dateLong}</option>
              </Select>
            )}
            {b && !["src", "href", "poster"].includes(attr) && (
              <TextInput aria-label={`${label}: ${t.fallback}`} placeholder={t.fallback} value={String(b.args?.fallback ?? "")}
                onChange={(e) => { const { fallback: _d, ...rest } = b.args ?? {}; const v = e.target.value.slice(0, 200); set(attr, { ...b, args: v ? { ...rest, fallback: v } : rest }); }} />
            )}
            {b && !["src", "href", "poster"].includes(attr) && (
              <Checkbox data-ecx-key="bindings" checked={b.args?.hideIfEmpty === true} onChange={(e) => { const { hideIfEmpty: _drop, ...rest } = b.args ?? {}; set(attr, { ...b, args: e.target.checked ? { ...rest, hideIfEmpty: true } : rest }); }} label={t.hideIfEmpty} />
            )}
          </div>
        );
      })}
    </details>
  );
}


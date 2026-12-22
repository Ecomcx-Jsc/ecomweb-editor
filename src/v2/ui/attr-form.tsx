import { useSizeName } from "./size-names";
import { tab0 } from "./roving";
import type { BlockAttrSpec } from "@ecomcx/ecomweb-content";
import { AlignCenter, AlignHorizontalSpaceBetween, AlignJustify, AlignLeft, AlignRight, AlignVerticalJustifyCenter, AlignVerticalJustifyEnd, AlignVerticalJustifyStart, MoveHorizontal, MoveVertical, RotateCcw } from "lucide-react";
import { useEffect, useState, type ComponentType, type ReactNode } from "react";
import { useEditor } from "../context";
import type { Choice, ChoiceKind } from "../core/host";
import type { BlockType } from "../core/registry";
import { messages } from "../../i18n";
import { blockOptions } from "../../shared/block-defs";
import { DEFAULT_IMAGE_SIZES, hintOf, hintText, imageSizeLabel, optionLabel, type AttrHint } from "./attr-hints";
import { ColorInput } from "./color-field";
import { LinkField } from "./link-field";
import { IconPicker } from "./icon-picker";
import { PickTiles, frameThumb, iconHoverThumb, iconFxThumb } from "./option-thumbs";
import { BUTTON_ICON_FX_CSS } from "../core/button-icon-fx";
import { mediaSrcsets } from "../core/media";
import { mediaAttrs, readableMediaName } from "./media-actions";
import type { MediaKind } from "../../shared/types";
import { Button, Checkbox, Select, TextInput, Textarea } from "../../kit";
import { useHidden } from "./one-home-context";
import { PANEL_ORDER, inOrder } from "./panel-order";
import { MoreButton } from "./style-controls";

export const cx = (...c: unknown[]) => c.filter((x): x is string => typeof x === "string" && x !== "").join(" ");

/** Tên thuộc tính theo ngôn ngữ (chữ: src/locales/<ngôn ngữ>/attrs.ts, khoá = tên thuộc tính). */
export const attrName = (name: string, lang: string): string | undefined => { const v = messages("attrs", lang)[name]; return typeof v === "string" ? v : undefined; };
/** Thuộc tính sửa ở chỗ khác (thanh công cụ, trên khung soạn) hoặc dữ liệu kỹ thuật. */
/** Thuộc tính "mở tab mới" đi kèm ô Liên kết (đã gộp vào ô đó). */
const TARGET_KEYS = ["linkTarget", "target"];
const HIDDEN_ATTRS = new Set(["style", "blockStyle", "anchor", "className", "mediaId", "srcset", "webpSrcset", "images", "links", "colwidth", "colspan", "rowspan", "_v", "id"]); // gộp ô: dùng lệnh Gộp / Tách của công cụ bảng (sửa số tay làm lệch bảng)

export const attrLabel = (name: string, spec: BlockAttrSpec, lang: string, translate?: (s: string) => string) =>
  spec.label ? (translate ? translate(spec.label) : spec.label) : attrName(name, lang) ?? name;

export function controlOf(spec: BlockAttrSpec): NonNullable<BlockAttrSpec["control"]> {
  if (spec.control) return spec.control;
  if (spec.enum) return "select";
  switch (spec.type) {
    case "number": case "integer": return "number";
    case "boolean": return "checkbox";
    case "url": return "url";
    case "json": return "hidden";
    default: return "text";
  }
}

/** Gắn khoá thuộc tính cho ô tự vẽ của plugin: AI tìm, sáng ô và chạy giá trị đúng ô này. `name` = tên thuộc tính (hoặc "a.b"). */
export function AiKey({ name, children }: { name: string; children: ReactNode }) {
  return <div data-ecx-key={name}>{children}</div>;
}

export function Field({ label, children, group, "data-ecx-key": ecxKey }: { label: string; children: ReactNode; group?: boolean; "data-ecx-key"?: string }) {
  // Nhiều nút (chọn phân đoạn): không bọc <label> — bấm vào chữ nhãn sẽ bấm luôn nút đầu tiên
  if (group) return <div className="ecx-field" role="group" aria-label={label} data-ecx-key={ecxKey}><span className="ecx-field-label">{label}</span>{children}</div>;
  return <label className="ecx-field" data-ecx-key={ecxKey}><span className="ecx-field-label">{label}</span>{children}</label>;
}

/** Lựa chọn lấy từ ứng dụng (host.choices); null = ứng dụng không cung cấp → ô gõ tay. */
export function useChoices(kind: ChoiceKind | undefined, args: Record<string, string> | undefined): Choice[] | null | undefined {
  const { host, labels } = useEditor();
  const key = JSON.stringify([kind, args]);
  const [state, setState] = useState<{ key: string; list: Choice[] | null } | null>(null);
  useEffect(() => {
    if (!kind) return;
    let alive = true;
    const fallback = kind === "imageSize" ? DEFAULT_IMAGE_SIZES.map((v) => ({ value: String(v), label: imageSizeLabel(String(v), labels.lang) })) : null;
    if (!host.choices) { setState({ key, list: fallback }); return; }
    Promise.resolve(host.choices(kind, args)).then((list) => { if (alive) setState({ key, list: list?.length || !fallback ? list : fallback }); }, () => { if (alive) setState({ key, list: fallback }); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, host]);
  return state?.key === key ? state.list : undefined;
}

/** Giá trị căn → biểu tượng (như thanh căn chữ của WP): hàng chọn căn chỉ toàn các giá trị này thì vẽ bằng biểu tượng, chữ nằm ở tooltip / nhãn đọc màn hình. */
const ALIGN_ICONS: Record<string, ComponentType<{ className?: string }>> = { left: AlignLeft, center: AlignCenter, right: AlignRight, justify: AlignJustify, "space-between": AlignHorizontalSpaceBetween };
/** Căn dọc (trên / giữa / dưới): giá trị giữa vẽ biểu tượng dọc, không dùng biểu tượng căn ngang. */
const VALIGN_ICONS: Record<string, ComponentType<{ className?: string }>> = { top: AlignVerticalJustifyStart, start: AlignVerticalJustifyStart, center: AlignVerticalJustifyCenter, middle: AlignVerticalJustifyCenter, bottom: AlignVerticalJustifyEnd, end: AlignVerticalJustifyEnd };
const ORIENT_ICONS: Record<string, ComponentType<{ className?: string }>> = { horizontal: MoveHorizontal, vertical: MoveVertical };
/** Bộ biểu tượng cho một hàng lựa chọn: căn ngang / căn dọc (từ 3 lựa chọn) hoặc ngang – dọc (đúng hai lựa chọn); không khớp thì null (nút chữ). */
function iconSetFor(options: Array<[string, string]>): Record<string, ComponentType<{ className?: string }>> | null {
  const vs = options.map(([v]) => v);
  if (vs.length === 2 && vs.every((v) => ORIENT_ICONS[v])) return ORIENT_ICONS;
  // Từ 3 lựa chọn trở lên: hai lựa chọn trái / phải thường là vị trí (icon trước / sau chữ), không phải căn
  if (vs.length > 2 && vs.some((v) => v === "top" || v === "bottom") && vs.every((v) => VALIGN_ICONS[v])) return VALIGN_ICONS;
  if (vs.length > 2 && vs.every((v) => ALIGN_ICONS[v])) return ALIGN_ICONS;
  return null;
}
function SegText({ value, options, onChange, label }: { value: string | undefined; options: Array<[string, string]>; onChange(v: string | undefined): void; label: string }) {
  const set = iconSetFor(options);
  const icons = !!set;
  return (
    <div role="radiogroup" aria-label={label} className={cx("ecx-seg", !icons && "is-text")}>
      {options.map(([v, text], i) => {
        const Icon = set ? set[v] : undefined;
        return <button key={v} type="button" role="radio" aria-checked={value === v} tabIndex={tab0(value === v, i, options.some(([x]) => x === value))} aria-label={Icon ? text : undefined} title={Icon ? text : undefined} className={cx("ecx-seg-btn", value === v && "is-active")} onClick={() => onChange(value === v ? undefined : v)}>{Icon ? <Icon className="ecx-icon" /> : text}</button>;
      })}
    </div>
  );
}

/** Ô chọn dữ liệu thật (vị trí menu, loại bài…): giá trị cũ không còn trong danh sách vẫn hiện (không mất). */
function ChoiceField({ hint, attrs, value, set, label }: { hint: AttrHint; attrs: Record<string, unknown>; value: unknown; set(v: unknown): void; label: string }) {
  const { labels } = useEditor();
  const list = useChoices(hint.choice?.kind, hint.choice?.args?.(attrs));
  const v = value == null ? "" : String(value);
  if (list === null) return <TextInput aria-label={label} value={v} onChange={(e) => set(e.target.value)} />;
  return (
    <Select aria-label={label} value={v} disabled={list === undefined} onChange={(e) => set(e.target.value || undefined)}>
      <option value="">{list === undefined ? labels.choiceLoading : labels.choiceSelect}</option>
      {list?.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
      {v && list && !list.some((c) => c.value === v) && <option value={v}>{v} {labels.choiceMissing}</option>}
    </Select>
  );
}

/** Chọn nhiều mục (danh sách tích): giá trị lưu là các mã cách nhau dấu phẩy. */
function MultiChoiceField({ hint, attrs, value, set, label }: { hint: AttrHint; attrs: Record<string, unknown>; value: unknown; set(v: unknown): void; label: string }) {
  const { labels } = useEditor();
  const list = useChoices(hint.choice?.kind, hint.choice?.args?.(attrs));
  const picked = new Set(String(value ?? "").split(",").map((x) => x.trim()).filter(Boolean));
  if (list === null) return <TextInput aria-label={label} value={String(value ?? "")} onChange={(e) => set(e.target.value || undefined)} />;
  if (list === undefined) return <span className="ecx-muted">{labels.choiceLoading}</span>;
  const toggle = (v: string) => { const next = new Set(picked); if (next.has(v)) next.delete(v); else next.add(v); set(next.size ? [...next].join(",") : undefined); };
  return (
    <div className="ecx-multichoice" role="group" aria-label={label}>
      {list.map((c) => <Checkbox key={c.value} checked={picked.has(c.value)} onChange={() => toggle(c.value)} label={c.label} />)}
      {!list.length && <span className="ecx-muted">{labels.choiceSelect}</span>}
    </div>
  );
}

/**
 * Chọn nhiều bài / mục từ danh sách có ô tìm (thay ô gõ mã "12, 7, 31"): chip theo thứ tự chọn (↑ ↓ đổi chỗ, × bỏ), giá trị lưu là các mã cách nhau dấu phẩy.
 * Host không có danh sách (choices không trả về gì) → ô gõ mã như cũ.
 */
function PickerField({ hint, attrs, value, set, label }: { hint: AttrHint; attrs: Record<string, unknown>; value: unknown; set(v: unknown): void; label: string }) {
  const { host, labels } = useEditor();
  const kind = hint.choice?.kind;
  const args = hint.choice?.args?.(attrs) ?? {};
  const argKey = JSON.stringify(args);
  const ids = String(value ?? "").split(",").map((x) => x.trim()).filter(Boolean);
  const [q, setQ] = useState("");
  const [results, setResults] = useState<Choice[] | null | undefined>(undefined);
  const [names, setNames] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!kind || !host.choices) { setResults(null); return; }
    let live = true;
    const h = setTimeout(() => {
      Promise.resolve(host.choices!(kind, { ...args, search: q })).then((l) => { if (live) { setResults(l); setNames((n) => ({ ...n, ...Object.fromEntries(l.map((c) => [c.value, c.label])) })); } }, () => { if (live) setResults(null); });
    }, q ? 250 : 0);
    return () => { live = false; clearTimeout(h); };
  }, [kind, argKey, q, host]);
  // Tên các mục đã chọn nhưng không nằm trong kết quả tìm hiện tại
  const missing = ids.filter((i) => !(i in names)).join(",");
  useEffect(() => {
    if (!kind || !host.choices || !missing) return;
    let live = true;
    Promise.resolve(host.choices(kind, { ...args, ids: missing })).then((l) => { if (live) setNames((n) => ({ ...n, ...Object.fromEntries(l.map((c) => [c.value, c.label])) })); }, () => {});
    return () => { live = false; };
  }, [kind, argKey, missing, host]);
  if (results === null) return <TextInput aria-label={label} value={String(value ?? "")} placeholder="12, 7, 31" onChange={(e) => set(e.target.value || undefined)} />;
  const write = (next: string[]) => set(next.length ? next.join(",") : undefined);
  const move = (i: number, d: number) => { const n = ids.slice(); const j = i + d; if (j < 0 || j >= n.length) return; [n[i], n[j]] = [n[j], n[i]]; write(n); };
  const free = (results ?? []).filter((c) => !ids.includes(c.value));
  return (
    <div className="ecx-picker" role="group" aria-label={label}>
      {ids.length > 0 && (
        <ol className="ecx-picker-chips">
          {ids.map((id, i) => (
            <li key={id} className="ecx-picker-chip">
              <span className="ecx-picker-name" title={names[id] ?? id}>{names[id] ?? `#${id}`}</span>
              <button type="button" className="ecx-picker-btn" aria-label={`${labels.moveUp}: ${names[id] ?? id}`} disabled={i === 0} onClick={() => move(i, -1)}>↑</button>
              <button type="button" className="ecx-picker-btn" aria-label={`${labels.moveDown}: ${names[id] ?? id}`} disabled={i === ids.length - 1} onClick={() => move(i, 1)}>↓</button>
              <button type="button" className="ecx-picker-btn" aria-label={`${labels.remove}: ${names[id] ?? id}`} onClick={() => write(ids.filter((x) => x !== id))}>×</button>
            </li>
          ))}
        </ol>
      )}
      <TextInput type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={labels.pickerSearch} aria-label={`${label}: ${labels.pickerSearch}`} />
      <ul className="ecx-picker-list" role="listbox" aria-label={label}>
        {results === undefined && <li className="ecx-muted">{labels.choiceLoading}</li>}
        {results && !free.length && <li className="ecx-muted">{labels.pickerEmpty}</li>}
        {free.map((c) => <li key={c.value}><button type="button" role="option" aria-selected="false" className="ecx-picker-item" onClick={() => write([...ids, c.value])}>{c.label}</button></li>)}
      </ul>
    </div>
  );
}

/**
 * Chọn cỡ / độ dài (vd chiều cao khoảng trống): cỡ có sẵn bấm một chạm + thanh trượt + ô nhập px. Giá trị lưu: tên cỡ ("lg") hoặc độ dài ("48px"; "3rem" nhập tay vẫn giữ nguyên).
 */
function SizeField({ hint, value, set, label }: { hint: AttrHint; value: unknown; set(v: unknown): void; label: string }) {
  const sizeName = useSizeName();
  const presets = hint.suggestions ?? [];
  const v = value == null ? "" : String(value);
  const px = /^(\d+(?:\.\d+)?)px$/.exec(v);
  const num = px ? Number(px[1]) : null;
  return (
    <div className="ecx-size-field" role="group" aria-label={label}>
      <div className="ecx-size-presets ecx-seg" role="radiogroup" aria-label={label}>
        {presets.map((p, i) => <button key={p} type="button" role="radio" aria-checked={v === p} tabIndex={tab0(v === p, i, presets.includes(v as never))} className={cx("ecx-seg-btn", v === p && "is-active")} onClick={() => set(v === p ? undefined : p)}>{sizeName(p)}</button>)}
      </div>
      <span className="ecx-range-row">
        <input type="range" min={0} max={400} step={4} value={num ?? 0} aria-label={`${label} (px)`} onChange={(e) => set(Number(e.target.value) ? `${e.target.value}px` : undefined)} />
        <TextInput className="ecx-size-num" type="number" min={0} max={2000} value={num ?? ""} placeholder="px" aria-label={`${label} (px)`} onChange={(e) => set(e.target.value === "" ? undefined : `${Math.max(0, Number(e.target.value))}px`)} />
      </span>
      {v && !px && !presets.includes(v) && <span className="ecx-muted">{v}</span>}
    </div>
  );
}

/** Form thuộc tính tự sinh từ mô tả khối + gợi ý hiển thị (attr-hints): không phải viết giao diện cho từng khối. */
/** Ô segmented có hình minh hoạ: `<khối>.<thuộc tính>` → hàm vẽ hình theo giá trị. */
const ATTR_THUMBS: Record<string, (v: string) => ReactNode> = { "iconBox.iconStyle": frameThumb, "icon.iconStyle": frameThumb, "iconList.iconStyle": frameThumb, "iconBox.hover": iconHoverThumb, "button.iconHoverFx": iconFxThumb(false), "button.iconLoopFx": iconFxThumb(true) };

/** Trường tệp (không phải ảnh): mở thư viện theo loại này. */
const MEDIA_KIND: Record<string, MediaKind> = { "video.src": "video", "cover.videoSrc": "video", "audio.src": "audio", "file.src": "file", "lottie.src": "lottie" };

/** Ô kỹ thuật: không nằm ở tab Cài đặt mà ở cuối tab Nâng cao. */
const TECHNICAL = new Set(["htmlTag", "tagName", "tocTitle", "linkRel", "rel", "titleTag"]);

export function AttrForm({ type, attrs, onChange, technical = false }: { type: BlockType; attrs: Record<string, any>; onChange(a: Record<string, unknown>): void; technical?: boolean }) {
  const { host, labels } = useEditor();
  const lang = labels.lang;
  const hidden = useHidden();
  // Khối plugin: nhãn "%khoá%" dịch bằng hàm dịch đăng ký cùng khối (namespace của plugin); không có thì dịch của host
  const translate = blockOptions(type.name).translate ?? host.translate;
  const order = technical ? {} : PANEL_ORDER[type.name] ?? {};
  const [showMore, setShowMore] = useState(false);
  const all = Object.entries(type.attributes ?? {})
    .map(([k, s]) => [k, s, hintOf(type.name, k)] as const)
    .filter(([k, s, h]) => !(TARGET_KEYS.includes(k) && type.attributes?.href && controlOf(type.attributes.href) === "url" && TARGET_KEYS.find((x) => type.attributes?.[x]) === k) && !type.layoutOwns?.includes(k) && !HIDDEN_ATTRS.has(k) && controlOf(s) !== "hidden" && h.control !== "hidden" && !hidden(`attr:${k}`) && TECHNICAL.has(k) === technical && (!h.when || h.when(attrs)));
  const changedFrom = (k: string, spec: BlockAttrSpec) => { const v = attrs[k]; return !(v === undefined || v === null || v === "" || JSON.stringify(v) === JSON.stringify(spec.default)); };
  const ordered = inOrder(all, ([k]) => k, order.attrs);
  const later = ordered.filter(([k]) => order.moreAttrs?.includes(k));
  // Ô ít dùng đã có giá trị thì hiện luôn; vẫn là con trực tiếp của .ecx-form (AI và bài kiểm tìm theo đó)
  const open = showMore || later.some(([k, s]) => !order.quietAttrs?.includes(k) && changedFrom(k, s));
  const entries = [...ordered.filter(([k]) => !order.moreAttrs?.includes(k)), ...(open ? later : [])];
  if (!all.length) return null;
  const resetLabel = String(messages("controls", lang).reset ?? "Reset");
  return (
    <div className="ecx-form">
      {entries.map(([k, spec, hint]) => {
        const node = field(k, spec, hint);
        // Ô đã đổi khác mặc định: nút ↶ về mặc định (như ô của tab Kiểu dáng)
        if (!node) return node;
        const changed = changedFrom(k, spec);
        const label = hintText(hint, "label", lang) ?? attrLabel(k, spec, lang, translate);
        // Luôn bọc cùng một cấu trúc: đổi cấu trúc giữa lúc kéo thanh trượt thì React dựng lại ô → mất thao tác kéo
        return (
          <div key={k} data-ecx-key={k} className={changed ? "ecx-field-wrap" : "ecx-field-wrap is-default"}>
            {node}
            {changed && <button type="button" className="ecx-row-reset ecx-field-reset" title={resetLabel} aria-label={`${resetLabel}: ${label}`} onClick={() => onChange({ [k]: undefined })}><RotateCcw className="ecx-icon" /></button>}
          </div>
        );
      })}
      {!open && later.length > 0 && <MoreButton onClick={() => setShowMore(true)} />}
    </div>
  );

  function field(k: string, spec: BlockAttrSpec, hint: AttrHint) {
        const label = hintText(hint, "label", lang) ?? attrLabel(k, spec, lang, translate);
        const value = attrs[k] ?? spec.default;
        const set = (v: unknown) => onChange({ [k]: v === "" || v === spec.default ? undefined : v });
        const helpText = type.name === "image" && k === "alt" ? labels.imageAltHint : hintText(hint, "help", lang);
        const help = helpText && <span className="ecx-field-help">{helpText}</span>;
        const num = spec.type === "integer" || spec.type === "number";
        const opts = (): Array<[string, string]> => hint.options
          ? hint.options.map((v) => [String(v), optionLabel(hint, v, lang)])
          : (spec.enum ?? []).map((v, i) => [String(v), spec.enumLabels?.[i] ? (translate?.(spec.enumLabels[i]) ?? spec.enumLabels[i]) : optionLabel(hint, v, lang)]);
        const parse = (v: string) => (v === "" ? undefined : num ? Number(v) : v);
        switch (hint.control ?? controlOf(spec)) {
          case "checkbox":
            return <div key={k}><Checkbox checked={!!value} onChange={(e) => set(e.target.checked)} label={label} />{help}</div>;
          case "newTab":
            return <Checkbox key={k} checked={value === "_blank"} onChange={(e) => set(e.target.checked ? "_blank" : undefined)} label={labels.openInNewTab} />;
          case "segmented": {
            // Ô có hình minh hoạ (khung icon, hiệu ứng rê chuột…): thẻ hình hai lớp thay cho dãy nút chữ
            const thumbs = ATTR_THUMBS[`${type.name}.${k}`];
            if (thumbs) return <Field key={k} label={label} group>{k.endsWith("Fx") && <style>{BUTTON_ICON_FX_CSS}</style>}<PickTiles label={label} value={value == null ? undefined : String(value)} options={opts().map(([v, text]) => ({ id: v, label: text, thumb: thumbs(v) }))} onChange={(v) => set(v === undefined ? undefined : parse(v))} />{help}</Field>;
            return <Field key={k} label={label} group><SegText label={label} value={value == null ? undefined : String(value)} options={opts()} onChange={(v) => set(v === undefined ? undefined : parse(v))} />{help}</Field>;
          }
          case "select": {
            // Ít lựa chọn, chữ ngắn → dãy nút bấm (một chạm, thấy hết lựa chọn) như bảng của các bộ khối lớn; cấp tiêu đề → H1…H6
            const list = k === "level" ? opts().map(([v]) => [v, `H${v}`] as [string, string]) : opts();
            if (list.length >= 2 && list.length <= 6 && list.every(([, text]) => text.length <= 12))
              return <Field key={k} label={label} group><SegText label={label} value={value == null ? undefined : String(value)} options={list} onChange={(v) => set(v === undefined ? undefined : parse(v))} />{help}</Field>;
            return (
              <Field key={k} label={label}>
                <Select value={value == null ? "" : String(value)} onChange={(e) => set(parse(e.target.value))}>
                  {spec.default === undefined && <option value="">{lang === "vi" ? "Mặc định" : "Default"}</option>}
                  {opts().map(([v, text]) => <option key={v} value={v}>{text}</option>)}
                </Select>
                {help}
              </Field>
            );
          }
          case "icon":
            return <Field key={k} label={label}><IconPicker label={label} value={value == null ? undefined : String(value)} allowNone={hint.allowNone} onChange={(v) => set(v)} />{help}</Field>;
          case "multichoice":
            return <Field key={k} label={label}><MultiChoiceField hint={hint} attrs={attrs} value={value} set={set} label={label} />{help}</Field>;
          case "size":
            return <Field key={k} label={label} group><SizeField hint={hint} value={value} set={set} label={label} /></Field>;
          case "picker":
            return <Field key={k} label={label}><PickerField hint={hint} attrs={attrs} value={value} set={set} label={label} />{help}</Field>;
          case "choice":
            return <Field key={k} label={label}><ChoiceField hint={hint} attrs={attrs} value={value} set={set} label={label} />{help}</Field>;
          case "range": {
            const min = hint.min ?? spec.min ?? 0, max = hint.max ?? spec.max ?? 100;
            const n = value == null || value === "" ? (hint.fallback ?? min) : Number(value);
            return (
              <Field key={k} label={label}>
                <span className="ecx-range-row">
                  <input type="range" min={min} max={max} step={hint.step ?? 1} value={n} aria-label={label} onChange={(e) => set(Number(e.target.value))} />
                  <output>{n}{hint.unit ?? ""}</output>
                </span>
                {help}
              </Field>
            );
          }
          case "suggest": {
            const id = `ecx-sug-${type.name}-${k}`;
            return (
              <Field key={k} label={label}>
                <TextInput list={id} value={value == null ? "" : String(value)} onChange={(e) => set(e.target.value)} />
                <datalist id={id}>{hint.suggestions?.map((x) => <option key={x} value={x} />)}</datalist>
                {help}
              </Field>
            );
          }
          case "number":
            return <Field key={k} label={label}><TextInput type="number" min={spec.min} max={spec.max} value={value == null ? "" : String(value)} onChange={(e) => set(e.target.value === "" ? undefined : Number(e.target.value))} />{help}</Field>;
          case "code":
            return <Field key={k} label={label}><Textarea className="ecx-code-input" rows={6} spellCheck={false} value={value == null ? "" : String(value)} onChange={(e) => set(e.target.value)} />{help}</Field>;
          case "textarea":
            return <Field key={k} label={label}><Textarea rows={3} value={value == null ? "" : String(value)} onChange={(e) => set(e.target.value)} />{help}</Field>;
          case "color":
            return <div key={k} className="ecx-field"><ColorInput label={label} value={value == null ? undefined : String(value)} onChange={(v) => set(v)} />{help}</div>;
          case "media":
            return (
              <Field key={k} label={label}>
                <span className="ecx-color-row">
                  <TextInput type="url" value={value == null ? "" : String(value)} onChange={(e) => set(e.target.value)} placeholder="https://…" />
                  {host.media && <Button onClick={async () => { const tn = String((type as { name?: string }).name ?? type); const mk: MediaKind = MEDIA_KIND[`${tn}.${k}`] ?? "image"; const [m] = await host.media!.pick({ kind: mk, multiple: false }); if (m && mk !== "image") { onChange(k === "src" && mk !== "lottie" ? mediaAttrs(mk, [m]) : { [k]: m.url }); return; } if (m) onChange({ [k]: m.url, ...(k === "src" ? { mediaId: m.id, alt: attrs.alt ?? (m.alt || readableMediaName(m.fileName) || undefined), width: m.width ?? undefined, height: m.height ?? undefined, ...mediaSrcsets(m) } : {}) /* đổi ảnh thì kích thước khai báo theo ảnh mới (không giữ cỡ ảnh cũ → méo tỉ lệ / nhảy layout) */ }); }}>{MEDIA_KIND[`${String((type as { name?: string }).name ?? type)}.${k}`] ? labels.chooseFile : labels.chooseImage}</Button>}
                </span>
                {help}
              </Field>
            );
          case "url": {
            const tk = TARGET_KEYS.find((x) => type.attributes?.[x]);
            return <Field key={k} label={label}><LinkField value={value == null ? "" : String(value)} onChange={set} label={label} placeholder={hintText(hint, "placeholder", lang)} plain={`${(type as { name?: string }).name}.${k}` === "embed.url"}
              newTab={tk ? { on: attrs[tk] === "_blank", onChange: (on) => onChange({ [tk]: on ? "_blank" : undefined, ...(tk === "target" && type.attributes?.rel ? { rel: on ? "noopener" : undefined } : {}) }) } : undefined} />{help}</Field>;
          }
          default:
            return <Field key={k} label={label}><TextInput type={controlOf(spec) === "url" ? "url" : "text"} value={value == null ? "" : String(value)} placeholder={hintText(hint, "placeholder", lang)} onChange={(e) => set(e.target.value)} />{help}</Field>;
        }
  }
}

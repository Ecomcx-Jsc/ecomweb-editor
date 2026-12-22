import type { Device } from "@ecomcx/ecomweb-content";
import { ChevronRight, RotateCcw } from "lucide-react";
import { createContext, useContext, useId, useState, type ComponentType, type ReactNode } from "react";
import { useMsgs } from "../i18n";
import { rovingKeys } from "./roving";

/** Thành phần chung của bảng cài đặt (cùng một giao diện cho mọi mục). */
export const cx = (...c: unknown[]) => c.filter((x): x is string => typeof x === "string" && x !== "").join(" ");
export type Icon = ComponentType<{ className?: string }>;

/** `text`: nút hiện chữ (xuống hàng khi chật) thay vì ký hiệu. */
export function Seg<T extends string>({ value, options, onChange, label, text }: { value: T | undefined; options: Array<[T, Icon | string, string]>; onChange(v: T | undefined): void; label: string; text?: boolean }) {
  return (
    <div role="radiogroup" aria-label={label} className={cx("ecx-seg", text && "is-text")} onKeyDown={rovingKeys}>
      {options.map(([v, I, title], i) => (
        <button key={v} type="button" role="radio" aria-checked={value === v} tabIndex={value === v || (value === undefined && i === 0) ? 0 : -1} title={title} aria-label={title} className={cx("ecx-seg-btn", value === v && "is-active")}
          onClick={() => onChange(value === v ? undefined : v)}>{typeof I === "string" ? I : <I className="ecx-icon" />}</button>
      ))}
    </div>
  );
}

/**
 * Một ô của bảng: nhãn bên trái; bên phải là cụm khổ màn hình (ô chỉnh theo khổ — có `device`) và nút ↶ về mặc định (khi đã đổi — có `onReset`).
 * `extra`: nút nhỏ thêm cạnh nhãn (vd xích 4 cạnh).
 */
export function Row({ label, children, device, onReset, extra, overrides, k }: { k?: string; label: ReactNode; children: ReactNode; device?: Device; onReset?(): void; extra?: ReactNode; overrides?: Device[] }) {
  const t = useMsgs("controls");
  const names = (overrides ?? []).map((d) => (d === "base" ? t.desktop : d === "tablet" ? t.tablet : t.mobile)).join(", ");
  return (
    <div className="ecx-style-row" data-ecx-key={k}>
      <span className="ecx-row-head">
        <span className="ecx-field-label">{label}</span>
        {onReset && <button type="button" className="ecx-row-reset" title={t.reset} aria-label={`${t.reset}: ${typeof label === "string" ? label : ""}`} onClick={onReset}><RotateCcw className="ecx-icon" /></button>}
        <span className="ecx-row-tools">{extra}{device !== undefined && names && <span className="ecx-dev-dot" role="img" title={t.hasOwnValue.replace("{device}", names)} aria-label={t.hasOwnValue.replace("{device}", names)} />}</span>
      </span>
      {children}
    </div>
  );
}

/** Nhóm tab dùng chung: id, aria-controls, roving tabIndex; `children` là nội dung tabpanel của tab đang chọn. Phím mũi tên xử lý bởi rovingKeys ở khung cha. */
export function Tabs<T extends string>({ tabs, value, onChange, label, className, children, panelClassName, show = true }: {
  tabs: Array<[T, ReactNode]>; value: T; onChange(v: T): void; label?: string; className?: string; children?: ReactNode; panelClassName?: string; show?: boolean;
}) {
  const id = useId();
  if (!show) return <>{children}</>;
  const cur = tabs.some(([k]) => k === value) ? value : tabs[0]?.[0];
  return (
    <>
      <div role="tablist" aria-label={label} className={className} onKeyDown={rovingKeys}>
        {tabs.map(([k, content]) => (
          <button key={k} id={`${id}-t-${k}`} type="button" role="tab" aria-selected={cur === k} aria-controls={`${id}-p`} tabIndex={cur === k ? 0 : -1}
            className={cx(className?.includes("ecx-seg") && "ecx-seg-btn", cur === k && "is-active")} onClick={() => onChange(k)}>{content}</button>
        ))}
      </div>
      <div role="tabpanel" id={`${id}-p`} aria-labelledby={`${id}-t-${cur}`} className={panelClassName} style={panelClassName ? undefined : { display: "contents" }}>{children}</div>
    </>
  );
}

/** Công tắc trạng thái ngay trong một mục (Thường / Rê chuột), như bảng của các bộ khối lớn. */
export function StateTabs({ value, onChange, children, show = true }: { value: "normal" | "hover"; onChange(v: "normal" | "hover"): void; children?: ReactNode; show?: boolean }) {
  const t = useMsgs("controls");
  return <Tabs show={show} className="ecx-seg is-text ecx-state-tabs" tabs={[["normal", t.stateNormal], ["hover", t.stateHover]]} value={value} onChange={onChange}>{children}</Tabs>;
}

/** Đếm thứ tự mục trong một bảng: mục đầu mở sẵn, còn lại gập (như bảng của các bộ khối lớn: thấy hết tên mục trong một màn hình). */
const SectionIndex = createContext<{ n: number } | null>(null);
export function SectionGroup({ children }: { children: ReactNode }) {
  return <SectionIndex.Provider value={{ n: 0 }}>{children}</SectionIndex.Provider>;
}
// Mục người dùng đã mở / gập: nhớ theo tên trong phiên soạn (đổi sang khối khác vẫn giữ)
const remembered = new Map<string, boolean>();

/**
 * Một mục: tiêu đề bấm để thu / mở, chấm khi mục có giá trị, nút đặt lại, phần "Thêm tuỳ chọn" cho thiết lập ít dùng.
 * Mặc định: mục đầu của bảng (trong SectionGroup) và mục đã có giá trị thì mở; còn lại gập. `summary`: một dòng hiện khi gập.
 */
/** Nút "Thêm tuỳ chọn". Mang cùng lớp và aria-expanded với đầu mục gập: AI mở nó khi đi tìm ô đang chỉnh. */
export function MoreButton({ onClick }: { onClick(): void }) {
  const t = useMsgs("controls");
  return <button type="button" className="ecx-link-btn ecx-style-section-toggle ecx-more-btn" aria-expanded={false} onClick={onClick}>{t.moreOptions}</button>;
}

export function Section({ title, children, more, defaultOpen, modified, onReset, moreOpen, summary, head }: {
  title: string; children?: ReactNode; more?: ReactNode; defaultOpen?: boolean; modified?: boolean; onReset?(): void; moreOpen?: boolean; summary?: ReactNode;
  /** Phần tử đặt trước tiêu đề (vd công tắc "Hiện" của một phần khối). */
  head?: ReactNode;
}) {
  const group = useContext(SectionIndex);
  const [index] = useState(() => (group ? group.n++ : 0));
  const [open, setOpenState] = useState(() => remembered.get(title) ?? defaultOpen ?? (!group || index === 0 || !!modified));
  const setOpen = (v: boolean) => { remembered.set(title, v); setOpenState(v); };
  const [showMore, setShowMore] = useState(!!moreOpen);
  const t = useMsgs("controls");
  return (
    <section className={cx("ecx-style-section", open && "is-open")}>
      <div className="ecx-style-section-head">
        {head}
        <button type="button" className="ecx-style-section-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
          <span className="ecx-style-section-title">{title}{modified && <span className="ecx-dot" aria-label={t.modified} />}</span>
          {!open && summary && <span className="ecx-style-section-summary">{summary}</span>}
          <ChevronRight className={cx("ecx-icon ecx-icon-sm ecx-chevron", open && "is-open")} aria-hidden />
        </button>
        {open && modified && onReset && <button type="button" className="ecx-link-btn" onClick={onReset}>{t.reset}</button>}
      </div>
      {open && (
        <div className="ecx-style-section-body">
          {children}
          {more && (showMore || moreOpen ? more : <MoreButton onClick={() => setShowMore(true)} />)}
        </div>
      )}
    </section>
  );
}

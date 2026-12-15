import type { KeyboardEvent, ReactNode } from "react";
import { cx } from "./style-controls";

const svg = (c: ReactNode) => <svg className="ecx-aud-icon" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{c}</svg>;
const ICONS: Record<string, ReactNode> = {
  "": svg(<><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18" /></>),
  guest: svg(<><circle cx="12" cy="8" r="3.5" strokeDasharray="2 2.4" /><path d="M5 20c0-3.6 3.1-6 7-6s7 2.4 7 6" strokeDasharray="2 2.4" /></>),
  user: svg(<><circle cx="12" cy="8" r="3.5" /><path d="M5 20c0-3.6 3.1-6 7-6s7 2.4 7 6" /><path d="m16 6.5 1.2 1.2 2.3-2.4" /></>),
};

/** 3 thẻ chọn (radiogroup, mũi tên chuyển thẻ như nhóm nút chuẩn). */
export function AudiencePicker({ value, label, options, onChange }: { value: string; label: string; options: ReadonlyArray<readonly [string, string]>; onChange(k: string): void }) {
  const arrows = (e: KeyboardEvent<HTMLDivElement>) => {
    const keys = ["ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp", "Home", "End"];
    if (!keys.includes(e.key)) return;
    const btns = [...e.currentTarget.querySelectorAll<HTMLButtonElement>("button[role=radio]")];
    const i = btns.indexOf(e.target as HTMLButtonElement);
    if (i < 0) return;
    e.preventDefault();
    const next = e.key === "Home" ? 0 : e.key === "End" ? btns.length - 1 : (i + (e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : -1) + btns.length) % btns.length;
    btns[next]?.focus();
    btns[next]?.click();
  };
  const onIdx = Math.max(0, options.findIndex(([k]) => k === value));
  return (
    <div className="ecx-aud" role="radiogroup" aria-label={label} onKeyDown={arrows}>
      {options.map(([k, text], i) => (
        <button key={k || "all"} type="button" role="radio" aria-checked={value === k} tabIndex={i === onIdx ? 0 : -1} className={cx("ecx-aud-card", value === k && "is-active")} onClick={() => onChange(k)}>
          {ICONS[k]}<span>{text}</span>
        </button>))}
    </div>
  );
}

import { useEditor } from "../context";
import { useMsgs } from "../i18n";
import { isoToParts, partsToIso, quickIso, type QuickAction } from "./date-time-logic";

/** Ô ngày + giờ riêng (giờ máy), giá trị vào/ra là ISO UTC. Kèm nút nhanh và ghi chú múi giờ. */
export function DateTimeField({ value, onChange, label, invalid }: { value: unknown; onChange(iso: string | undefined): void; label: string; invalid?: boolean }) {
  const { host } = useEditor();
  const t = useMsgs("layout") as Record<string, string>;
  const { date, time } = isoToParts(value);
  const zone = host.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone;
  const quick = (a: QuickAction, text: string) => <button type="button" className="ecx-dt-quick" onClick={() => onChange(quickIso(a, value))}>{text}</button>;
  return (
    <div className="ecx-dt" role="group" aria-label={label}>
      <div className="ecx-dt-row">
        <input className="ek-input" type="date" aria-label={`${label} — ${t.dateDay}`} aria-invalid={invalid || undefined} value={date} onChange={(e) => onChange(partsToIso(e.target.value, time))} />
        <input className="ek-input" type="time" aria-label={`${label} — ${t.dateTime}`} aria-invalid={invalid || undefined} value={time} disabled={!date} onChange={(e) => onChange(partsToIso(date, e.target.value))} />
      </div>
      <div className="ecx-dt-quicks">{quick("today", t.dateToday)}{quick("plus7", t.datePlus7)}{date && quick("clear", t.dateClear)}</div>
      <span className="ecx-dt-zone">{host.timezone ? t.dateZoneSite : t.dateZoneLocal}: {zone}</span>
    </div>
  );
}

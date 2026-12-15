import { useEditor } from "../context";
import { useMsgs } from "../i18n";
import { isoToParts, partsToIso, partsToWall, quickIso, quickWall, wallToParts, type QuickAction } from "./date-time-logic";

/** Ô ngày + giờ riêng (giờ máy), giá trị vào/ra là ISO UTC. Kèm nút nhanh và ghi chú múi giờ. */
export function DateTimeField({ value, onChange, label, invalid, zone: wallZone }: { value: unknown; onChange(iso: string | undefined): void; label: string; invalid?: boolean; /** Có múi giờ → giá trị là giờ tường "YYYY-MM-DDTHH:mm" của múi giờ đó (không phải ISO UTC). */ zone?: string }) {
  const { host } = useEditor();
  const t = useMsgs("layout") as Record<string, string>;
  const wall = !!wallZone;
  const { date, time } = wall ? wallToParts(value) : isoToParts(value);
  const toValue = wall ? partsToWall : partsToIso;
  const zone = wallZone || host.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone;
  const quick = (a: QuickAction, text: string) => <button type="button" className="ecx-dt-quick" onClick={() => onChange((wall ? quickWall : quickIso)(a, value))}>{text}</button>;
  return (
    <div className="ecx-dt" role="group" aria-label={label}>
      <div className="ecx-dt-row">
        <input className="ek-input" type="date" aria-label={`${label} — ${t.dateDay}`} aria-invalid={invalid || undefined} value={date} onChange={(e) => onChange(toValue(e.target.value, time))} />
        <input className="ek-input" type="time" aria-label={`${label} — ${t.dateTime}`} aria-invalid={invalid || undefined} value={time} disabled={!date} onChange={(e) => onChange(toValue(date, e.target.value))} />
      </div>
      <div className="ecx-dt-quicks">{quick("today", t.dateToday)}{quick("plus7", t.datePlus7)}{date && quick("clear", t.dateClear)}</div>
      <span className="ecx-dt-zone">{wallZone || host.timezone ? t.dateZoneSite : t.dateZoneLocal}: {zone}</span>
    </div>
  );
}

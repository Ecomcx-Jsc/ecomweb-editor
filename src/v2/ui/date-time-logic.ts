/** Logic thuần của ô Ngày + Giờ: ISO UTC ↔ (ngày, giờ) theo giờ máy, và các nút nhanh. */
const p2 = (n: number) => String(n).padStart(2, "0");

export interface DateParts { date: string; time: string }

/** ISO → { date: "YYYY-MM-DD", time: "HH:mm" } giờ máy; ISO sai / rỗng → chuỗi rỗng. */
export function isoToParts(iso: unknown): DateParts {
  const d = typeof iso === "string" && iso ? new Date(iso) : null;
  if (!d || !Number.isFinite(d.getTime())) return { date: "", time: "" };
  return { date: `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`, time: `${p2(d.getHours())}:${p2(d.getMinutes())}` };
}

/** (ngày, giờ) giờ máy → ISO UTC. Thiếu ngày → undefined; thiếu giờ → 00:00. */
export function partsToIso(date: string, time: string): string | undefined {
  if (!date) return undefined;
  const d = new Date(`${date}T${/^\d{2}:\d{2}$/.test(time) ? time : "00:00"}`);
  return Number.isFinite(d.getTime()) ? d.toISOString() : undefined;
}

export type QuickAction = "today" | "plus7" | "clear";
/** Nút nhanh: Hôm nay = hôm nay giữ giờ hiện có (mặc định 00:00); +7 ngày = cộng 7 ngày vào mốc hiện có (chưa có → từ hôm nay); Xoá = undefined. */
export function quickIso(action: QuickAction, current: unknown, now: Date = new Date()): string | undefined {
  if (action === "clear") return undefined;
  const cur = isoToParts(current);
  const base = action === "plus7" && cur.date ? new Date(`${cur.date}T00:00`) : new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (action === "plus7") base.setDate(base.getDate() + 7);
  return partsToIso(`${base.getFullYear()}-${p2(base.getMonth() + 1)}-${p2(base.getDate())}`, cur.time || "00:00");
}

/** Giờ tường "YYYY-MM-DDTHH:mm" (không múi giờ) ↔ (ngày, giờ): dùng khi ô lưu giờ theo múi giờ đã chọn, không phải ISO UTC. */
export const wallToParts = (wall: unknown): DateParts => {
  const m = typeof wall === "string" ? /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/.exec(wall) : null;
  return m ? { date: m[1], time: m[2] } : { date: "", time: "" };
};
export const partsToWall = (date: string, time: string): string | undefined => (date ? `${date}T${/^\d{2}:\d{2}$/.test(time) ? time : "00:00"}` : undefined);
/** Nút nhanh cho giờ tường: tính như quickIso rồi đổi lại về giờ tường. */
export function quickWall(action: QuickAction, current: unknown, now?: Date): string | undefined {
  const iso = quickIso(action, wallToParts(current).date ? partsToIso(wallToParts(current).date, wallToParts(current).time) : undefined, now);
  const p = isoToParts(iso);
  return partsToWall(p.date, p.time);
}

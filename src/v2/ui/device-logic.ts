import type { Device } from "@ecomcx/ecomweb-content";

export type UiDevice = "desktop" | "tablet" | "mobile";
const ALL: Device[] = ["base", "tablet", "mobile"];

/** Khổ của trình soạn (desktop/tablet/mobile) sang khoá lưu (base/tablet/mobile). */
export const deviceOf = (d: UiDevice): Device => (d === "desktop" ? "base" : d);
export const uiDeviceOf = (d: Device): UiDevice => (d === "base" ? "desktop" : d);

/** Các khổ KHÁC `current` đã có giá trị riêng trong `{ base, tablet, mobile }` (giá trị đơn = chỉ base). */
export function overridesOf(value: unknown, current: Device): Device[] {
  if (value === undefined || value === null || value === "") return [];
  if (typeof value !== "object" || Array.isArray(value) || !ALL.some((x) => x in (value as object))) return current === "base" ? [] : ["base"];
  const m = value as Record<string, unknown>;
  return ALL.filter((d) => d !== current && m[d] !== undefined && m[d] !== null && m[d] !== "");
}

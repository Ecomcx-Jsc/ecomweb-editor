export type FrameDevice = "desktop" | "tablet" | "mobile";
/** Bề rộng thật của từng khổ trong khung soạn: xuống dòng giống website đã đăng. */
export const FRAME_WIDTH: Record<FrameDevice, number> = { desktop: 1440, tablet: 768, mobile: 390 };
/** Tỉ lệ của chế độ thu nhỏ (riêng, người dùng bật). */
export const ZOOM_OUT = 0.5;
/** Breakpoint mặc định như WordPress (điện thoại ≤ 480, máy tính bảng ≤ 782); theme đè qua host.breakpoints. */
export const DEFAULT_BREAKPOINTS = { mobile: 480, tablet: 782 };

/** Dưới tỉ lệ này chữ khó đọc: hiện nút "Vừa khung" (vẽ theo chỗ trống, không theo cửa sổ). */
export const MIN_FIT = 0.6;

/**
 * Bề rộng vẽ + tỉ lệ thu của khung soạn.
 * Máy tính: vẽ ở bề rộng CỬA SỔ trình duyệt (winW) — như người soạn mở website trên máy này, nên vw / media query giống hệt —
 * không nhỏ hơn breakpoint tablet + 1 (luôn là khổ máy tính), rồi thu bằng transform cho vừa chỗ trống (fit = wrapW / width).
 * `fitFrame` (nút "Vừa khung"): vẽ đúng bề rộng chỗ trống, không thu — chữ to dễ soạn nhưng vw / media query theo khung.
 * Tablet / điện thoại: bề rộng khổ, không vượt breakpoint của khổ đó. `zoom` là chế độ thu nhỏ (nhân thêm).
 */
export function frameFit(device: FrameDevice, wrapW: number, zoomOut: boolean, bp: { mobile: number; tablet: number } = DEFAULT_BREAKPOINTS, winW = 0, fitFrame = false): { width: number | null; fit: number; zoom: number } {
  const zoom = zoomOut ? ZOOM_OUT : 1;
  if (device !== "desktop") return { width: Math.min(FRAME_WIDTH[device], bp[device]), fit: 1, zoom };
  if (!(wrapW > 0) || !(winW > 0) || fitFrame) return { width: null, fit: 1, zoom };
  const width = Math.max(Math.round(winW), bp.tablet + 1);
  return { width, fit: Math.min(1, wrapW / width), zoom };
}

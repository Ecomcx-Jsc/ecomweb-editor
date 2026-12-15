export type FrameDevice = "desktop" | "tablet" | "mobile";
/** Bề rộng thật của từng khổ trong khung soạn: xuống dòng giống website đã đăng. */
export const FRAME_WIDTH: Record<FrameDevice, number> = { desktop: 1440, tablet: 768, mobile: 390 };
/** Thu nhỏ dưới tỉ lệ này thì chữ quá nhỏ để đọc / gõ: vẽ đúng bề rộng khung, không thu. */
export const MIN_FIT = 0.6;
/** Tỉ lệ của chế độ thu nhỏ. */
export const ZOOM_OUT = 0.5;

/**
 * Bề rộng vẽ + tỉ lệ thu của khung soạn. `wrapW` = bề rộng chỗ trống (0 = chưa đo).
 * Máy tính: 1440px, thu bằng transform cho vừa chỗ trống; chỗ quá hẹp (< MIN_FIT) thì vẽ vừa khung, không thu.
 * `width` null = theo bề rộng khung (100%).
 */
export function frameFit(device: FrameDevice, wrapW: number, zoomOut: boolean): { width: number | null; fit: number; zoom: number } {
  const w = FRAME_WIDTH[device];
  const ratio = wrapW > 0 ? Math.min(1, wrapW / w) : 1;
  const tooNarrow = device === "desktop" && ratio < MIN_FIT;
  const fit = device === "desktop" && !tooNarrow ? ratio : 1;
  return { width: tooNarrow ? null : w, fit, zoom: (zoomOut ? ZOOM_OUT : 1) * fit };
}

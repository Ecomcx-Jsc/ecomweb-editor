export type FrameDevice = "desktop" | "tablet" | "mobile";
/** Bề rộng thật của từng khổ trong khung soạn: xuống dòng giống website đã đăng. */
export const FRAME_WIDTH: Record<FrameDevice, number> = { desktop: 1440, tablet: 768, mobile: 390 };
/** Thu nhỏ dưới tỉ lệ này thì chữ quá nhỏ để đọc / gõ: vẽ đúng bề rộng khung, không thu. */
export const MIN_FIT = 0.6;
/** Tỉ lệ của chế độ thu nhỏ. */
export const ZOOM_OUT = 0.5;

/**
 * Bề rộng vẽ + tỉ lệ thu của khung soạn. `wrapW` = bề rộng chỗ trống (0 = chưa đo).
 * Máy tính: chỗ trống ≥ 1440 → vẽ 100% bề rộng, không thu (theme tự đáp ứng theo breakpoint thật);
 * hẹp hơn thì vẽ 1440 rồi thu bằng transform; quá hẹp (< MIN_FIT) thì vẽ vừa khung, không thu.
 * `width` null = theo bề rộng khung (100%).
 */
export function frameFit(device: FrameDevice, wrapW: number, zoomOut: boolean): { width: number | null; fit: number; zoom: number } {
  const w = FRAME_WIDTH[device];
  if (device === "desktop") {
    const ratio = wrapW > 0 ? Math.min(1, wrapW / w) : 1;
    if (ratio >= 1 || ratio < MIN_FIT) return { width: null, fit: 1, zoom: zoomOut ? ZOOM_OUT : 1 };
    return { width: w, fit: ratio, zoom: (zoomOut ? ZOOM_OUT : 1) * ratio };
  }
  return { width: w, fit: 1, zoom: zoomOut ? ZOOM_OUT : 1 };
}

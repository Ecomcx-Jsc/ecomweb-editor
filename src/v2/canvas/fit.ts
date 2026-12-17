export type FrameDevice = "desktop" | "tablet" | "mobile";
/** Bề rộng thật của từng khổ trong khung soạn: xuống dòng giống website đã đăng. */
export const FRAME_WIDTH: Record<FrameDevice, number> = { desktop: 1440, tablet: 768, mobile: 390 };
/** Tỉ lệ của chế độ thu nhỏ (riêng, người dùng bật). */
export const ZOOM_OUT = 0.5;
/** Breakpoint mặc định như WordPress (điện thoại ≤ 480, máy tính bảng ≤ 782); theme đè qua host.breakpoints. */
export const DEFAULT_BREAKPOINTS = { mobile: 480, tablet: 782 };

/**
 * Bề rộng vẽ + tỉ lệ thu của khung soạn. Máy tính: iframe rộng đúng bề rộng nhìn thấy (width null = 100%) nên media query
 * theo bề rộng khung thật như WordPress — không vẽ 1440 rồi scale. `zoom` chỉ còn của chế độ thu nhỏ.
 * Tablet / điện thoại: bề rộng khổ, nhưng không vượt breakpoint của khổ đó (để media query max-width của khổ luôn bật).
 */
export function frameFit(device: FrameDevice, _wrapW: number, zoomOut: boolean, bp: { mobile: number; tablet: number } = DEFAULT_BREAKPOINTS): { width: number | null; fit: number; zoom: number } {
  const zoom = zoomOut ? ZOOM_OUT : 1;
  if (device === "desktop") return { width: null, fit: 1, zoom };
  return { width: Math.min(FRAME_WIDTH[device], bp[device]), fit: 1, zoom };
}

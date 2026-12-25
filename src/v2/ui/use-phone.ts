import { useEffect, useState, useSyncExternalStore } from "react";

/** Bố cục điện thoại của trình soạn đầy đủ: cửa sổ dưới 768px. */
const PHONE = "(max-width: 767.98px)";
const query = () => (typeof window === "undefined" || !window.matchMedia ? null : window.matchMedia(PHONE));
const subscribe = (change: () => void) => { const q = query(); q?.addEventListener("change", change); return () => q?.removeEventListener("change", change); };
export const isPhone = () => !!query()?.matches;
export const usePhone = () => useSyncExternalStore(subscribe, isPhone, () => false);

/** Phần tử đang nhận phím có phải ô gõ chữ không (kể cả trong khung soạn là iframe cùng nguồn). */
function typing(el: Element | null): boolean {
  if (!el) return false;
  if (el.tagName === "IFRAME") { try { return typing((el as HTMLIFrameElement).contentDocument?.activeElement ?? null); } catch { return false; } }
  if (el.tagName === "TEXTAREA" || (el as HTMLElement).isContentEditable) return true;
  return el.tagName === "INPUT" && !/^(button|checkbox|radio|range|color|file|submit|reset)$/.test((el as HTMLInputElement).type);
}

/**
 * Bàn phím ảo đang mở: chiều cao còn thấy được (visualViewport) thấp hơn hẳn mức cao nhất đã gặp và đang gõ.
 * Trả chiều cao còn thấy được (px) khi mở, 0 khi đóng.
 */
export function useKeyboardHeight(active: boolean): number {
  const [height, setHeight] = useState(0);
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!active || !viewport) { setHeight(0); return; }
    let full = viewport.height, width = viewport.width;
    const measure = () => {
      // Xoay máy: chiều rộng đổi thì đo lại mức đầy
      if (viewport.width !== width) { width = viewport.width; full = viewport.height; }
      full = Math.max(full, viewport.height);
      setHeight(viewport.height < full * 0.75 && typing(document.activeElement) ? Math.round(viewport.height) : 0);
    };
    viewport.addEventListener("resize", measure);
    document.addEventListener("focusout", measure);
    return () => { viewport.removeEventListener("resize", measure); document.removeEventListener("focusout", measure); };
  }, [active]);
  return height;
}

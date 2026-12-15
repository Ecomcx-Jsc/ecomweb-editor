const stops = new WeakMap<HTMLElement, () => void>();

/**
 * Ref cho dải `.ecx-tabs`: thanh gạch chân trượt. Đo tab đang chọn (aria-selected / .is-active) rồi đặt --tab-x / --tab-w;
 * CSS trượt bằng transform + width. Lần đo đầu không chạy chuyển động. Dùng ref dạng hàm vì dải tab có thể mới được vẽ sau.
 */
export function slideTabs(el: HTMLElement | null) {
  if (!el || stops.has(el)) return;
  const place = () => {
    const on = el.querySelector<HTMLElement>('[aria-selected="true"], button.is-active');
    if (!on) { el.classList.remove("has-slider"); return; }
    el.style.setProperty("--tab-x", `${on.offsetLeft + 8}px`);
    el.style.setProperty("--tab-w", `${Math.max(0, on.offsetWidth - 16)}px`);
    el.classList.add("has-slider");
  };
  place();
  const raf = requestAnimationFrame(() => el.classList.add("is-slide-ready"));
  const mo = new MutationObserver(place);
  mo.observe(el, { attributes: true, attributeFilter: ["class", "aria-selected"], subtree: true, childList: true });
  const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(place);
  ro?.observe(el);
  stops.set(el, () => { cancelAnimationFrame(raf); mo.disconnect(); ro?.disconnect(); });
}

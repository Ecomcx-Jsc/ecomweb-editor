const stops = new WeakMap<HTMLElement, () => void>();

/**
 * Ref cho dải `.ecx-tabs`: thanh gạch chân trượt. Đo tab đang chọn (aria-selected / .is-active) rồi đặt --tab-x / --tab-w;
 * CSS trượt bằng transform + width. Lần đo đầu không chạy chuyển động. Dùng ref dạng hàm vì dải tab có thể mới được vẽ sau.
 */
export function slideTabs(el: HTMLElement | null) {
  if (!el || stops.has(el)) return;
  // Chỉ ghi khi giá trị đổi: ghi lại class/style của chính dải này làm MutationObserver bắn tiếp → vòng lặp vô hạn.
  const set = (name: string, value: string) => { if (el.style.getPropertyValue(name) !== value) el.style.setProperty(name, value); };
  const place = () => {
    const on = el.querySelector<HTMLElement>('[aria-selected="true"], button.is-active');
    if (!on) { if (el.classList.contains("has-slider")) el.classList.remove("has-slider"); return; }
    set("--tab-x", `${on.offsetLeft + 8}px`);
    set("--tab-w", `${Math.max(0, on.offsetWidth - 16)}px`);
    if (!el.classList.contains("has-slider")) el.classList.add("has-slider");
  };
  place();
  const raf = requestAnimationFrame(() => el.classList.add("is-slide-ready"));
  // Bỏ qua thay đổi class trên chính dải (do place / is-slide-ready gây ra); chỉ theo dõi tab con.
  const mo = new MutationObserver((list) => { if (list.some((m) => m.target !== el || m.type === "childList")) place(); });
  mo.observe(el, { attributes: true, attributeFilter: ["class", "aria-selected"], subtree: true, childList: true });
  const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(place);
  ro?.observe(el);
  stops.set(el, () => { cancelAnimationFrame(raf); mo.disconnect(); ro?.disconnect(); });
}

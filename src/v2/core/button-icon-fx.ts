/** Tuỳ chỉnh icon của Nút: xoay/lật, khoảng cách, hiệu ứng khi rê / liên tục. Mặc định (không đặt gì) = nút cũ: không class, không style. */
export const ICON_ROTATES = ["0", "90", "180", "270"] as const;
export const ICON_HOVER_FX = ["none", "slide", "bounce", "spin", "shake"] as const;
export const ICON_LOOP_FX = ["none", "spin", "pulse"] as const;
export const ICON_GAP_MAX = 32;

const pick = <T extends string>(list: readonly T[], v: unknown): T | undefined => (list.includes(String(v) as T) && String(v) !== "none" && String(v) !== "0" ? (String(v) as T) : undefined);

/** Class + biến CSS cho thẻ nút từ attrs; chỉ trả thứ khác mặc định. Chỉ có tác dụng khi nút có icon. */
export function buttonIconFx(a: Record<string, unknown>): { className: string; style: Record<string, string> } {
  if (!a.icon) return { className: "", style: {} };
  const rot = pick(ICON_ROTATES, a.iconRotate), hov = pick(ICON_HOVER_FX, a.iconHoverFx), loop = pick(ICON_LOOP_FX, a.iconLoopFx);
  const gap = Number(a.iconGap);
  const hasGap = a.iconGap != null && a.iconGap !== "" && Number.isFinite(gap);
  const className = [rot && `ecx-ifx-r${rot}`, a.iconFlip === true && "ecx-ifx-flip", hov && `ecx-ifx-h-${hov}`, loop && `ecx-ifx-l-${loop}`, hasGap && "ecx-ifx-gap"].filter(Boolean).join(" ");
  return { className, style: hasGap ? { "--ecx-ifx-gap": `${Math.min(ICON_GAP_MAX, Math.max(0, Math.round(gap)))}px` } : {} };
}

/** CSS dùng chung (khung soạn, ô xem trước, website): chỉ transform/opacity; reduced-motion tắt hết. */
export const BUTTON_ICON_FX_CSS = `
@keyframes ecx-ifx-slide { to { transform: translateX(.3em); } }
@keyframes ecx-ifx-bounce { 0%,100% { transform: translateY(0); } 40% { transform: translateY(-.35em); } 70% { transform: translateY(.05em); } }
@keyframes ecx-ifx-spin { to { transform: rotate(360deg); } }
@keyframes ecx-ifx-shake { 0%,100% { transform: translateX(0); } 20% { transform: translateX(-.15em) rotate(-12deg); } 40% { transform: translateX(.15em) rotate(12deg); } 60% { transform: translateX(-.1em) rotate(-8deg); } 80% { transform: translateX(.1em) rotate(8deg); } }
@keyframes ecx-ifx-pulse { 0%,100% { transform: scale(1); opacity: 1; } 50% { transform: scale(1.25); opacity: .7; } }
.ecx-button.ecx-ifx-r90 > .ecx-widget-icon { rotate: 90deg; }
.ecx-button.ecx-ifx-r180 > .ecx-widget-icon { rotate: 180deg; }
.ecx-button.ecx-ifx-r270 > .ecx-widget-icon { rotate: 270deg; }
.ecx-button.ecx-ifx-flip > .ecx-widget-icon { scale: -1 1; }
.ecx-button.ecx-ifx-gap:not(.is-icon-reveal) { gap: var(--ecx-ifx-gap) !important; }
.ecx-button.ecx-ifx-h-slide:hover > .ecx-widget-icon { animation: ecx-ifx-slide .3s ease forwards; }
.ecx-button.ecx-ifx-h-bounce:hover > .ecx-widget-icon { animation: ecx-ifx-bounce .6s ease; }
.ecx-button.ecx-ifx-h-spin:hover > .ecx-widget-icon { animation: ecx-ifx-spin .6s ease; }
.ecx-button.ecx-ifx-h-shake:hover > .ecx-widget-icon { animation: ecx-ifx-shake .5s ease; }
.ecx-button.ecx-ifx-l-spin > .ecx-widget-icon { animation: ecx-ifx-spin 1s linear infinite; }
.ecx-button.ecx-ifx-l-pulse > .ecx-widget-icon { animation: ecx-ifx-pulse 1.4s ease-in-out infinite; }
.ecx-ifx-demo { display: inline-flex; width: 28px; height: 28px; align-items: center; justify-content: center; color: #1a597b; }
.ecx-ifx-demo svg { width: 20px; height: 20px; }
.ecx-ifx-demo.is-slide svg { animation: ecx-ifx-slide .7s ease infinite alternate; }
.ecx-ifx-demo.is-bounce svg { animation: ecx-ifx-bounce 1s ease infinite; }
.ecx-ifx-demo.is-spin svg { animation: ecx-ifx-spin 1.2s ease infinite; }
.ecx-ifx-demo.is-shake svg { animation: ecx-ifx-shake .8s ease infinite; }
.ecx-ifx-demo.is-pulse svg { animation: ecx-ifx-pulse 1.4s ease-in-out infinite; }
.ecx-ifx-demo.is-loop-spin svg { animation: ecx-ifx-spin 1s linear infinite; }
@media (prefers-reduced-motion: reduce) {
  .ecx-button[class*="ecx-ifx-"] > .ecx-widget-icon, .ecx-ifx-demo svg { animation: none !important; }
}
`;

import { motionBlocks, previewMotion } from "../canvas/scroll-motion";
import type { AiRunContext } from "./run-ops";

const DEVICES = ["desktop", "tablet", "mobile"] as const;

/** Những việc người dùng bấm để XEM mà không đổi bài: cuộn tới khối ("go"), chạy thử hiệu ứng ("play"), đổi khổ máy ("device"). */
export function showOnPage(ctx: AiRunContext, o: Record<string, unknown>): { ids?: string[]; note?: string; reason?: string } {
  const en = ctx.labels?.lang === "en", ui = ctx.ui;
  const asked = (Array.isArray(o.ids) ? o.ids : o.id ? [o.id] : []).filter((x): x is string => typeof x === "string");
  if (asked.some((id) => !ctx.store.locate(id))) return { reason: en ? "Block not found." : "không tìm thấy khối" };
  if (o.do === "device") {
    const device = DEVICES.find((d) => d === o.device);
    if (!device) return { reason: "device: desktop, tablet, mobile" };
    ui?.setDevice?.(device);
    return { note: en ? `Showing the ${device} layout` : `Đang xem khổ ${device}` };
  }
  const go = (id: string) => ui?.blockEl?.(id)?.scrollIntoView?.({ block: "center", behavior: "instant" });
  if (o.do === "go") {
    if (!asked.length) return { reason: en ? "Say which block." : "thiếu id khối" };
    go(asked[0]);
    return { ids: asked, note: en ? "Scrolled to it" : "Đã cuộn tới khối" };
  }
  if (o.do !== "play") return { reason: "do: go, play, device" };
  const list = motionBlocks(ctx.store, asked.length ? asked : undefined);
  if (!list.length) return { reason: en ? "This block has no entrance effect yet." : "khối này chưa đặt hiệu ứng khi cuộn tới" };
  // Khối đầu trong bài rồi chạy những khối đang thấy được: khối ở xa sẽ tự chạy khi cuộn tới
  go(list[0].id);
  ui?.canvasDoc?.defaultView?.requestAnimationFrame(() => list.forEach((x) => previewMotion(ui.blockEl(x.id), x.motion)));
  return { ids: list.map((x) => x.id), note: en ? `Played the effect on ${list.length} block(s)` : `Đã chạy hiệu ứng của ${list.length} khối` };
}

import type { KeyboardEvent } from "react";

/** Mũi tên / Home / End trong role=radiogroup và role=tablist: chuyển focus sang mục kế và chọn luôn (WAI-ARIA). Gắn ở phần tử cha (uỷ quyền sự kiện). */
export function rovingKeys(e: KeyboardEvent<HTMLElement>) {
  if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
  const t = e.target as HTMLElement;
  const role = t.getAttribute?.("role");
  if (role !== "radio" && role !== "tab") return;
  const group = t.closest<HTMLElement>(role === "radio" ? "[role=radiogroup]" : "[role=tablist]");
  if (!group) return;
  const items = [...group.querySelectorAll<HTMLElement>(`[role=${role}]`)].filter((b) => !(b as HTMLButtonElement).disabled && b.closest(role === "radio" ? "[role=radiogroup]" : "[role=tablist]") === group);
  const i = items.indexOf(t);
  if (i < 0) return;
  const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
  if (!step && e.key !== "Home" && e.key !== "End") return;
  e.preventDefault();
  const next = items[e.key === "Home" ? 0 : e.key === "End" ? items.length - 1 : (i + step + items.length) % items.length];
  next?.focus();
  // Bấm sau khi vẽ lại có thể thay phần tử → giữ focus theo vị trí
  if (next && next.getAttribute("aria-checked") !== "true" && next.getAttribute("aria-selected") !== "true") next.click();
}

/** Roving tabindex bằng prop: mục chọn 0, còn lại -1; chưa chọn mục nào thì mục đầu. */
export const tab0 = (on: boolean, i: number, anyOn = true) => (on || (!anyOn && i === 0) ? 0 : -1);

/** Ô số: ↑/↓ ±1, Shift+↑/↓ và PageUp/PageDown ±10, Home/End về min/max. Thanh trượt: Shift+mũi tên ±10 bước. */
export function numberKeys(e: KeyboardEvent<HTMLElement>) {
  const el = e.target as HTMLInputElement;
  if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || el.tagName !== "INPUT" || (el.type !== "number" && el.type !== "range")) return;
  const min = el.min === "" ? -Infinity : Number(el.min), max = el.max === "" ? Infinity : Number(el.max);
  const cur = Number(el.value) || 0;
  const one = el.type === "range" ? Number(el.step) || 1 : 1;
  let next: number | null = null;
  if (el.type === "number" || e.shiftKey) {
    if (e.key === "ArrowUp" || e.key === "ArrowRight") next = cur + (e.shiftKey ? 10 : 1) * one;
    else if (e.key === "ArrowDown" || e.key === "ArrowLeft") next = cur - (e.shiftKey ? 10 : 1) * one;
  }
  if (el.type === "number") {
    if (e.key === "PageUp") next = cur + 10; else if (e.key === "PageDown") next = cur - 10;
    else if (e.key === "Home" && isFinite(min)) next = min; else if (e.key === "End" && isFinite(max)) next = max;
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") next = null; // để con trỏ trong ô di chuyển
  }
  if (next == null) return;
  e.preventDefault();
  const v = String(Math.min(max, Math.max(min, Math.round(next * 1e6) / 1e6)));
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, v);
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

const TB_ITEMS = ".ecx-tool-group button:not(:disabled), .ecx-tool-group [role=button]:not([aria-disabled=true])";
const tbItems = (bar: HTMLElement) => [...bar.querySelectorAll<HTMLElement>(TB_ITEMS)].filter((b) => !b.closest(".ecx-menu"));
const tbObs = new WeakMap<HTMLElement, MutationObserver>();

/** Roving tabindex cho role=toolbar (WAI-ARIA): một điểm dừng Tab (nút vừa focus, mặc định nút đầu), còn lại -1. Dùng làm `ref`; theo dõi DOM vì các nhóm nút tự vẽ lại. */
export function toolbarRef(bar: HTMLElement | null) {
  if (!bar || tbObs.has(bar)) return;
  let stop = false;
  const sync = () => {
    const items = tbItems(bar);
    const cur = items.find((b) => b.dataset.ecxRoving === "1") ?? items[0];
    stop = true;
    items.forEach((b) => { const want = b === cur ? "0" : "-1"; if (b.getAttribute("tabindex") !== want) b.setAttribute("tabindex", want); });
    obs.takeRecords(); stop = false;
  };
  const obs = new MutationObserver(() => { if (!stop) sync(); });
  obs.observe(bar, { childList: true, subtree: true });
  bar.addEventListener("focusin", (e) => {
    const t = (e.target as HTMLElement).closest<HTMLElement>("button");
    if (!t || t.closest(".ecx-menu") || !tbItems(bar).includes(t)) return;
    bar.querySelectorAll("[data-ecx-roving]").forEach((b) => b.removeAttribute("data-ecx-roving"));
    t.dataset.ecxRoving = "1"; sync();
  });
  tbObs.set(bar, obs);
  sync();
}

/** ←/→ giữa các nút, Home/End về đầu/cuối thanh. Trả về true nếu đã xử lý. */
export function toolbarKeys(e: KeyboardEvent<HTMLElement>): boolean {
  if (e.altKey || e.ctrlKey || e.metaKey || (e.target as HTMLElement).closest(".ecx-menu")) return false;
  const items = tbItems(e.currentTarget);
  const i = items.indexOf(e.target as HTMLElement);
  if (i < 0) return false;
  const j = e.key === "ArrowRight" ? (i + 1) % items.length : e.key === "ArrowLeft" ? (i - 1 + items.length) % items.length : e.key === "Home" ? 0 : e.key === "End" ? items.length - 1 : -1;
  if (j < 0) return false;
  e.preventDefault();
  items[j].focus();
  return true;
}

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

const selected = (b: Element) => b.getAttribute("aria-checked") === "true" || b.getAttribute("aria-selected") === "true";

/** Roving tabindex: mục đang chọn tabIndex=0, còn lại -1 (không có mục chọn thì mục đầu) → Tab vào nhóm 1 lần. Thêm aria-value* cho thanh trượt. */
function syncA11y(root: ParentNode) {
  root.querySelectorAll<HTMLElement>("[role=radiogroup], [role=tablist]").forEach((g) => {
    if (g.closest("[contenteditable]")) return;
    const role = g.getAttribute("role") === "tablist" ? "tab" : "radio";
    const items = [...g.querySelectorAll<HTMLElement>(`[role=${role}]`)].filter((b) => b.closest("[role=radiogroup], [role=tablist]") === g && !(b as HTMLButtonElement).disabled);
    if (!items.length) return;
    const on = items.find(selected) ?? items[0];
    for (const b of items) { const v = b === on ? "0" : "-1"; if (b.getAttribute("tabindex") !== v) b.setAttribute("tabindex", v); }
  });
  root.querySelectorAll<HTMLInputElement>("input[type=range]").forEach((r) => {
    for (const [a, v] of [["aria-valuenow", r.value], ["aria-valuemin", r.min || "0"], ["aria-valuemax", r.max || "100"]]) if (r.getAttribute(a) !== v) r.setAttribute(a, v);
  });
}

/** Gắn đồng bộ a11y cho toàn tài liệu; trả hàm gỡ. */
export function installA11ySync(): () => void {
  let raf = 0;
  const run = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => syncA11y(document)); };
  const mo = new MutationObserver(run);
  mo.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["aria-checked", "aria-selected", "value"] });
  document.addEventListener("input", run, true);
  run();
  return () => { mo.disconnect(); document.removeEventListener("input", run, true); cancelAnimationFrame(raf); };
}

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

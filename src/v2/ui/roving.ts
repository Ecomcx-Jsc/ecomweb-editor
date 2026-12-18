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

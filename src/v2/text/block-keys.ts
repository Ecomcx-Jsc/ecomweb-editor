import type { EditorStore } from "../core/store";
import { now, richViews } from "./rich-text";

/** Phím như Word / Google Docs: Ctrl+Alt+1…6 cấp tiêu đề, Ctrl+Alt+0 đoạn văn, Ctrl+Shift+L / E / R căn lề. Chạy cho khối đang gõ, các khối đang chọn hoặc vùng bôi đen. */
export function blockKey(store: EditorStore, e: KeyboardEvent, canAlign: (type: string) => boolean): boolean {
  if (!(e.metaKey || e.ctrlKey) || e.getModifierState?.("AltGraph")) return false;
  const level = e.altKey && !e.shiftKey ? /^(?:Digit|Numpad)([0-6])$/.exec(e.code)?.[1] : undefined;
  const align = e.shiftKey && !e.altKey ? ({ KeyL: "left", KeyE: "center", KeyR: "right" } as Record<string, string>)[e.code] : undefined;
  if (level === undefined && !align) return false;
  const { range, selection } = store.getState();
  const ids = (range ? store.rangeBlockIds() : [...store.currentIds]).filter((id) => {
    const type = store.block(id)?.type ?? "";
    return store.modeOf(id) !== "disabled" && (align ? canAlign(type) : type === "paragraph" || type === "heading");
  });
  if (!ids.length) return false;
  const run = () => {
    if (align) store.setAttrs(ids, { textAlign: align });
    else store.setType(ids, level === "0" ? "paragraph" : "heading", level === "0" ? {} : { level: Number(level) });
  };
  // Đổi thẻ (p → h2) dựng lại ô gõ: đặt con trỏ về đúng chỗ cũ
  const sel = selection.editing ? richViews.get(selection.editing)?.state.selection : undefined;
  now(() => store.batch(() => {
    if (range) store.keepRange(run); else run();
    if (sel && selection.editing) store.focusText(selection.editing, sel.anchor, sel.head);
  }));
  return true;
}

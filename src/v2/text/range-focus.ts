/** Rời ô gõ, focus về khung soạn (phím của vùng bôi đen do khung soạn xử lý), bỏ vùng chọn của trình duyệt. */
export function leaveFields(doc: Document) {
  const active = doc.activeElement as HTMLElement | null;
  if (active?.isContentEditable || active?.getAttribute("contenteditable") === "true") active.blur();
  doc.getSelection()?.removeAllRanges();
  doc.querySelector<HTMLElement>(".ecx-canvas-root")?.focus({ preventScroll: true });
}

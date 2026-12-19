/** Chừa chỗ cho hộp AI nổi: đẩy khối kế tiếp xuống (margin) để hộp không đè chữ; trả hàm trả lại giá trị cũ. */
export function reserveSpace(el: HTMLElement, px: number, side: "bottom" | "top"): () => void {
  const prop = side === "bottom" ? "marginBottom" : "marginTop";
  const before = el.style[prop];
  el.style[prop] = `${Math.max(0, Math.ceil(px))}px`;
  return () => { el.style[prop] = before; };
}

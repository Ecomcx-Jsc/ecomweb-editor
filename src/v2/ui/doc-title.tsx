import { useLayoutEffect, useRef } from "react";
import { useEditor } from "../context";
import { makeBlock } from "../core/model";

const flat = (s: string) => s.replace(/\s*[\r\n]+\s*/g, " ");

/**
 * Tiêu đề bài trong khung soạn: một <h1> thật (contenteditable) nên kế thừa kiểu h1 / titleClassName của theme.
 * Enter → xuống khối đầu tiên (tài liệu trống thì tạo đoạn văn). Không xuống dòng, dán chỉ nhận text/plain.
 */
export function DocTitle({ value, onChange, placeholder, autoFocus }: { value: string; onChange(v: string): void; placeholder?: string; autoFocus?: boolean }) {
  const { store, host } = useEditor();
  const ref = useRef<HTMLHeadingElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const composing = useRef(false);
  // Firefox cũ không có plaintext-only → "true" (dán đã chặn HTML ở onPaste).
  useLayoutEffect(() => { const el = ref.current!; if (el.contentEditable !== "plaintext-only") el.contentEditable = "true"; }, []);
  // value → DOM chỉ khi khác (không ghi đè khi đang gõ / đang soạn IME), giữ con trỏ ở cuối nếu đang focus.
  useLayoutEffect(() => {
    const el = ref.current!;
    if (composing.current || el.textContent === value) return;
    el.textContent = value;
    const doc = el.ownerDocument;
    if (doc.activeElement === el && value) { const r = doc.createRange(); r.selectNodeContents(el); r.collapse(false); const s = doc.defaultView!.getSelection(); s?.removeAllRanges(); s?.addRange(r); }
  }, [value]);
  // Theme không có kiểu h1 (Tailwind reset) và không khai titleClassName → cỡ tính toán ≤ nội dung → bật dự phòng CSS (2em/700/1.2).
  useLayoutEffect(() => {
    const el = ref.current!, doc = el.ownerDocument, win = doc.defaultView!;
    const check = () => {
      // Tiêu đề nằm NGOÀI vùng nội dung (header của khung soạn) → tự kế thừa từ <body> như website. Chỉ khi bị đặt trong vùng nội dung (before) mới chép chữ của <body> để khỏi nhận class nội dung (vd text-lg).
      const body = win.getComputedStyle(doc.body);
      if (wrap.current!.closest(".ecx-canvas-root")) for (const p of ["font-family", "font-size", "font-weight", "line-height", "letter-spacing", "color", "text-transform", "text-align"]) wrap.current!.style.setProperty(p, body.getPropertyValue(p));
      el.removeAttribute("data-ecx-fb");
      const base = parseFloat(body.fontSize);
      if (!(parseFloat(win.getComputedStyle(el).fontSize) >= base * 1.35)) el.setAttribute("data-ecx-fb", "");
    };
    check();
    doc.addEventListener("load", check, true);
    doc.fonts?.addEventListener?.("loadingdone", check);
    const mo = new MutationObserver(check);
    mo.observe(doc.head, { childList: true, subtree: true, characterData: true });
    return () => { mo.disconnect(); doc.removeEventListener("load", check, true); doc.fonts?.removeEventListener?.("loadingdone", check); };
  }, [host.titleClassName]);
  useLayoutEffect(() => { if (autoFocus) ref.current?.focus(); }, [autoFocus]);
  return (
    <div ref={wrap} className="ecx-doc-title-wrap">
    <h1 ref={ref} className={["ecx-doc-title", host.titleClassName].filter(Boolean).join(" ")} contentEditable="plaintext-only" suppressContentEditableWarning
      role="textbox" aria-multiline="false" aria-label={placeholder} data-placeholder={placeholder} spellCheck
      onFocus={() => store.clearSelection()}
      onCompositionStart={() => { composing.current = true; }}
      onCompositionEnd={(e) => { composing.current = false; onChange(flat(e.currentTarget.textContent ?? "")); }}
      onInput={(e) => {
        const el = e.currentTarget;
        if (!el.textContent) el.textContent = ""; // bỏ <br> thừa để :empty (placeholder) hoạt động
        onChange(flat(el.textContent));
      }}
      onPaste={(e) => {
        e.preventDefault();
        const t = flat(e.clipboardData.getData("text/plain")).trim();
        if (t) e.currentTarget.ownerDocument.execCommand("insertText", false, t);
      }}
      onKeyDown={(e) => {
        if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
        e.preventDefault();
        if (e.shiftKey) return;
        const rootId = store.getState().rootId;
        const first = store.getState().docs[rootId].blocks[0];
        if (first?.inline) store.focusText(first.id, 0);
        else store.insert(rootId, null, 0, [makeBlock("paragraph")]);
      }} />
    </div>
  );
}

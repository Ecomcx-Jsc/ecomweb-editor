import { useLayoutEffect, useRef } from "react";
import { useEditor } from "../context";
import { makeBlock } from "../core/model";

/**
 * Ô tiêu đề của tài liệu đặt trong khung soạn (truyền vào Canvas `before`): mang kiểu chữ tiêu đề của theme.
 * Enter → xuống khối đầu tiên (tài liệu trống thì tạo đoạn văn).
 */
export function DocTitle({ value, onChange, placeholder, autoFocus }: { value: string; onChange(v: string): void; placeholder?: string; autoFocus?: boolean }) {
  const { store, host } = useEditor();
  const titleClass = host.titleClassName;
  const ref = useRef<HTMLTextAreaElement>(null);
  // Cao theo nội dung (tiêu đề dài xuống dòng). CSS / phông của website nạp sau → đo lại khi nạp xong và khi đổi bề rộng,
  // không thì ô giữ chiều cao đo bằng phông mặc định và cắt mất nửa dòng chữ.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    // Kiểu của h1 theme: đo bằng một <h1> ẩn đặt ngoài vùng nội dung (như tiêu đề ngoài website) rồi áp lên ô nhập — không bọc textarea
    // bằng <h1> (A11Y-5). Tiêu đề thành chữ to, đậm, đúng phông của website, tách khỏi đoạn văn bên dưới.
    const probe = el.ownerDocument.createElement("h1");
    if (titleClass) probe.className = titleClass;
    probe.setAttribute("aria-hidden", "true");
    probe.style.cssText = "position:absolute;visibility:hidden;pointer-events:none;margin:0;padding:0;width:100%;left:0;top:0";
    probe.textContent = "A";
    el.ownerDocument.body.appendChild(probe);
    const doc = el.ownerDocument;
    const typo = () => {
      const c = el.ownerDocument.defaultView!.getComputedStyle(probe);
      for (const k of ["fontFamily", "fontSize", "fontWeight", "fontStyle", "lineHeight", "letterSpacing", "textTransform", "color"] as const) el.style[k] = c[k];
      // Cỡ đo được < 1.35× cỡ nội dung → theme không có kiểu h1 toàn cục (Tailwind: kiểu nằm ở class) → dự phòng 2em/700/1.2.
      const base = parseFloat(doc.defaultView!.getComputedStyle(el.parentElement!.parentElement ?? el.parentElement!).fontSize);
      if (!(parseFloat(c.fontSize) >= base * 1.35)) { el.style.fontSize = `${base * 2}px`; el.style.lineHeight = "1.2"; if (Number(c.fontWeight) < 600) el.style.fontWeight = "700"; }
      else if (Number(c.fontWeight) < 600) el.style.fontWeight = "700";
    };
    const fit = () => { typo(); el.style.height = "auto"; el.style.height = `${el.scrollHeight}px`; };
    fit();
    let width = el.clientWidth;
    const ro = new ResizeObserver(() => { if (el.clientWidth !== width) { width = el.clientWidth; fit(); } });
    ro.observe(el);
    doc.addEventListener("load", fit, true); // <link rel=stylesheet> của website
    doc.fonts?.addEventListener?.("loadingdone", fit);
    const mo = new MutationObserver(fit); // <style> thêm / đổi trong head
    mo.observe(doc.head, { childList: true, subtree: true, characterData: true });
    return () => { probe.remove(); ro.disconnect(); mo.disconnect(); doc.removeEventListener("load", fit, true); doc.fonts?.removeEventListener?.("loadingdone", fit); };
  }, [value, titleClass]);
  useLayoutEffect(() => { if (autoFocus) ref.current?.focus(); }, [autoFocus]);
  return (
    <div className={["ecx-doc-title", titleClass].filter(Boolean).join(" ")} role="heading" aria-level={1}>
      <textarea ref={ref} className="ecx-doc-title-input" rows={1} value={value} placeholder={placeholder} aria-label={placeholder}
        onChange={(e) => onChange(e.target.value.replace(/\n/g, " "))}
        onFocus={() => store.clearSelection()}
        onKeyDown={(e) => {
          if (e.key !== "Enter") return;
          e.preventDefault();
          const rootId = store.getState().rootId;
          const first = store.getState().docs[rootId].blocks[0];
          if (first?.inline) store.focusText(first.id, 0);
          else store.insert(rootId, null, 0, [makeBlock("paragraph")]);
        }} />
    </div>
  );
}

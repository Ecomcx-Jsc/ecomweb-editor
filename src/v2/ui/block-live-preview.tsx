import { CONTENT_VERSION } from "@ecomcx/ecomweb-content";
import { useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { useEditor, type EditorContextValue } from "../context";
import { docFromBlocks, type BNode } from "../core/model";

/**
 * Xem trước thật của khối khi rê chuột ở bảng chèn: vẽ đúng khối mẫu sẽ được chèn bằng khung soạn chỉ xem (giống thư viện mẫu),
 * nên đồng hồ chạy, thẻ, tab… hiện y như sau khi chèn. Đợi một nhịp để rê qua nhanh không dựng khung.
 */
type PreviewValue = { version: number; blocks: unknown[] };
type PreviewRenderer = (ctx: EditorContextValue, value: PreviewValue) => ReactNode;
let moduleRenderer: PreviewRenderer | null = null;
/** Tầng editor đăng ký cách vẽ khung xem trước ngay khi nạp module (ui không import editor): không phụ thuộc lúc gán trong render. */
export function setPreviewRenderer(r: PreviewRenderer) { moduleRenderer = r; }

export function LiveBlockPreview({ id, create }: { id: string; create(): BNode }) {
  const ctx = useEditor();
  const render = moduleRenderer ? (v: PreviewValue) => moduleRenderer!(ctx, v) : ctx.ui.renderPreview;
  const [on, setOn] = useState(false);
  useEffect(() => { setOn(false); const t = setTimeout(() => setOn(true), 160); return () => clearTimeout(t); }, [id]);
  const value = useMemo(() => { try { return { version: CONTENT_VERSION, blocks: [{ type: "richtext", data: docFromBlocks([create()]) }] }; } catch (e) { console.warn("[ecomweb-editor] xem trước khối lỗi", id, e); return null; } }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!render || !value) return null;
  return (
    <div className="ecx-block-preview-live" aria-hidden="true">
      {on && <div className="ecx-block-preview-live-inner ecx-lib-preview-inner" style={{ width: 440, transform: `scale(${288 / 440})`, marginTop: -28, height: 190 / (288 / 440) + 28 }}>{render(value)}</div>}
    </div>
  );
}

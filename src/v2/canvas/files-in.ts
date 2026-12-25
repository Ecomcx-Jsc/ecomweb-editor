import { useEffect } from "react";
import type { MediaItem, MediaKind } from "../../shared/types";
import { useEditor, type EditorContextValue } from "../context";
import { freshWithDefaults } from "../core/block-presets";
import { makeBlock, type BNode } from "../core/model";
import { mediaAttrs } from "../core/media";
import { targetAt } from "./dnd";

/**
 * Tệp từ máy vào thẳng bài: dán ảnh (chụp màn hình), kéo tệp thả vào khung soạn → tải lên thư viện rồi thành khối.
 * Ô thả của khối trống (ảnh, video…) tự nhận trước. Thả ở đâu trong trình soạn trình duyệt cũng không mở tệp đè lên trang (mất bài).
 */
const kindOf = (mime: string): MediaKind => (/^(image|video|audio)\//.exec(mime)?.[1] as MediaKind | undefined) ?? "file";
const hasFiles = (d: DataTransfer | null) => !!d && [...d.types].includes("Files");

/** Nhiều ảnh → một Gallery ở chỗ ảnh đầu tiên; tệp khác → mỗi tệp một khối. */
function blocksOf(items: MediaItem[], has: (type: string) => boolean): BNode[] {
  const images = has("gallery") ? items.filter((m) => kindOf(m.mimeType) === "image") : [];
  const made = items.flatMap((m) => {
    const kind = kindOf(m.mimeType);
    if (!has(kind)) return []; // tài liệu không có loại khối này (vd mẫu thư)
    if (kind !== "image" || images.length < 2) return [makeBlock(kind, mediaAttrs(kind, [m]))];
    return m === images[0] ? [makeBlock("gallery", mediaAttrs("gallery", images))] : [];
  });
  return freshWithDefaults(made) as BNode[];
}

/** Tải lên rồi gọi `place`; lỗi thì báo, bài không đổi. */
async function bringIn({ host, labels, registry }: EditorContextValue, all: File[], place: (nodes: BNode[]) => void) {
  const has = (type: string) => !!registry.get(type), files = all.filter((f) => has(kindOf(f.type)));
  if (!host.media?.upload || !files.length) return;
  host.notify?.(labels.uploading);
  try {
    const items = await host.media.upload(files);
    const nodes = blocksOf(items, has);
    if (nodes.length) place(nodes);
  } catch (e) { host.notify?.((e as Error).message, "error"); }
}

export function useFilesIn(doc: Document, readOnly?: boolean) {
  const ctx = useEditor();
  const { store, ui, host } = ctx;
  useEffect(() => {
    if (readOnly) return;
    const canUpload = () => !!host.media?.upload;
    const atEnd = (docId: string, nodes: BNode[]) => store.insert(docId, null, store.getState().docs[docId].blocks.length, nodes);
    const onPaste = (e: ClipboardEvent) => {
      const data = e.clipboardData, files = [...(data?.files ?? [])];
      if (!data || !files.length || !canUpload()) return;
      // Word, Excel, Google Docs gửi kèm ảnh chụp của chính phần chữ: lấy chữ
      const html = data.getData("text/html");
      if (data.getData("text/plain").trim() || new DOMParser().parseFromString(html, "text/html").body.textContent?.trim()) return;
      const { editing, ids } = store.getState().selection;
      const anchor = editing ?? ids[ids.length - 1], docId = store.activeDocId;
      e.preventDefault(); e.stopPropagation();
      void bringIn(ctx, files, (nodes) => { if (anchor && store.locate(anchor)) store.insertAfter(anchor, nodes); else atEnd(docId, nodes); });
    };
    const inCanvas = (e: DragEvent) => (e.target as Node | null)?.ownerDocument === doc;
    const spot = (e: DragEvent) => {
      const f = ui.canvasFrame?.getBoundingClientRect();
      if (!f || !inCanvas(e) || !canUpload()) return null;
      const scale = f.width / (ui.canvasFrame!.offsetWidth || f.width) || 1;
      return { x: f.left + e.clientX * scale, y: f.top + e.clientY * scale };
    };
    const ownZone = (e: DragEvent) => !!(e.target as Element | null)?.closest?.(".ecx-ph-drop");
    const onOver = (e: DragEvent) => {
      if (!hasFiles(e.dataTransfer)) return;
      e.preventDefault();
      const p = ownZone(e) ? null : spot(e);
      ui.setDrag(p && { ids: [], newType: "image", ...p, target: targetAt(ctx, p.x, p.y, ["image"]) });
    };
    const onLeave = (e: DragEvent) => { if (hasFiles(e.dataTransfer) && !e.relatedTarget) ui.setDrag(null); };
    const onDrop = (e: DragEvent) => {
      if (!hasFiles(e.dataTransfer)) return;
      const taken = e.defaultPrevented;
      e.preventDefault();
      ui.setDrag(null);
      const p = taken || ownZone(e) ? null : spot(e), t = p && targetAt(ctx, p.x, p.y, ["image"]);
      if (!t) return;
      // Bài có thể đổi trong lúc tải: nhớ hai khối kề, không nhớ số thứ tự
      const around = (t.parentId ? store.block(t.parentId)?.content : store.getState().docs[t.docId].blocks) ?? [];
      const before = around[t.index - 1]?.id, after = around[t.index]?.id;
      void bringIn(ctx, [...e.dataTransfer!.files], (nodes) => {
        const prev = before ? store.locate(before) : null, next = after ? store.locate(after) : null, near = prev ?? next;
        if (near) store.insert(near.docId, near.parent?.id ?? null, near.index + (prev ? 1 : 0), nodes);
        else if (t.parentId && store.block(t.parentId)) store.insert(t.docId, t.parentId, 0, nodes);
        else atEnd(t.docId, nodes);
      });
    };
    doc.addEventListener("paste", onPaste, true);
    for (const d of new Set([doc, document])) { d.addEventListener("dragover", onOver); d.addEventListener("dragleave", onLeave); d.addEventListener("drop", onDrop); }
    return () => {
      doc.removeEventListener("paste", onPaste, true);
      for (const d of new Set([doc, document])) { d.removeEventListener("dragover", onOver); d.removeEventListener("dragleave", onLeave); d.removeEventListener("drop", onDrop); }
    };
  }, [doc, readOnly, ctx, store, ui, host]);
}

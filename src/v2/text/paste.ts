import { markdownToNodes } from "../core/markdown";
import { embedInfo, type RichNode } from "@ecomcx/ecomweb-content";
import type { EditorView } from "prosemirror-view";
import type { EditorContextValue } from "../context";
import { isUrl } from "../../shared/paste";
import { BLOCKS_MIME, insertBlocksAtCaret, pasteIntoTable, pastedGrid, pastedHtml, textToRich } from "../core/clipboard";
import { fromRich, inlineLength, makeBlock, type BNode } from "../core/model";

/** Dán vào ô gõ: chữ có định dạng ở lại trong khối, nhiều khối thì tách khối tại con trỏ (lõi phân tích ở core/clipboard). */
export function pasteIntoBlock(ctx: EditorContextValue, blockId: string, view: EditorView, event: ClipboardEvent): boolean {
  const data = event.clipboardData;
  if (!data) return false;
  const { store, registry } = ctx;
  const block = store.block(blockId);
  if (!block) return false;
  const type = registry.get(block.type);
  const { from, to } = view.state.selection;
  const place = (nodes: BNode[]) => { if (!pasteIntoTable(store, blockId, nodes)) insertBlocksAtCaret(store, blockId, from, to, nodes); return true; };
  // Dán chữ tại chỗ: một bước hoàn tác riêng, không gộp vào đợt gõ ngay trước / sau
  const inline = (content: RichNode[]) => {
    const doc = view.state.schema.nodeFromJSON({ type: "doc", content: content.map((n) => toPm(view, n)) });
    store.breakMerge();
    view.dispatch(view.state.tr.replaceWith(from, to, doc.content));
    store.breakMerge();
    return true;
  };

  const json = data.getData(BLOCKS_MIME);
  if (json) {
    try {
      const nodes = (JSON.parse(json) as RichNode[]).map(fromRich);
      if (nodes.length) return place(nodes);
    } catch { /* clipboard hỏng: dán như chữ */ }
  }
  const text = data.getData("text/plain");
  // Khối mã: chỉ dán chữ thuần
  if (type?.multiline || type?.plain) {
    if (!text) return false;
    view.dispatch(view.state.tr.insertText(text));
    return true;
  }
  // Dán đường dẫn lên chữ đang bôi đen → liên kết
  if (text && isUrl(text) && from !== to) {
    view.dispatch(view.state.tr.addMark(from, to, view.state.schema.marks.link.create({ href: text.trim() })));
    return true;
  }
  // Đường dẫn trong đoạn trống → khối nhúng / ảnh
  if (text && isUrl(text) && block.type === "paragraph" && !inlineLength(block.inline)) {
    const url = text.trim();
    const node = /\.(png|jpe?g|gif|webp|avif|svg)(\?|$)/i.test(url) ? makeBlock("image", { src: url }) : embedInfo(url) ? makeBlock("embed", { url }) : null;
    if (node) { store.replace(blockId, [node], { select: { ids: [node.id], editing: null }, caret: null }); return true; }
  }
  const html = data.getData("text/html");
  if (html) {
    const rich = pastedHtml(html);
    // Một đoạn văn: dán chữ có định dạng tại chỗ
    if (rich.length > 1 || (rich.length === 1 && rich[0].type !== "paragraph")) return place(rich.map(fromRich));
    if (rich.length === 1) return inline(rich[0].content ?? []);
  }
  if (text) {
    const grid = pastedGrid(text);
    if (grid) return place(grid.map(fromRich));
    // Một ô / một dòng chép từ bảng tính kèm xuống dòng ở cuối: không thành dòng trống
    const plain = text.replace(/[\r\n]+$/, "");
    const markdown = markdownToNodes(plain, true);
    if (markdown.length === 1 && markdown[0].type === "paragraph") return inline(markdown[0].content ?? []);
    const rich = markdown.length ? markdown : textToRich(plain);
    if (markdown.length || rich.length > 1) return place(rich.map(fromRich));
    if (plain !== text && rich.length === 1) return inline(rich[0].content ?? []);
  }
  // ProseMirror dán ngay sau đây: tách khỏi đợt gõ trước và sau để hoàn tác một lần chỉ bỏ phần dán
  store.breakMerge();
  queueMicrotask(() => store.breakMerge());
  return false;
}

/** RichNode inline → JSON của inlineSchema (định dạng lạ bỏ qua khi dán). */
function toPm(view: EditorView, n: RichNode): Record<string, unknown> {
  if (n.type === "text") {
    const marks = (n.marks ?? []).filter((m) => view.state.schema.marks[m.type] && m.type !== "unknownMark");
    return marks.length ? { type: "text", text: n.text, marks } : { type: "text", text: n.text };
  }
  return n.type === "hardBreak" ? { type: "hardBreak" } : { type: "inlineAtom", attrs: { json: n } };
}

// ---------------------------------------------------------------------------
// Chép / cắt / dán khối đang chọn
// ---------------------------------------------------------------------------

import type { RichNode } from "@ecomcx/ecomweb-content";
import { insertBlocksAtCaret } from "./clipboard";
import { inlineLength, inlineText, joinInline, splitInline } from "./model";
import type { EditorStore, TextPoint } from "./store";

/** `p` nằm trong phần đang bôi đen (kể cả hai mép): thả ở đó thì không có gì để chuyển. */
function inSelection(store: EditorStore, p: TextPoint): boolean {
  const info = store.rangeInfo();
  if (!info) return store.selectedText().some((s) => s.id === p.id && p.offset >= s.from && p.offset <= s.to);
  if (!info.texts.some((b) => b.id === p.id)) return false;
  return !(p.id === info.from.id && p.offset < info.from.offset) && !(p.id === info.to.id && p.offset > info.to.offset);
}

/**
 * Chuyển chữ đang bôi đen tới `to` (`copy` = để lại bản gốc): một bước hoàn tác, định dạng giữ nguyên.
 * Trong một đoạn → chen vào dòng chữ; qua nhiều khối → tách khối đích như khi dán. Không làm được trọn vẹn thì không đổi gì.
 */
export function moveText(store: EditorStore, to: TextPoint, copy = false): boolean {
  const spans = store.selectedText(), info = store.rangeInfo();
  const target = store.locate(to.id);
  if (!spans.length || !target?.block.inline || store.modeOf(to.id) === "disabled" || inSelection(store, to)) return false;
  const source = store.locate(spans[0].id)!;
  if (source.docId !== target.docId) return false;
  const [before, rest] = splitInline(source.block.inline!, spans[0].from);
  const [middle, after] = splitInline(rest, spans[0].to - spans[0].from);
  const nodes = info ? store.rangeContent().filter((b) => !b.inline || inlineLength(b.inline)) : [];
  let inline: RichNode[] | null = !info ? middle : nodes.length === 1 ? nodes[0].inline ?? null : null;
  if (target.block.type === "codeBlock") inline = [{ type: "text", text: info ? spans.map((s) => s.text).join("\n") : inlineText(middle) }];
  if (!inline && (!store.canInsertInto(target.parent?.id ?? null) || store.isContentOnly(to.id))) return false;
  if (info && !copy && ![...info.whole, info.last.id].every((id) => store.canRemove(id))) return false;

  store.breakMerge();
  store.batch(() => {
    let { id, offset } = to;
    if (!copy) {
      if (info) {
        store.deleteRange();
        // Phần còn lại của khối cuối đã nối vào khối đầu
        if (id === info.last.id) { id = info.first.id; offset += info.from.offset - info.to.offset; }
      } else {
        store.setInline(source.block.id, joinInline(before, after), undefined, false);
        if (id === source.block.id && offset > spans[0].from) offset -= spans[0].to - spans[0].from;
      }
    }
    if (!inline) return insertBlocksAtCaret(store, id, offset, offset, nodes);
    const [left, right] = splitInline(store.block(id)!.inline!, offset);
    store.setInline(id, joinInline(joinInline(left, inline), right), undefined, false);
    store.focusText(id, offset, offset + inlineLength(inline));
  });
  store.breakMerge();
  return true;
}

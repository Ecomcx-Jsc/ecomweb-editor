import { isSafeUrl } from "@ecomcx/ecomweb-content";
import type { EditorView } from "prosemirror-view";
import type { LinkHit } from "../core/host";
import type { EditorStore } from "../core/store";

/** Đang gõ `@từ khoá` hoặc `[[từ khoá` ngay trước con trỏ (đứng đầu dòng hoặc sau dấu cách, nên địa chỉ email không dính). */
export function linkQuery(before: string): { from: number; query: string } | null {
  const m = /(?:^|[\s(“"'])((?:@|\[\[)((?:[^\s@[\]￼][^@[\]￼\n]{0,39})?))$/u.exec(before);
  return m ? { from: before.length - m[1].length, query: m[2].trim() } : null;
}

/** Thay `@từ khoá` bằng tên trang có liên kết. Hoàn tác một lần trả lại chữ đã gõ. */
export function insertLink(view: EditorView, store: EditorStore, from: number, hit: LinkHit) {
  if (!isSafeUrl(hit.url)) return;
  const link = view.state.schema.marks.link, text = hit.title || hit.url;
  store.breakMerge();
  view.dispatch(view.state.tr.insertText(text, from, view.state.selection.to).addMark(from, from + text.length, link.create({ href: hit.url })).removeStoredMark(link));
  store.breakMerge();
}

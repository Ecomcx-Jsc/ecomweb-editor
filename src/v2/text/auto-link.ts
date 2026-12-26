import { isSafeUrl } from "@ecomcx/ecomweb-content";
import type { EditorView } from "prosemirror-view";
import type { EditorStore } from "../core/store";

/** Địa chỉ đứng ngay trước con trỏ → { chữ, liên kết }. Chỉ nhận dạng chắc chắn: http(s)://, www., email. Dấu câu cuối không thuộc địa chỉ. */
export function linkBefore(text: string): { text: string; href: string } | null {
  const word = /(?:^|[\s(\[“"'])((?:https?:\/\/|www\.)[^\s￼]+|[\w.+-]+@[\w-]+(?:\.[\w-]+)+[.,;:!?…"'”’»)\]]*)$/iu.exec(text)?.[1];
  if (!word) return null;
  let t = word.replace(/[.,;:!?…"'”’»]+$/u, "");
  // Dấu ) ở cuối chỉ thuộc địa chỉ khi có dấu ( đi cùng
  while (/[)\]]$/.test(t) && !/[(\[]/.test(t)) t = t.slice(0, -1).replace(/[.,;:!?]+$/, "");
  const href = /^https?:/i.test(t) ? t : /^www\./i.test(t) ? `https://${t}` : `mailto:${t}`;
  if (!/^(https?:\/\/[^/.\s]+([.:][^\s]+|\/|$)|mailto:)/i.test(href) || /^https?:\/\/www\.?$/i.test(href)) return null;
  return isSafeUrl(href) ? { text: t, href } : null;
}

/**
 * Vừa gõ xong một địa chỉ (dấu cách / Enter): biến nó thành liên kết. Là một bước hoàn tác riêng: hoàn tác một lần thì bỏ liên kết, giữ chữ.
 * `at` = vị trí ngay sau địa chỉ.
 */
export function autoLink(view: EditorView, store: EditorStore, at: number): boolean {
  const { doc, schema } = view.state;
  const link = schema.marks.link;
  if (!link) return false;
  const before = doc.textBetween(0, at, "\n", "￼");
  const found = linkBefore(before);
  if (!found) return false;
  const from = before.lastIndexOf(found.text), to = from + found.text.length;
  if (doc.rangeHasMark(from, to, link) || (schema.marks.code && doc.rangeHasMark(from, to, schema.marks.code))) return false;
  store.breakMerge();
  view.dispatch(view.state.tr.addMark(from, to, link.create({ href: found.href })).removeStoredMark(link));
  store.breakMerge();
  return true;
}

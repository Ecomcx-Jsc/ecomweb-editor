import { textPaths, type NodeSpec, type RichNode } from "@ecomcx/ecomweb-content";
import { bindingsOf } from "./bindings";
import { inlineText, joinInline, splitInline, toRich, type BNode } from "./model";
import { flatten } from "./ops";
import type { EditorStore } from "./store";

/** Một chỗ khớp. `path` null = chữ gõ trong khối; còn lại là thuộc tính chữ (vd `attrs.title`, `attrs.images.0.alt`). `order` = thứ tự trong bài. */
export interface TextHit { id: string; path: string | null; from: number; to: number; order: [number, number] }
export interface FindOptions { matchCase?: boolean; nodes?: Record<string, NodeSpec> }

/** Mỗi nút trong dòng (ảnh, thẻ, xuống dòng) chiếm một vị trí, như vị trí con trỏ. */
const plain = (inline: RichNode[]) => inline.map((n) => (n.type === "text" ? n.text ?? "" : "￼")).join("");

/** Chữ cần tìm → biểu thức: dấu tiếng Việt dạng gộp / rời đều khớp, dấu cách khớp cả dấu cách không ngắt. */
function patternOf(query: string, matchCase?: boolean): RegExp | null {
  if (!query) return null;
  const forms = [...new Set([query.normalize("NFC"), query.normalize("NFD")])];
  return new RegExp(forms.map((f) => f.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&").replace(/[ \u00a0]/g, "[ \\u00a0]")).join("|"), matchCase ? "gu" : "giu");
}

/** Mọi chỗ khớp trong các khối, theo thứ tự đọc. Chữ lấy từ nguồn dữ liệu (gắn dữ liệu) không sửa được ở đây nên bỏ qua. */
export function findText(blocks: readonly BNode[], query: string, opts: FindOptions = {}): TextHit[] {
  const re = patternOf(query, opts.matchCase);
  if (!re) return [];
  const hits: TextHit[] = [];
  flatten(blocks).forEach((b, n) => {
    const bound = bindingsOf(b);
    const add = (path: string | null, text: string, k: number) => {
      for (const m of text.matchAll(re)) hits.push({ id: b.id, path, from: m.index, to: m.index + m[0].length, order: [n, k] });
    };
    if (b.inline && !bound?.content) add(null, plain(b.inline), 0);
    const attrs = textPaths(toRich({ id: b.id, type: b.type, attrs: b.attrs }), { nodes: opts.nodes });
    attrs.forEach((p, k) => { if (!bound?.[p.path.split(".")[1]]) add(p.path, p.value, k + 1); });
  });
  return hits;
}

/** Số từ của chữ gõ trong bài (như Word: các cụm cách nhau bằng khoảng trắng, dấu câu đứng riêng không tính). */
export const countWords = (blocks: readonly BNode[]) =>
  flatten(blocks).reduce((n, b) => n + (b.inline ? inlineText(b.inline).split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length : 0), 0);

/** Chỗ khớp đầu tiên từ vị trí này trở đi (hết bài thì quay lại đầu). */
export function hitFrom(hits: readonly TextHit[], at: Pick<TextHit, "order" | "from">): number {
  const i = hits.findIndex((h) => (h.order[0] - at.order[0] || h.order[1] - at.order[1] || h.from - at.from) >= 0);
  return Math.max(0, i);
}

/** Thay các chỗ khớp, giữ định dạng của chữ cũ. Cả lượt là một bước hoàn tác. Trả số chỗ đã thay. */
export function replaceHits(store: EditorStore, hits: readonly TextHit[], by: string): number {
  let done = 0;
  store.breakMerge();
  store.batch(() => {
    // Từ cuối lên: vị trí của các chỗ phía trước không bị lệch
    for (const h of [...hits].reverse()) {
      const b = store.block(h.id);
      if (!b || store.modeOf(h.id) === "disabled") continue;
      if (h.path === null) {
        const [before, rest] = splitInline(b.inline ?? [], h.from);
        const [old, after] = splitInline(rest, h.to - h.from);
        const marks = old.find((x) => x.type === "text")?.marks;
        const text: RichNode[] = by ? [{ type: "text", text: by, ...(marks?.length ? { marks } : {}) }] : [];
        store.setInline(h.id, joinInline(joinInline(before, text), after));
      } else {
        const [, key, ...rest] = h.path.split(".");
        store.setAttrs([h.id], { [key]: replaceAt(b.attrs[key], rest, (s) => s.slice(0, h.from) + by + s.slice(h.to)) });
      }
      done++;
    }
  });
  store.breakMerge();
  return done;
}

function replaceAt(value: unknown, path: string[], fn: (s: string) => string): unknown {
  if (!path.length) return fn(String(value));
  const [key, ...rest] = path;
  if (Array.isArray(value)) return value.map((v, i) => (i === Number(key) ? replaceAt(v, rest, fn) : v));
  return { ...(value as object), [key]: replaceAt((value as Record<string, unknown>)[key], rest, fn) };
}

import type { RichNode } from "@ecomcx/ecomweb-content";
import { inlineLength } from "../core/model";
import { flatten } from "../core/ops";
import type { EditorStore, TextPoint } from "../core/store";
import { leaveFields } from "./range-focus";
import { richViews } from "./rich-text";

/** Phím trên vùng chữ: Shift+mũi tên (chữ / từ / dòng) qua biên khối, và phím tắt định dạng — dùng chung cho ô gõ và khung soạn. */
export type Unit = "char" | "word" | "line" | "row";

const mac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);

/** Phím mũi tên + Shift → hướng và bước đi. Phím khác → null. */
export function extendKey(e: KeyboardEvent): { dir: -1 | 1; unit: Unit } | null {
  if (!e.shiftKey) return null;
  if (e.key === "Home" || e.key === "End") return e.ctrlKey || e.metaKey ? null : { dir: e.key === "Home" ? -1 : 1, unit: "line" };
  if (!e.key.startsWith("Arrow")) return null;
  const dir = e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 1;
  if (e.key === "ArrowUp" || e.key === "ArrowDown") return { dir, unit: "row" };
  return { dir, unit: mac && e.metaKey ? "line" : (mac ? e.altKey : e.ctrlKey) ? "word" : "char" };
}

/** Phím tắt định dạng (cùng bộ với ô gõ một đoạn). */
export function markKey(e: KeyboardEvent): string | null {
  if (!(e.metaKey || e.ctrlKey) || e.altKey) return null;
  const k = e.key.toLowerCase();
  if (e.shiftKey) return k === "x" ? "strike" : null;
  return ({ b: "bold", i: "italic", u: "underline", e: "code", k: "link" } as Record<string, string>)[k] ?? null;
}

/** Mỗi nút trong dòng (ảnh, xuống dòng) chiếm một vị trí. */
const plain = (inline: RichNode[] | undefined) => (inline ?? []).map((n) => (n.type === "text" ? n.text ?? "" : n.type === "hardBreak" ? "\n" : "\ufffc")).join("");

/** Bước theo chữ (cụm ký tự người dùng thấy) hoặc theo từ trong một khối; null = đã ở mép khối. */
function step(text: string, offset: number, dir: -1 | 1, unit: "char" | "word"): number | null {
  if (dir > 0 ? offset >= text.length : offset <= 0) return null;
  const parts = [...new Intl.Segmenter(undefined, { granularity: unit === "word" ? "word" : "grapheme" }).segment(text)];
  const stops = parts.filter((p) => unit === "char" || p.isWordLike).map((p) => (dir > 0 ? p.index + p.segment.length : p.index));
  const found = dir > 0 ? stops.find((s) => s > offset) : [...stops].reverse().find((s) => s < offset);
  return found ?? (dir > 0 ? text.length : 0);
}

/** Cột đang giữ khi đi lên / xuống liên tiếp (chỉ còn hiệu lực khi đầu chọn đúng chỗ phím trước để lại). */
const goals = new WeakMap<EditorStore, { x: number; head: TextPoint }>();

/** Vùng chọn trong MỘT khối do chính các phím này đặt (vừa thu từ nhiều khối về). */
const placed = new WeakMap<EditorStore, { anchor: TextPoint; head: TextPoint }>();
/**
 * WebKit không giữ chiều của vùng chọn đặt bằng mã (Shift+← kéo nhầm đầu neo) → vùng này còn nguyên thì các phím Shift kế tiếp
 * cũng tính ở đây, không để trình duyệt tự mở rộng.
 */
export function isPlaced(store: EditorStore, id: string, anchor: number, head: number): boolean {
  const p = placed.get(store);
  return !!p && p.anchor.id === id && p.head.id === id && p.anchor.offset === anchor && p.head.offset === head;
}

/** Đầu chọn mới sau một phím Shift+mũi tên. */
function moveHead(store: EditorStore, head: TextPoint, dir: -1 | 1, unit: Unit): TextPoint {
  const loc = store.locate(head.id)!;
  const order = flatten(store.getState().docs[loc.docId].blocks).filter((b) => b.inline && richViews.has(b.id));
  const next = order[order.findIndex((b) => b.id === head.id) + dir];
  const view = richViews.get(head.id);
  if (unit === "char" || unit === "word") {
    const at = step(plain(loc.block.inline), head.offset, dir, unit);
    if (at != null) return { id: head.id, offset: at };
    if (!next) return head;
    const edge = dir > 0 ? 0 : inlineLength(next.inline);
    return { id: next.id, offset: unit === "word" ? step(plain(next.inline), edge, dir, unit) ?? edge : edge };
  }
  if (!view) return head;
  const size = view.state.doc.content.size;
  const here = view.coordsAtPos(Math.min(head.offset, size));
  const height = here.bottom - here.top, box = view.dom.getBoundingClientRect();
  const posAt = (v: typeof view, left: number, top: number) => {
    const r = v.dom.getBoundingClientRect();
    return v.posAtCoords({ left: Math.max(r.left + 1, Math.min(r.right - 1, left)), top: Math.max(r.top + 1, Math.min(r.bottom - 1, top)) })?.pos;
  };
  if (unit === "line") {
    const pos = posAt(view, dir > 0 ? box.right : box.left, (here.top + here.bottom) / 2);
    return { id: head.id, offset: pos ?? (dir > 0 ? size : 0) };
  }
  const goal = goals.get(store);
  const x = goal && goal.head.id === head.id && goal.head.offset === head.offset ? goal.x : here.left;
  const keep = (to: TextPoint) => { goals.set(store, { x, head: to }); return to; };
  // Dòng kế trong cùng khối
  for (let y = dir > 0 ? here.bottom + 2 : here.top - 2; dir > 0 ? y < box.bottom : y > box.top; y += dir * 4) {
    const pos = posAt(view, x, y);
    if (pos == null) continue;
    const top = view.coordsAtPos(pos).top;
    if (dir > 0 ? top > here.top + height / 2 : top < here.top - height / 2) return keep({ id: head.id, offset: pos });
  }
  const other = next && richViews.get(next.id);
  if (!next || !other) return keep({ id: head.id, offset: dir > 0 ? size : 0 });
  const line = other.coordsAtPos(dir > 0 ? 0 : other.state.doc.content.size);
  return keep({ id: next.id, offset: posAt(other, x, (line.top + line.bottom) / 2) ?? (dir > 0 ? 0 : inlineLength(next.inline)) });
}

/** Kéo đầu vùng chọn (neo giữ nguyên) theo một phím; sang khối khác thì rời ô gõ, thu về một khối thì ô gõ nhận lại. */
export function extendSelection(store: EditorStore, anchor: TextPoint, head: TextPoint, dir: -1 | 1, unit: Unit): boolean {
  const to = moveHead(store, head, dir, unit);
  if (to.id !== anchor.id) leaveFields(richViews.get(head.id)?.dom.ownerDocument ?? document);
  if (to.id === anchor.id) placed.set(store, { anchor, head: to });
  else placed.delete(store);
  store.selectText(anchor, to);
  return true;
}

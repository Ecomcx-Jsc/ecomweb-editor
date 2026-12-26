import type { BNode } from "./model";

/** Chỗ bám của một góp ý, lưu ngoài bài. Có `from` = một đoạn chữ; không có = cả khối. Mã khối đổi sau mỗi lần nạp nên không lưu. */
export interface NoteAnchor {
  type: string;
  /** Khối thứ mấy trong bài (đếm cả khối lồng). */
  order: number;
  /** Chữ được góp ý, hoặc tên khối để hiện trong danh sách. */
  quote: string;
  /** Ô chữ là thuộc tính của khối (vd tiêu đề hộp); không có = chữ gõ của khối. */
  field?: string;
  from?: number;
  before?: string;
  after?: string;
  /** Dấu nhận ra khối khi góp ý cả khối. */
  look?: string;
  /** Lúc lưu bài, chỗ này không còn trong bài. */
  lost?: boolean;
}
/** Góp ý đang nằm ở đâu trong bài đang soạn. */
export interface NotePlace { anchor: NoteAnchor; found: boolean; id?: string; from: number; to: number; text?: string }

const NEAR = 40;
/** Mỗi nút trong dòng (ảnh, xuống dòng) chiếm một vị trí, như vị trí con trỏ. */
const textOf = (b: BNode, field?: string): string | null => {
  if (!field) return b.inline ? b.inline.map((n) => (n.type === "text" ? n.text ?? "" : "￼")).join("") : null;
  let v: unknown = b.attrs;
  for (const k of field.split(".")) v = (v as Record<string, unknown> | undefined)?.[k];
  return typeof v === "string" ? v : null;
};
const lookOf = (b: BNode) => {
  let h = 5381;
  for (const c of JSON.stringify([b.attrs, b.inline ?? null])) h = ((h * 33) ^ c.charCodeAt(0)) >>> 0;
  return h.toString(36);
};

/** Bám vào đoạn chữ `[from, to)` của khối thứ `order`. */
function onText(list: readonly BNode[], order: number, field: string | undefined, text: string, from: number, to: number): NotePlace {
  const b = list[order];
  return {
    id: b.id, from, to, text, found: true,
    anchor: { type: b.type, order, quote: text.slice(from, to), ...(field ? { field } : {}), from, before: text.slice(Math.max(0, from - NEAR), from), after: text.slice(to, to + NEAR) },
  };
}
const onBlock = (list: readonly BNode[], order: number, quote: string): NotePlace =>
  ({ id: list[order].id, from: 0, to: 0, found: true, anchor: { type: list[order].type, order, quote, look: lookOf(list[order]) } });

/** Góp ý mới ở chỗ đang chọn. Khối chữ mà không bôi đen = cả đoạn chữ; khối khác = cả khối, `label` là tên hiện ra. */
export function placeNote(list: readonly BNode[], at: { id: string; field?: string; from?: number; to?: number }, label: string): NotePlace | null {
  const order = list.findIndex((b) => b.id === at.id);
  if (order < 0) return null;
  const text = textOf(list[order], at.field);
  if (!text?.trim()) return onBlock(list, order, label);
  const from = at.from ?? 0, to = Math.min(at.to ?? text.length, text.length);
  return onText(list, order, at.field, text, from, to);
}

/** Đoạn `[from, to)` của chữ cũ nằm ở đâu trong chữ mới (một chỗ sửa: phần đầu và phần cuối giống nhau giữ nguyên). */
function shift(old: string, now: string, from: number, to: number): [number, number] {
  let a = 0, z = 0;
  const most = Math.min(old.length, now.length);
  while (a < most && old[a] === now[a]) a++;
  while (z < most - a && old[old.length - 1 - z] === now[now.length - 1 - z]) z++;
  const end = old.length - z, by = now.length - old.length;
  return [from <= a ? from : from >= end ? from + by : a, to <= a ? to : to >= end ? to + by : end + by];
}

const sameEnd = (a: string, b: string) => { let n = 0; while (n < a.length && n < b.length && a[a.length - 1 - n] === b[b.length - 1 - n]) n++; return n; };
const sameStart = (a: string, b: string) => { let n = 0; while (n < a.length && n < b.length && a[n] === b[n]) n++; return n; };

/** Tìm chỗ bám trong cả bài: bài vừa nạp, hoặc khối giữ góp ý đã bị tách, gộp, xoá. */
function search(list: readonly BNode[], anchor: NoteAnchor, live: boolean): NotePlace | null {
  const { before = "", after = "", quote } = anchor;
  if (anchor.from === undefined) {
    const near = list.map((b, order) => ({ order, b })).filter((x) => x.b.type === anchor.type).sort((x, y) => Math.abs(x.order - anchor.order) - Math.abs(y.order - anchor.order));
    // Khối giống hệt; bài đổi từ nơi khác thì nhận khối cùng loại ở đúng thứ tự cũ (trừ khi đã biết là bị xoá)
    const hit = near.find((x) => lookOf(x.b) === anchor.look) ?? (live || anchor.lost ? undefined : near.find((x) => x.order === anchor.order));
    return hit ? onBlock(list, hit.order, quote) : null;
  }
  if (!quote) return null;
  // Chữ trùng ở chỗ khác không được nhận nhầm: đoạn ngắn phải khớp thêm chữ đứng quanh nó
  const need = quote.length >= 20 ? 0 : Math.min(8, before.length + after.length);
  let best: { place: NotePlace; score: number } | null = null;
  list.forEach((b, order) => {
    const text = textOf(b, anchor.field);
    if (text === null) return;
    const offer = (from: number, to: number, score: number) => {
      const rank = score * 1000 - Math.abs(order - anchor.order) * 10 - Math.min(9, Math.abs(from - anchor.from!) / 100);
      if (!best || rank > best.score) best = { place: onText(list, order, anchor.field, text, from, to), score: rank };
    };
    for (let i = text.indexOf(quote); i >= 0; i = text.indexOf(quote, i + 1)) {
      const score = sameEnd(before, text.slice(0, i)) + sameStart(after, text.slice(i + quote.length));
      if (score >= need) offer(i, i + quote.length, score + 1);
    }
    // Chính đoạn đó đã được viết lại từ nơi khác: lấy phần nằm giữa hai đầu còn nguyên
    if (!live && !anchor.lost && before.length + after.length >= 8) {
      const a = before ? text.indexOf(before) : 0, from = a + before.length, to = after ? text.indexOf(after, from) : text.length;
      if (a >= 0 && to > from && to - from <= quote.length * 3 + 200) offer(from, to, before.length + after.length);
    }
  });
  return best && (best as { place: NotePlace }).place;
}

/** Bài vừa đổi: góp ý bám theo chữ / khối của nó. Không còn chỗ thì `found: false`, giữ chỗ bám cuối để hoàn tác là về lại. */
export function followNote(list: readonly BNode[], prev: NotePlace): NotePlace {
  const { anchor } = prev, order = prev.id ? list.findIndex((b) => b.id === prev.id) : -1;
  if (order >= 0 && prev.found) {
    if (anchor.from === undefined) return onBlock(list, order, anchor.quote);
    const text = textOf(list[order], anchor.field);
    if (text !== null && prev.text !== undefined) {
      const [from, to] = text === prev.text ? [prev.from, prev.to] : shift(prev.text, text, prev.from, prev.to);
      if (text.slice(from, to).trim()) return onText(list, order, anchor.field, text, from, to);
    }
  } else if (order >= 0 && anchor.from === undefined) return onBlock(list, order, anchor.quote);
  return search(list, anchor, !!prev.id) ?? { ...prev, found: false };
}

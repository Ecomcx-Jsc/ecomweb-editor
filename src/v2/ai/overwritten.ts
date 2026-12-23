import type { BNode } from "../core/model";
import { flatten } from "../core/ops";
import { styleLeaves } from "./describe";
import { marksAt } from "./groups";
import type { Snapshot } from "./history";

/** Một lệnh đã chạy: bài ngay trước / ngay sau nó. */
export interface RanCommand { index: number; name: string; before: Snapshot; after: Snapshot }

const get = (o: unknown, path: string) => path.split(".").reduce<unknown>((x, k) => (x && typeof x === "object" ? (x as Record<string, unknown>)[k] : undefined), o);
const byId = (s: Snapshot) => new Map(Object.values(s).flatMap((blocks) => flatten(blocks)).map((b) => [b.id, b]));
const text = (b: BNode) => (b.inline ?? []).map((n) => n.text ?? "\n").join("");
const marks = (b: BNode, kind: string) => marksAt(b.inline).map((m) => m[kind] ?? null);
/** Giá trị hiện tại của một chỗ trong khối. */
const read = (b: BNode, leaf: string): string => JSON.stringify((leaf === "#text" ? text(b) : leaf.startsWith("#") ? marks(b, leaf.slice(1))
  : leaf.startsWith("style.") ? get(b.attrs.style, leaf.slice(6)) : b.attrs[leaf] ?? get(b.attrs, leaf)) ?? null);

/** Những chỗ lệnh này đã đổi ở khối vốn có (thêm / xoá / chuyển khối không tính). */
function changedLeaves(a: BNode, b: BNode): string[] {
  if (a.type !== b.type) return []; // đổi loại khối: kết quả là loại mới, không phải từng ô
  const kinds = new Set([...marksAt(a.inline), ...marksAt(b.inline)].flatMap(Object.keys));
  const leaves = [...styleLeaves(a.attrs.style, b.attrs.style).map((l) => `style.${l}`),
    ...[...new Set([...Object.keys(a.attrs), ...Object.keys(b.attrs)])].filter((k) => k !== "style")
      // Kiểu của từng phần nằm lồng nhau: so tới tận ô, màu chữ không phải là đè lên màu nền
      .flatMap((k) => (k === "parts" ? styleLeaves(a.attrs[k], b.attrs[k]).map((l) => `${k}.${l}`) : [k])), "#text", ...(text(a) === text(b) ? [...kinds].map((k) => `#${k}`) : [])];
  return leaves.filter((l) => read(a, l) !== read(b, l));
}

const allText = (b: BNode): string => (b.inline ? text(b) : (b.content ?? []).map(allText).filter(Boolean).join(" ")).trim();

/** Kết quả thật đọc từ bài, không từ ý định của lệnh: giá trị nào nằm ở mấy chỗ, chỗ nào ("color = #e53935: 1 (Mục)"). */
export function whatChanged(before: Snapshot, after: Snapshot): string {
  const a = byId(before), by = new Map<string, string[]>();
  for (const [id, node] of byId(after)) {
    const was = a.get(id);
    if (!was || was === node) continue;
    for (const leaf of changedLeaves(was, node)) {
      if (leaf === "#text") continue;
      const raw = leaf.startsWith("#") ? [...new Set(marks(node, leaf.slice(1)).filter((x) => x !== null).map(String))].join(" / ") || "none" : JSON.parse(read(node, leaf)) ?? "default";
      const key = `${leaf.replace(/^(#|style\.)/, "")} = ${String(typeof raw === "object" ? JSON.stringify(raw) : raw).slice(0, 40)}`;
      by.set(key, [...(by.get(key) ?? []), allText(node).slice(0, 14) || node.type]);
    }
  }
  return [...by].slice(0, 6).map(([key, names]) => `${key}: ${names.length} (${names.slice(0, 4).join(", ")}${names.length > 4 ? "…" : ""})`).join("; ").slice(0, 300);
}

/** Lệnh mà mọi kết quả đã bị lệnh KHÁC phía sau đè mất. Cùng một loại lệnh đặt lại chính chỗ đó là cố ý. */
export function overwritten(ran: RanCommand[], final: Snapshot): number[] {
  const now = byId(final), out: number[] = [];
  const wrote = ran.map((r) => {
    const a = byId(r.before), b = byId(r.after), set = new Map<string, string>();
    for (const [id, node] of b) { const was = a.get(id); if (was && was !== node) for (const l of changedLeaves(was, node)) set.set(`${id} ${l}`, read(node, l)); }
    return set;
  });
  ran.forEach((r, k) => {
    const mine = [...wrote[k]].filter(([key]) => now.has(key.split(" ")[0]));
    if (!mine.length || mine.some(([key, value]) => { const [id, leaf] = key.split(" "); return read(now.get(id)!, leaf) === value; })) return;
    const later = ran.slice(k + 1).filter((_, j) => mine.some(([key]) => wrote[k + 1 + j].has(key)));
    if (later.length && later.every((x) => x.name !== r.name)) out.push(r.index);
  });
  return out;
}

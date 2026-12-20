import type { RichMark, RichNode } from "@ecomcx/ecomweb-content";
import { inlineLength, joinInline, splitInline } from "../core/model";

interface Span { from: number; to: number }
interface Change { before: Span; after: Span }
export interface TextChange { from: number; to: number; added: RichNode[] }

const projected = (nodes: RichNode[]) => nodes.map((node) => node.type === "text" ? node.text ?? "" : node.type === "hardBreak" ? "\n" : "\ufffc").join("");
const slice = (nodes: RichNode[], from: number, to: number) => splitInline(splitInline(nodes, from)[1], to - from)[0];
const tokens = (text: string) => [...text.matchAll(/[\p{L}\p{M}\p{N}]+|[^\S\r\n]+|[^]/gu)].map((m) => ({ text: m[0], from: m.index!, to: m.index! + m[0].length }));

/** Diff theo từ, giữ cả khoảng trắng. Với văn bản dài, giới hạn bộ nhớ bằng cách giữ phần đầu/cuối chung. */
export function diffWords(before: string, after: string): Change[] {
  const a = tokens(before), b = tokens(after);
  let prefix = 0, tail = 0;
  while (prefix < a.length && prefix < b.length && a[prefix].text === b[prefix].text) prefix++;
  while (tail < a.length - prefix && tail < b.length - prefix && a[a.length - 1 - tail].text === b[b.length - 1 - tail].text) tail++;
  const n = a.length - prefix - tail, m = b.length - prefix - tail;
  const changes: Change[] = [];
  const add = (ai: number, aj: number, bi: number, bj: number) => {
    if (ai === aj && bi === bj) return;
    changes.push({
      before: { from: a[prefix + ai]?.from ?? before.length, to: a[prefix + aj]?.from ?? before.length },
      after: { from: b[prefix + bi]?.from ?? after.length, to: b[prefix + bj]?.from ?? after.length },
    });
  };
  if (!n || !m || n * m > 2_000_000) { add(0, n, 0, m); return changes; }
  const stride = m + 1, dp = new Uint32Array((n + 1) * stride);
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) {
    const p = i * stride + j;
    dp[p] = a[prefix + i].text === b[prefix + j].text ? 1 + dp[p + stride + 1] : Math.max(dp[p + 1], dp[p + stride]);
  }
  let i = 0, j = 0, old = 0, next = 0;
  while (i < n && j < m) {
    if (a[prefix + i].text === b[prefix + j].text) {
      add(old, i, next, j);
      old = ++i; next = ++j;
    } else if (dp[(i + 1) * stride + j] >= dp[i * stride + j + 1]) i++;
    else j++;
  }
  add(old, n, next, m);
  return changes;
}

function withMarks(nodes: RichNode[], inherited?: RichMark[], explicitFirst = false) {
  if (!inherited?.length) return nodes;
  return nodes.map((node) => {
    if (node.type !== "text") return node;
    const explicit = node.marks ?? [];
    const first = explicitFirst && explicit.length ? explicit : inherited;
    const second = first === inherited ? explicit : inherited;
    return { ...node, marks: [...first, ...second.filter((mark) => !first.some((m) => m.type === mark.type))] };
  });
}

function replacement(previous: RichNode | undefined, removed: RichNode[], added: RichNode[]) {
  const total = inlineLength(removed), length = inlineLength(added);
  if (!total) return withMarks(added, previous?.marks, true);
  // Khi sửa chính một từ có định dạng, lấy dấu của chữ bị thay, kể cả khi từ đứng đầu một liên kết.
  // Nếu một đoạn có nhiều dấu, chia phần thay theo tỷ lệ; giữ nút inline có sẵn trong đoạn.
  let offset = 0;
  const out: RichNode[] = [];
  for (const node of removed) {
    const start = Math.round(offset * length / total);
    offset += inlineLength([node]);
    const end = Math.round(offset * length / total);
    if (node.type !== "text" && node.type !== "hardBreak") out.push(node);
    out.push(...withMarks(slice(added, start, end), node.type === "text" ? node.marks : previous?.marks));
  }
  return out;
}

/** Chuẩn bị bản áp dụng và các đoạn vẽ diff từ cùng một phép tính. Phần ngoài vùng chọn giữ nguyên. */
export function applyTextProposal(source: RichNode[], from: number, to: number, proposed: RichNode[]) {
  const [prefix, rest] = splitInline(source, from);
  const [original, suffix] = splitInline(rest, to - from);
  const changes: TextChange[] = [];
  const result: RichNode[] = [];
  let old = 0, next = 0;
  const keep = (end: number) => {
    const unchanged = slice(original, old, end);
    let pos = next;
    for (const node of unchanged) {
      const length = inlineLength([node]);
      if (node.type !== "text") result.push(node);
      else result.push(...withMarks(slice(proposed, pos, pos + length), node.marks));
      pos += length;
    }
  };
  for (const change of diffWords(projected(original), projected(proposed))) {
    keep(change.before.from);
    const removed = slice(original, change.before.from, change.before.to);
    const added = replacement(result.at(-1) ?? prefix.at(-1), removed, slice(proposed, change.after.from, change.after.to));
    changes.push({ from: from + change.before.from, to: from + change.before.to, added });
    result.push(...added);
    old = change.before.to;
    next = change.after.to;
  }
  keep(to - from);
  return { inline: joinInline(joinInline(prefix, result), suffix), changes };
}

/** Plan 78 mục 10: AI không để "[CẦN: …]" trong bài — bỏ chỗ trống, giữ câu trọn. */
export function stripPlaceholders(text: string): string {
  if (!/\[\s*(?:CẦN|CAN|NEED|TODO)\b/iu.test(text)) return text;
  return text.replace(/[ \t]*\[\s*(?:CẦN|CAN|NEED|TODO)\b[^\]\n]{0,120}\]/giu, "").replace(/[ \t]+([,.;:!?])/g, "$1").replace(/[ \t]{2,}/g, " ");
}

/** Chữ AI đã áp trên một khối chữ: vùng chữ thêm (vị trí trong chữ mới) + chữ bỏ (đặt tại vị trí). Viết lại gần hết → null (chỉ viền khối). */
export function appliedTextMarks(before: RichNode[], after: RichNode[]): Array<{ from: number; to: number; removed: string }> | null {
  const proj = (nodes: RichNode[]) => nodes.map((n) => (n.type === "text" ? n.text ?? "" : n.type === "hardBreak" ? "\n" : "\ufffc")).join("");
  const a = proj(before), b = proj(after);
  if (a === b) return [];
  const changes = diffWords(a, b);
  const kept = b.length - changes.reduce((n, c) => n + (c.after.to - c.after.from), 0);
  if (!a.trim() || kept < Math.max(a.length, b.length) * 0.3) return null;
  return changes.map((c) => ({ from: c.after.from, to: c.after.to, removed: a.slice(c.before.from, c.before.to) }));
}

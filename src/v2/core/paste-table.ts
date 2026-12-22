import type { RichNode } from "@ecomcx/ecomweb-content";

/**
 * Bảng dán từ bảng tính (Excel, Google Sheets, Numbers, Notepad…): đọc chữ ngăn bằng Tab và chỉnh bảng vừa dán.
 * Thuần dữ liệu (không cần DOM). Chỉ dùng cho đường DÁN — đọc HTML của chế độ mã nguồn không đi qua đây.
 */

/** Một bản ghi TSV: ô mở đầu bằng " chứa xuống dòng / Tab / "" là ô trong ngoặc kép; dấu nháy khác giữ nguyên. */
function records(s: string): string[][] {
  const rows: string[][] = [[]];
  const quoted = /"((?:[^"]|"")*)"(?=\t|\n|$)/y;
  const plain = /[^\t\n]*/y;
  let i = 0;
  for (;;) {
    quoted.lastIndex = i;
    const q = quoted.exec(s);
    if (q && /[\t\n]|""/.test(q[1])) {
      rows[rows.length - 1].push(q[1].replace(/""/g, '"'));
      i = quoted.lastIndex;
    } else {
      plain.lastIndex = i;
      rows[rows.length - 1].push(plain.exec(s)![0]);
      i = plain.lastIndex;
    }
    if (i >= s.length) return rows;
    if (s[i++] === "\n") rows.push([]);
  }
}

/**
 * Chữ thuần là một vùng ô? Phải từ hai dòng, dòng nào cũng có Tab; cột đầu trống ở mọi dòng là thụt đầu dòng
 * (mã nguồn) chứ không phải bảng. Dòng thiếu ô được đệm ô trống. null = không phải bảng.
 */
export function tsvGrid(text: string): string[][] | null {
  const s = text.replace(/\r\n?/g, "\n").replace(/\n+$/, "");
  if (!s.includes("\t")) return null;
  const rows = records(s);
  if (rows.length < 2 || rows.some((r) => r.length < 2) || rows.every((r) => !r[0])) return null;
  const width = rows.reduce((w, r) => Math.max(w, r.length), 0);
  return rows.map((r) => [...r, ...Array<string>(width - r.length).fill("")]);
}

function paragraph(value: string): RichNode {
  const content: RichNode[] = [];
  value.split("\n").forEach((line, i) => {
    if (i) content.push({ type: "hardBreak" });
    if (line) content.push({ type: "text", text: line });
  });
  return content.length ? { type: "paragraph", content } : { type: "paragraph" };
}

export const gridToTable = (grid: string[][]): RichNode => ({
  type: "table",
  content: grid.map((row) => ({ type: "tableRow", content: row.map((v) => ({ type: "tableCell", content: [paragraph(v)] })) })),
});

const inlineOf = (cell: RichNode): RichNode[] => (cell.content ?? []).flatMap((b) => (b.type === "text" ? [b] : inlineOf(b)));
const cellText = (cell: RichNode) => inlineOf(cell).map((n) => n.text ?? "").join("").trim();
const allBold = (cell: RichNode) => {
  const texts = inlineOf(cell).filter((n) => n.text?.trim());
  return texts.length > 0 && texts.every((n) => n.marks?.some((m) => m.type === "bold"));
};
/** Số, tiền, phần trăm, phân số, ngày. */
const NUMERIC = /^[-+−(]?\s*(?:[$€£¥₫]\s*)?\d[\d.,\s/:-]*(?:\s*(?:%|₫|đ|vnđ|vnd|k|usd|\$|€))?\)?$/i;

/** Dòng đầu chắc chắn là tiêu đề: đậm khác hẳn phần dưới, hoặc toàn chữ trong khi có cột số bên dưới. */
function looksLikeHeader(table: RichNode): boolean {
  const [first, ...rest] = (table.content ?? []).map((r) => r.content ?? []);
  if (!rest.length || !first?.length || first.some((c) => c.type === "tableHeader" || !cellText(c))) return false;
  if (first.every(allBold)) return rest.some((r) => r.some((c) => cellText(c) && !allBold(c)));
  if (first.some((c) => NUMERIC.test(cellText(c)))) return false;
  // Cột tính theo vị trí trong hàng: chỉ xét khi không có ô gộp
  if ([first, ...rest].some((r) => r.some((c) => c.attrs?.colspan || c.attrs?.rowspan))) return false;
  return first.some((_, i) => {
    const below = rest.map((r) => (r[i] ? cellText(r[i]) : "")).filter(Boolean);
    return below.length > 0 && below.every((v) => NUMERIC.test(v));
  });
}

/** Khoảng trắng đầu dòng sau <br> là do HTML nguồn xuống dòng (Excel), không phải chữ của ô. */
function trimAfterBreaks(node: RichNode): RichNode {
  if (!node.content) return node;
  const content: RichNode[] = [];
  for (const child of node.content) {
    let next = trimAfterBreaks(child);
    if (next.type === "text" && content[content.length - 1]?.type === "hardBreak") next = { ...next, text: next.text!.replace(/^ +/, "") };
    if (next.type !== "text" || next.text) content.push(next);
  }
  return { ...node, content };
}

/** Khối vừa đọc từ clipboard: bảng một ô → nội dung ô; bảng có dòng tiêu đề rõ ràng → bật hàng tiêu đề. */
export function tidyPasted(nodes: RichNode[]): RichNode[] {
  return nodes.flatMap((node): RichNode[] => {
    if (node.type !== "table") return [node];
    const rows = node.content ?? [];
    if (rows.length === 1 && rows[0].content?.length === 1) {
      return (rows[0].content[0].content ?? []).map(trimAfterBreaks).filter((b) => b.type !== "paragraph" || b.content?.length);
    }
    const table = trimAfterBreaks(node);
    if (!looksLikeHeader(table)) return [table];
    const [first, ...rest] = table.content!;
    return [{ ...table, content: [{ ...first, content: first.content!.map((c) => ({ ...c, type: "tableHeader" })) }, ...rest] }];
  });
}

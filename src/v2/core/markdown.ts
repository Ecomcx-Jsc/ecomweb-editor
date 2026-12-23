import { isSafeUrl, type RichMark, type RichNode } from "@ecomcx/ecomweb-content";

/** Markdown nhẹ dùng khi dán chữ thuần hoặc chèn nội dung AI. */
const text = (t: string, marks?: RichMark[]): RichNode => ({ type: "text", text: t, ...(marks ? { marks } : {}) });

/** Đọc định dạng trong dòng, giữ nguyên dấu gạch dưới trong tên_có_gạch_dưới. */
export function inlineNodes(src: string): RichNode[] {
  const out: RichNode[] = [];
  const re = /(`+)([^\n]+?)\1|\[([^\[\]\n]+)\]\(([^\s()]*)\)|\*\*(?=\S)([\s\S]*?\S)\*\*|\*(?=\S)([^*]*?\S)\*|(?<![\p{L}\p{N}_])__(?=\S)([^_]*?\S)__(?![\p{L}\p{N}_])|(?<![\p{L}\p{N}_])_(?=\S)([^_]*?\S)_(?![\p{L}\p{N}_])|~~(?=\S)([^~]*?\S)~~/gu;
  let last = 0;
  for (let m = re.exec(src); m; m = re.exec(src)) {
    if (m.index > last) out.push(text(src.slice(last, m.index)));
    if (m[1] != null) out.push(text(m[2], [{ type: "code" }]));
    else if (m[3] != null) {
      const href = m[4];
      for (const label of inlineNodes(m[3])) out.push(isSafeUrl(href) ? { ...label, marks: [...(label.marks ?? []), { type: "link", attrs: { href } }] } : label);
    } else if (m[9] != null) out.push(text(m[9], [{ type: "strike" }]));
    else {
      const bold = m[5] ?? m[7];
      out.push(bold != null ? text(bold, [{ type: "bold" }]) : text(m[6] ?? m[8], [{ type: "italic" }]));
    }
    last = m.index + m[0].length;
  }
  if (last < src.length) out.push(text(src.slice(last)));
  return out.filter((n) => n.text !== "");
}

const para = (s: string): RichNode => ({ type: "paragraph", content: inlineNodes(s) });
const item = (s: string): RichNode => ({ type: "listItem", content: [para(s)] });

export function markdownToNodes(raw: string, paste = false): RichNode[] {
  const lines = raw.replace(/\r\n?/g, "\n").split("\n");
  let recognized = false;
  const nodes: RichNode[] = [];
  let list: RichNode | null = null;
  let buf: string[] = [];
  const flush = () => { if (buf.length) { nodes.push(para(buf.join(" "))); buf = []; } };
  const closeList = () => { list = null; };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    const fence = /^(`{3,}|~{3,})[^ `~]*$/.exec(line)?.[1];
    if (fence) {
      const last = lines.findIndex((s, j) => j > i && s.trim().startsWith(fence) && [...s.trim()].every((c) => c === fence[0]));
      if (last !== -1) {
        flush(); closeList();
        const code = lines.slice(i + 1, last).join("\n");
        nodes.push({ type: "codeBlock", content: code ? [text(code)] : [] });
        i = last;
        recognized = true;
        continue;
      }
    }
    if (paste && /^>(?:\s|$)/.test(line)) {
      flush(); closeList();
      const quote = [line.replace(/^> ?/, "")];
      while (i + 1 < lines.length && /^\s*>(?:\s|$)/.test(lines[i + 1])) quote.push(lines[++i].trimStart().replace(/^> ?/, ""));
      nodes.push({ type: "blockquote", content: markdownToNodes(quote.join("\n")) });
      recognized = true;
      continue;
    }
    if (!line) { flush(); closeList(); continue; }
    const h = /^(#{1,6})\s+(.+?)(?:\s+#+)?$/.exec(line);
    if (h) { recognized = true; flush(); closeList(); nodes.push({ type: "heading", attrs: { level: paste ? h[1].length : Math.min(4, Math.max(2, h[1].length)) }, content: inlineNodes(h[2]) }); continue; }
    const ul = /^(?:[-*•+])\s+(.+)$/.exec(line);
    const ol = /^(\d{1,9})[.)]\s+(.+)$/.exec(line);
    if (ul || ol) {
      recognized = true;
      flush();
      const type = ul ? "bulletList" : "orderedList";
      if (!list || list.type !== type) {
        list = { type, content: [], ...(ol && Number(ol[1]) !== 1 ? { attrs: { start: Number(ol[1]) } } : {}) };
        nodes.push(list);
      }
      list.content!.push(item(ul?.[1] ?? ol![2]));
      continue;
    }
    closeList();
    buf.push(line);
  }
  flush();
  return paste && !recognized && !nodes.some((node) => node.content?.some((child) => child.marks?.length)) ? [] : nodes;
}

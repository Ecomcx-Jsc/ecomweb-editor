/** Chữ có định dạng của khối: liên kết (chữ + địa chỉ) và các đoạn đậm / nghiêng… — để AI biết đã có link gì, không đoán. */
export function inlineMarks(inline: unknown): { links?: Array<{ text: string; href: string }>; marks?: Array<{ text: string; marks: string[] }> } {
  const links: Array<{ text: string; href: string }> = [];
  const marks: Array<{ text: string; marks: string[] }> = [];
  const walk = (nodes: unknown) => {
    if (!Array.isArray(nodes)) return;
    for (const n of nodes as Array<{ text?: string; marks?: Array<{ type: string; attrs?: { href?: unknown } }>; content?: unknown }>) {
      const text = (n.text ?? "").slice(0, 80);
      for (const m of n.marks ?? []) {
        if (m.type === "link" && typeof m.attrs?.href === "string") links.push({ text, href: m.attrs.href.slice(0, 200) });
      }
      const names = (n.marks ?? []).filter((m) => m.type !== "link").map((m) => m.type);
      if (text && names.length) marks.push({ text, marks: names });
      walk(n.content);
    }
  };
  walk(inline);
  return { ...(links.length ? { links: links.slice(0, 20) } : {}), ...(marks.length ? { marks: marks.slice(0, 20) } : {}) };
}

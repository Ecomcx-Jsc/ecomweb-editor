import { useLayoutEffect, useRef } from "react";
import { isSafeUrl, type RichNode } from "@ecomcx/ecomweb-content";
import { useEditor, type AiGhost } from "../context";

/** Vẽ cây khối AI trả về (tiêu đề, đoạn, danh sách, đậm / nghiêng) đúng như sẽ chèn — không hiện ký hiệu markdown. */
export function NodesView({ nodes }: { nodes: RichNode[] }) {
  const inline = (n: RichNode, i: number): React.ReactNode => {
    let el: React.ReactNode = n.text ?? "";
    for (const m of n.marks ?? []) el = m.type === "bold" ? <strong>{el}</strong> : m.type === "italic" ? <em>{el}</em>
      : m.type === "link" && typeof m.attrs?.href === "string" && isSafeUrl(m.attrs.href) ? <a href={m.attrs.href}>{el}</a> : el;
    return <span key={i}>{el}</span>;
  };
  const block = (n: RichNode, i: number): React.ReactNode => {
    const kids = (n.content ?? []);
    switch (n.type) {
      case "heading": { const L = (`h${Math.min(4, Math.max(2, Number(n.attrs?.level) || 2))}`) as "h2"; return <L key={i}>{kids.map(inline)}</L>; }
      case "bulletList": return <ul key={i}>{kids.map(block)}</ul>;
      case "orderedList": return <ol key={i}>{kids.map(block)}</ol>;
      case "listItem": return <li key={i}>{kids.map((k, j) => (k.type === "paragraph" ? <span key={j}>{(k.content ?? []).map(inline)}</span> : block(k, j)))}</li>;
      default: return <p key={i}>{kids.map(inline)}</p>;
    }
  };
  return <>{nodes.map(block)}</>;
}

/**
 * Bản AI đang viết, vẽ ngay trong bài đúng chỗ sẽ chèn (danh sách khối đặt nó vào): người dùng thấy chữ hiện dần như thật,
 * tài liệu chưa đổi cho tới khi bấm Chèn. Đổi cỡ → báo hộp AI bám theo cạnh dưới.
 */
export function AiGhostView({ ghost }: { ghost: AiGhost }) {
  const { ui, labels } = useEditor();
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    const Observer = el?.ownerDocument.defaultView?.ResizeObserver;
    if (!el || !Observer) return;
    const observer = new Observer(() => ui.aiGhostMoved());
    observer.observe(el);
    return () => observer.disconnect();
  }, [ui]);
  return (
    <div ref={ref} className="ecx-ai-ghost" data-ecx-ai-ghost="" data-ecx-ai-result="" data-writing={ghost.writing ? "" : undefined}
      contentEditable={false} inert aria-label={labels.aiWrite} aria-busy={ghost.writing}>
      <NodesView nodes={ghost.nodes} />
    </div>
  );
}

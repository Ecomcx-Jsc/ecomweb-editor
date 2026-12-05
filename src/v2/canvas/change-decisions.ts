import type { BNode } from "../core/model";

export type ChangeMarks = Record<string, "new" | "edit" | "removed" | "keep">;
export type ChangeDecisions = Record<string, "accept" | "reject">;

/** Chèn lại khối gốc trước khối gốc kế tiếp còn trên canvas. */
export function restoreSections(base: BNode[], proposed: BNode[], restore: ReadonlySet<string>): BNode[] {
  const result = [...proposed];
  for (const [index, node] of base.entries()) {
    if (!restore.has(node.id)) continue;
    const next = base.slice(index + 1).find((block) => !restore.has(block.id) && result.some((candidate) => candidate.id === block.id));
    result.splice(next ? result.findIndex((block) => block.id === next.id) : result.length, 0, node);
  }
  return result;
}

/** Phần được giữ lại lấy chính khối gốc. Thứ tự đề xuất chỉ áp cho những phần được duyệt. */
export function mergeDecisions(base: BNode[], proposed: BNode[], marks: ChangeMarks, decisions: ChangeDecisions): BNode[] {
  const original = new Map(base.map((block) => [block.id, block]));
  const rejected = new Set(Object.keys(marks).filter((id) => decisions[id] === "reject"));
  if (rejected.size > 0 && Object.keys(marks).every((id) => marks[id] === "keep" || rejected.has(id))) return base;
  const next = proposed.filter((block) => !rejected.has(block.id)).map((block) => marks[block.id] === "keep" ? original.get(block.id) ?? block : block);
  return restoreSections(base, next, rejected);
}

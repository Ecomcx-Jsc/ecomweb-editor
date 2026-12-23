/** Báo lại người dùng giữ / trả / sửa tay phần AI đã làm (chỉ khi máy chủ xin, và nơi dùng nhận). */
import { inlineText } from "../../core/model";
import type { currentBlocks } from "./ops";
import type { AiChatFeedback, AiChatPort } from "./port";

export type EditorDecision = { blockId: string; status: "pending" | "kept" | "discarded" };
export type TrackedOps = {
  conversationId: number;
  messageId: number;
  changes: Set<EditorDecision>;
  discarded: Set<string>;
  text: Map<string, { before?: string; generated: string; owner: string }>;
  reported: Set<string>;
  send: AiChatPort["feedback"];
};

export function blockText(blocks: ReturnType<typeof currentBlocks>, result = new Map<string, string>()) {
  for (const block of blocks) {
    if (block.inline?.length) result.set(block.id, inlineText(block.inline));
    if (block.content?.length) blockText(block.content, result);
  }
  return result;
}

export function reportFeedback(batch: TrackedOps, kind: AiChatFeedback["kind"], diff?: string) {
  if (batch.reported.has(kind) || !batch.send) return;
  batch.reported.add(kind);
  void batch.send({ conversationId: batch.conversationId, messageId: batch.messageId, kind, diff })
    .catch(() => batch.reported.delete(kind));
}

export function changedText(before: string, after: string) {
  let start = 0, end = 0;
  while (start < before.length && start < after.length && before[start] === after[start]) start++;
  while (end < before.length - start && end < after.length - start && before[before.length - end - 1] === after[after.length - end - 1]) end++;
  return JSON.stringify({ before: before.slice(start, before.length - end), after: after.slice(start, after.length - end) });
}

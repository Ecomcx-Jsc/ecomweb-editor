/** Bản nháp của khung chat: chụp mốc và trả về mốc (canvas + ô ngoài khối của nơi dùng). */
import type { useEditor } from "../../context";
import { blockIds, type DraftState, type planDraftRewind } from "./checkpoints";
import { aiHistory, applyPostContent, currentBlocks, draftContent } from "./ops";
import type { AiChatPort } from "./port";
import { chatText, type ChatKey } from "./text";

type Editor = ReturnType<typeof useEditor>;
export interface DraftScope { editor: Editor; port: AiChatPort; docId: string; /** Trang có khung soạn. */ canvas: boolean; lang?: string }

export function snapshotDraft({ editor, port, canvas }: DraftScope, snapshotId: string): DraftState {
  const fields = { title: "", excerpt: "", slug: "", meta: {} as Record<string, unknown>, ...port.fields?.read?.() };
  if (port.multiDocument) {
    const { docs, rootId } = editor.store.getState();
    fields.meta = {
      ...fields.meta,
      parts: Object.fromEntries(Object.values(docs)
        .filter(doc => (doc.kind === "part" || doc.id === rootId) && doc.mode !== "disabled" && doc.id !== snapshotId)
        .map(doc => [doc.id, draftContent(editor, doc.id)])),
      document: snapshotId,
    };
  }
  return {
    ...(canvas && editor.store.activeDocId === snapshotId
      ? { content: draftContent(editor, snapshotId), ids: blockIds(currentBlocks(editor, snapshotId)) } : { content: undefined }),
    fields,
  };
}

/** Trả bản nháp về mốc trước tin nhắn: canvas một bước hoàn tác; không trả được chính xác thì nói rõ. */
export function restoreDraft({ editor, port, docId, lang }: DraftScope, plan: ReturnType<typeof planDraftRewind>) {
  const warn = (key: ChatKey) => port.notify?.("warning", chatText(key, undefined, lang));
  if (plan.action === "none") return;
  if (plan.action === "missing") { warn("aiChat.rewind_draft_missing"); return; }
  try {
    if (port.multiDocument) {
      const { document: originalDoc, parts } = plan.state.fields.meta;
      const wanted = Object.entries({ ...(parts as Record<string, unknown> | undefined),
        ...(typeof originalDoc === "string" && plan.state.content !== undefined ? { [originalDoc]: plan.state.content } : {}) });
      if (wanted.some(([id]) => !editor.store.doc(id) || editor.store.doc(id)?.mode === "disabled")) {
        warn("aiChat.rewind_draft_failed");
        return;
      }
      const history = aiHistory(editor);
      const mark = history.historyMark?.();
      try {
        for (const [id, content] of wanted) {
          if (JSON.stringify(draftContent(editor, id)) !== JSON.stringify(content)) applyPostContent(editor, content, id, id === originalDoc ? plan.state.ids : undefined);
        }
        port.fields?.restore?.(plan.state.fields);
      } finally {
        if (mark !== undefined) history.collapseHistory?.(mark);
      }
    } else {
      if (plan.state.content !== undefined) {
        if (editor.store.activeDocId !== docId) { warn("aiChat.rewind_draft_failed"); return; }
        applyPostContent(editor, plan.state.content, docId, plan.state.ids);
      }
      port.fields?.restore?.(plan.state.fields);
    }
    if (!plan.exact) warn("aiChat.rewind_draft_edited");
  } catch { warn("aiChat.rewind_draft_failed"); }
}

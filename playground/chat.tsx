import { useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { AiChatPanel, useEditor, type AiChatPort } from "../src/v2";

/**
 * `?aiChat=1`: khung chat AI với cổng nối giả (không gọi mạng). Câu có "chậm" thì chờ tới khi bấm Dừng; còn lại đổi chữ khối chữ đầu tiên.
 * `?aiChat=noport`: không đưa cổng. Test đọc yêu cầu đã gửi ở window.__chat.
 */
export function ChatProbe({ noPort }: { noPort: boolean }) {
  const { store } = useEditor();
  const [open, setOpen] = useState(true);
  const [review, setReview] = useState<HTMLElement | null>(null);
  const port = useMemo<AiChatPort>(() => {
    const requests: unknown[] = [];
    (window as unknown as { __chat: unknown }).__chat = { requests };
    let turn = 0;
    const wait = (ms: number, signal: AbortSignal) => new Promise<void>((resolve, reject) => {
      const timer = setTimeout(resolve, ms);
      signal.addEventListener("abort", () => { clearTimeout(timer); reject(new DOMException("Aborted", "AbortError")); }, { once: true });
    });
    return {
      document: { type: "post", key: 1 },
      storageKey: "playground-chat",
      async send(request, onEvent, signal) {
        requests.push(request);
        const n = ++turn;
        onEvent({ stage: "tool" });
        await wait(request.message.includes("chậm") ? 600_000 : 700, signal);
        const editor = request.editor as { session: string; revision: string } | undefined;
        const target = store.getState().docs[store.getState().rootId].blocks.find((b) => b.type === "paragraph");
        if (editor && target) onEvent({ exec: { id: `b${n}-${Date.now()}`, session: editor.session, revision: editor.revision, expiresAt: Date.now() + 60_000, commands: [{ op: "text", id: target.id, markdown: `AI viết lại lần ${n}.` }] } });
        onEvent({ done: true, reply: `Đã sửa đoạn mở đầu (lần ${n}).\nDòng thứ hai.`, userMessageId: n, conversationId: 3, changes: [] });
      },
      async receipt() {},
    };
  }, [store]);
  return (
    <>
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open}>Trợ lý AI</button>
      {createPortal(<div ref={setReview} style={{ position: "fixed", right: 0, bottom: 0, width: "min(400px, 100%)", zIndex: 40 }} />, document.body)}
      {createPortal(
        <AiChatPanel port={noPort ? undefined : port} open={open} onOpenChange={setOpen} reviewMount={review} closable
          blockValues={{ dynamic: {}, post: {}, meta: {} }}
          className="playground-chat" style={{ position: "fixed", right: 0, top: 52, bottom: 0, width: "min(400px, 100%)", zIndex: 50, borderLeft: "1px solid #e2e6ea" }} />,
        document.body)}
    </>
  );
}

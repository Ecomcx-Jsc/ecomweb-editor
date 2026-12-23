/** Mảnh giao diện của khung chat AI: dòng "AI đang làm gì", các phần của một lời nhờ dài. */
import { Check, LoaderCircle } from "lucide-react";
import { splitDots } from "./activity";
import { chatText } from "./text";

const cx = (...c: unknown[]) => c.filter((x): x is string => typeof x === "string" && x !== "").join(" ");

/** Dòng "AI đang làm gì": chữ việc thật + ba chấm động (đọc màn hình nghe nguyên câu). */
export function AiChatStatus({ text }: { text: string }) {
  const { text: head, dots } = splitDots(text);
  return (
    <div className="ecx-chat-scope ecx-chat-status" role="status" data-ai-status>
      <LoaderCircle aria-hidden className="ecx-chat-spin" />
      <span className="ecx-chat-truncate" key={head}>
        <span className="ecx-chat-sr">{text}</span>
        <span aria-hidden className="ecx-chat-status-text">{head}{dots && <span className="ecx-chat-dots"><i>.</i><i>.</i><i>.</i></span>}</span>
      </span>
    </div>
  );
}

/** Các phần của một lời nhờ dài: xong / đang làm / chưa tới. */
export function AiChatPlan({ steps, at, status, lang }: { steps: string[]; at: number; status: string; lang: string }) {
  return (
    <ol className="ecx-chat-scope ecx-chat-plan" aria-label={chatText("aiChat.plan", undefined, lang)} data-ai-plan>
      {steps.map((text, i) => (
        <li key={i} aria-current={i === at ? "step" : undefined} className={cx(i < at && "is-done", i === at && "is-now", i > at && "is-todo")}>
          <span aria-hidden className="ecx-chat-plan-mark">{i < at ? <Check /> : i + 1}</span>
          <span className="ecx-chat-plan-body"><span className="ecx-chat-sr">{chatText(i < at ? "aiChat.plan_done" : i === at ? "aiChat.plan_now" : "aiChat.plan_todo", undefined, lang)}: </span><span className="ecx-chat-clamp2">{text}</span>{i === at && <span className="ecx-chat-plan-status" role="status">{status}</span>}</span>
        </li>
      ))}
      {at >= steps.length && <li className="is-todo" role="status">{chatText("aiChat.review_checking", undefined, lang)}</li>}
    </ol>
  );
}

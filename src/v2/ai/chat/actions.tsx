/** Hàng nút nhỏ dưới một tin nhắn. Đứng riêng (chỉ cần kit) để khung chat khác của ứng dụng dùng lại mà không kéo theo cả trình soạn. */
import type { ReactNode } from "react";
import { IconButton } from "../../../kit";

const cx = (...c: unknown[]) => c.filter((x): x is string => typeof x === "string" && x !== "").join(" ");

export interface AiChatMessageAction { key: string; label: string; icon: ReactNode; onClick: () => void; attr: string }

function ago(at: number, locale: string) {
  const s = (at - Date.now()) / 1000, a = Math.abs(s);
  try {
    const rtf = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
    if (a < 60) return rtf.format(0, "second");
    if (a < 3600) return rtf.format(Math.round(s / 60), "minute");
    if (a < 86400) return rtf.format(Math.round(s / 3600), "hour");
    if (a < 86400 * 30) return rtf.format(Math.round(s / 86400), "day");
  } catch { /* rơi xuống ngày */ }
  return new Date(at).toLocaleDateString(locale);
}

/**
 * Hàng icon nhỏ dưới tin nhắn: người dùng căn phải, AI căn trái, kèm giờ gửi. Hai tin cuối (`last`) luôn hiện;
 * tin cũ chỉ nổi lên khi rê / focus vào phần tử cha có class `ecx-chat-msg` (cảm ứng luôn hiện).
 */
export function AiChatActions({ role, at, actions, meta, last, locale }: { role: "user" | "assistant"; at?: number; actions: AiChatMessageAction[]; meta?: string; last?: boolean; locale: string }) {
  if (!actions.length && !at) return null;
  return (
    <div className={cx("ecx-chat-scope ecx-chat-actions", !last && "is-old", role === "user" && "is-user")}>
      {actions.map((a) => <IconButton key={a.key} size="sm" variant="ghost" label={a.label} onClick={a.onClick} {...{ [a.attr]: true }}>{a.icon}</IconButton>)}
      {at ? <time dateTime={new Date(at).toISOString()} title={new Date(at).toLocaleString(locale)}>{ago(at, locale)}{meta ? ` · ${meta}` : ""}</time> : null}
    </div>
  );
}

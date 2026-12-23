import { format, messages } from "../../../i18n";
import type { vi } from "../../../locales/vi";

export type ChatKey = `aiChat.${keyof typeof vi.aiChat}`;

/** Chữ của khung chat AI theo ngôn ngữ của trình soạn (`labels.lang`). */
export function chatText(key: ChatKey, vars?: Record<string, string | number>, lang?: string | null): string {
  const text = messages("aiChat", lang)[key.slice("aiChat.".length)];
  return typeof text === "string" ? format(text, vars) : key;
}

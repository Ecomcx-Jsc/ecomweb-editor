import { format, messages } from "../../../i18n";
import type { vi } from "../../../locales/vi";

export type ChatKey = `aiChat.${keyof typeof vi.aiChat}` | `aiReview.${keyof typeof vi.aiReview}`;

/** Chữ của khung chat AI theo ngôn ngữ của trình soạn (`labels.lang`). */
export function chatText(key: ChatKey, vars?: Record<string, string | number>, lang?: string | null): string {
  const [ns, name] = key.split(".");
  const text = messages(ns, lang)[name];
  return typeof text === "string" ? format(text, vars) : key;
}

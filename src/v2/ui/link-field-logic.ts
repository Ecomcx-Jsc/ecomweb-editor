import type { LinkHit } from "../core/host";

/** URL đầy đủ / đường dẫn gốc / neo → nhập thẳng; còn lại là chữ để tìm bài. */
export const isDirectLink = (s: string): boolean => /^(https?:|mailto:|tel:|#|\/)/i.test(s.trim());
/** Chữ cần tìm (bỏ "/" đầu); URL trực tiếp hoặc rỗng → null (không tìm). */
export const searchQueryOf = (s: string): string | null => { const t = s.trim(); return !t || /^(https?:|mailto:|tel:|#)/i.test(t) ? null : t.replace(/^\//, ""); };
/** Khớp URL với một gợi ý đã chọn → thẻ gọn; ngoài ra là ô gõ. */
export const pickedOf = (value: string, picked: LinkHit | null): LinkHit | null => (picked && value && picked.url === value ? picked : null);

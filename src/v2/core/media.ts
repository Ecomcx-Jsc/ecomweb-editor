import type { MediaItem, MediaKind } from "../../shared/types";

/** srcset (gốc + các cỡ đã tạo) và bản WebP của ảnh thư viện → trình duyệt chọn file vừa khung (điện thoại không tải ảnh gốc). Dưới 2 cỡ thì không cần. */
export function mediaSrcsets(m: MediaItem): { srcset?: string; webpSrcset?: string } {
  const cands = Object.values(m.sizes ?? {}).filter((s) => s?.url && s.width > 0).map((s) => ({ w: s.width, url: s.url, webp: s.webpUrl }));
  if (m.width && m.width > 0) cands.push({ w: m.width, url: m.url, webp: m.webpUrl });
  const uniq = [...new Map(cands.map((c) => [c.w, c])).values()].sort((a, b) => a.w - b.w);
  if (uniq.length < 2) return {};
  const webp = uniq.filter((c) => c.webp);
  return { srcset: uniq.map((c) => `${c.url} ${c.w}w`).join(", "), webpSrcset: webp.length > 1 ? webp.map((c) => `${c.webp} ${c.w}w`).join(", ") : undefined };
}

export function readableMediaName(fileName: string): string {
  return fileName.replace(/\.[^.]+$/, "").replace(/[._-]+/g, " ").replace(/\s+/g, " ").trim();
}

/** Thuộc tính ghi vào khối từ tệp media đã chọn / tải lên. */
export function mediaAttrs(kind: MediaKind, items: MediaItem[]): Record<string, unknown> {
  if (kind === "gallery") return { images: items.map((m) => ({ src: m.url, alt: m.alt || readableMediaName(m.fileName) || undefined, width: m.width ?? undefined, height: m.height ?? undefined, id: m.id, ...mediaSrcsets(m) })) };
  const m = items[0];
  const sized = kind === "image" || kind === "video";   // video: width/height giữ khung đúng tỉ lệ trước khi tải (không nhảy layout)
  return { src: m.url, alt: kind === "image" ? m.alt || readableMediaName(m.fileName) || undefined : undefined, name: kind !== "image" ? m.fileName : undefined, mime: m.mimeType, mediaId: m.id, ...(kind === "image" ? mediaSrcsets(m) : {}),
    ...(kind === "video" && m.posterUrl ? { poster: m.posterUrl } : {}), width: sized ? m.width ?? undefined : undefined, height: sized ? m.height ?? undefined : undefined };
}

import { normalizeContent } from "@ecomcx/ecomweb-content";

/**
 * Mẫu (pattern): đoạn nội dung dựng sẵn (giới thiệu, tính năng, bảng giá, kêu gọi hành động…) — chèn = chép khối vào bài,
 * sau đó sửa tự do (không liên kết với mẫu). Nguồn: lõi (registerCorePatterns), theme (patterns/*.json), plugin (registerPattern).
 */
export interface Pattern {
  /** Tên duy nhất: lõi "core/…", theme "theme/…", plugin "slug-plugin/…". */
  name: string;
  title: string;
  description?: string;
  /** Nhóm trong trình chèn: hero, features, cta, pricing, testimonials, faq, team, contact, text, gallery, footer, header… */
  category: string;
  keywords?: string;
  /** Nội dung: cây khối (`{ type: "doc", content }`), mảng khối, hoặc `{ version, blocks }` của @ecomcx/ecomweb-content. */
  content: unknown;
  /** Mẫu do người dùng tạo: id của mẫu. */
  ref?: number;
  /** Mẫu đồng bộ: chèn thành tham chiếu (`syncedPattern { ref }`) thay vì chép khối. */
  synced?: boolean;
}

const patterns = new Map<string, Pattern>();
const listeners = new Set<() => void>();
let snapshot: Pattern[] = [];
const changed = () => { snapshot = [...patterns.values()]; listeners.forEach((l) => l()); };

export function registerPattern(p: Pattern) { patterns.set(p.name, p); changed(); }
export function unregisterPattern(name: string) { if (patterns.delete(name)) changed(); }
export const registeredPatterns = (): Pattern[] => snapshot;
export function onPatternsChange(l: () => void) { listeners.add(l); return () => { listeners.delete(l); }; }

/** Khối của mẫu (đã chuẩn hoá theo @ecomcx/ecomweb-content). */
export function patternNodes(p: Pattern): Array<Record<string, unknown>> {
  const raw = Array.isArray(p.content) ? { type: "doc", content: p.content } : p.content;
  const { doc } = normalizeContent(raw);
  const main = doc.blocks.find((b) => b.type === "richtext");
  return ((main?.data as { content?: Array<Record<string, unknown>> } | undefined)?.content ?? []);
}

/** Bên trong mẫu có gì, một dòng ngắn (loại khối + chữ): để AI chọn mẫu theo việc cần làm, không chỉ theo tên. */
export function patternOutline(p: Pattern, limit = 400): string {
  const text = (n: Record<string, unknown>): string => n.type === "text" ? String(n.text ?? "") : ((n.content ?? []) as Array<Record<string, unknown>>).map(text).join("");
  const walk = (nodes: Array<Record<string, unknown>>): string => nodes.map((n) => {
    const kids = ((n.content ?? []) as Array<Record<string, unknown>>).filter((c) => c.type !== "text");
    const attrs = (n.attrs ?? {}) as Record<string, unknown>;
    const words = kids.length ? "" : (text(n) || [attrs.heading, attrs.title, attrs.text].find((x) => typeof x === "string") as string || "").trim();
    return `${n.type}${words ? ` "${words.length > 40 ? words.slice(0, 39) + "…" : words}"` : ""}${kids.length ? ` [${walk(kids)}]` : ""}`;
  }).join(", ");
  try { const s = walk(patternNodes(p)); return s.length > limit ? s.slice(0, limit - 1) + "…" : s; } catch { return ""; }
}

/** Ô ảnh: khối ảnh thường, hoặc nhóm màu chỉ chứa một biểu tượng (chờ ảnh của chủ shop). */
export const isPictureSlot = (n: { type?: unknown; attrs?: any; content?: unknown }): boolean => n.type === "image" ? !n.attrs?.bindings
  : n.type === "group" && !!n.attrs?.style?.gradient && Array.isArray(n.content) && n.content.length === 1 && n.content[0].type === "icon";

/** Mẫu có mấy ô ảnh, mấy biểu tượng: để AI gửi đủ ảnh và biểu tượng đúng nghề khi chèn. */
export function patternSlots(p: Pattern): string | undefined {
  let pictures = 0, icons = 0;
  const walk = (nodes: Array<Record<string, unknown>>) => nodes.forEach((n) => { if (isPictureSlot(n)) pictures++; if (n.type === "icon") icons++; if (Array.isArray(n.content)) walk(n.content as never); });
  try { walk(patternNodes(p)); } catch { return undefined; }
  return [pictures && `images: ${pictures}`, icons && `icons: ${icons}`].filter(Boolean).join(", ") || undefined;
}

// Lõi không còn mẫu dựng sẵn (xoá 16/11 để thiết kế lại từng mẫu có nghiên cứu); mẫu của theme / plugin vẫn đăng ký bằng registerPattern.
/** Giữ API cũ: ứng dụng vẫn gọi, hiện không có mẫu lõi nào để đăng ký. */
export function registerCorePatterns(locale = "vi") {
  // Mẫu duy nhất của lõi: trang bài viết dùng gắn dữ liệu (tiêu đề, tác giả, ngày, ảnh, tóm tắt lấy từ bài đang xem) — người dùng thấy ngay cách làm mẫu.
  const bnd = (field: string) => ({ source: "core/post", args: { field } });
  const en = locale === "en";
  registerPattern({
    name: "core/post-page", category: "post", keywords: "bai viet mau tieu de tac gia ngay anh tom tat post template",
    title: en ? "Post page" : "Trang bài viết", description: en ? "Title, author, date, image and summary filled automatically from each post." : "Tiêu đề, tác giả, ngày, ảnh và tóm tắt tự lấy từ từng bài viết.",
    content: { type: "doc", content: [
      { type: "heading", attrs: { level: 1, bindings: { content: bnd("title") } }, content: [{ type: "text", text: en ? "Post title" : "Tiêu đề bài viết" }] },
      { type: "paragraph", attrs: { bindings: { content: bnd("author") } }, content: [{ type: "text", text: en ? "Author" : "Tác giả" }] },
      { type: "paragraph", attrs: { bindings: { content: bnd("date") } }, content: [{ type: "text", text: en ? "Date" : "Ngày đăng" }] },
      { type: "image", attrs: { src: "", alt: "", bindings: { src: bnd("featuredImage"), alt: bnd("title") } } },
      { type: "paragraph", attrs: { bindings: { content: bnd("excerpt") } }, content: [{ type: "text", text: en ? "Summary" : "Tóm tắt" }] },
    ] },
  });
}

export const PATTERN_CATEGORIES = ["post", "hero", "features", "stats", "steps", "cta", "pricing", "testimonials", "faq", "team", "logos", "contact", "text", "gallery", "header", "footer"];

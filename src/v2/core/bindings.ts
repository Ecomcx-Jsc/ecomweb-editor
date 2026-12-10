import { CORE_BINDABLE as CONTENT_BINDABLE } from "@ecomcx/ecomweb-content";
import { msgs } from "../../i18n";
import type { DynamicData } from "./host";
import type { BNode } from "./model";

/**
 * Gắn dữ liệu trong trình soạn (attrs.bindings, @ecomcx/ecomweb-content 1.15): chọn nguồn cho thuộc tính của khối, xem trước giá trị.
 * Website lấy giá trị thật lúc hiển thị (theme-sdk: CORE_BINDING_SOURCES + bindingSources của plugin).
 * Plugin đăng ký nguồn cho trình soạn: registerBindingSource (admin-sdk) — tên trùng với nguồn phía website.
 */
export interface EditorBindingSource {
  /** "nhóm/tên" — trùng tên nguồn phía website. */
  name: string;
  label: string;
  /** Trường chọn được (đặt vào args[argKey]). Không có → ô nhập tự do. */
  /** `kind`: loại giá trị (chữ / ngày / liên kết / ảnh) — bảng cài đặt chỉ cho chọn trường hợp loại với ô đang gắn (không gắn tiêu đề bài vào ô ảnh). Không khai báo = hợp mọi ô. */
  fields?: Array<{ value: string; label: string; kind?: BindingKind }>;
  /** Tham số do ô chọn / ô nhập đặt (mặc định "field"). */
  argKey?: string;
  /** Chỉ cho các thuộc tính này (vd ["src"] cho nguồn ảnh). Mặc định mọi thuộc tính gắn được. */
  attributes?: string[];
  /**
   * Giá trị MẪU đúng kiểu, hiện khi `preview` chưa có dữ liệu thật (bài chưa có tóm tắt, chưa chọn bài…) — để thấy hình dạng ngoài website.
   * Theo trường đang chọn (args[argKey]). Không có → hiện tên nguồn trong ngoặc vuông.
   */
  sample?(args: Record<string, string | number | boolean>): string | undefined;
  /** Giá trị xem trước trong trình soạn (dữ liệu mẫu của trang đang sửa). */
  preview?(args: Record<string, string | number | boolean>, ctx: { dynamic?: DynamicData }): string | undefined | Promise<string | undefined>;
}

export type BindingKind = "text" | "date" | "link" | "image";
export interface Binding { source: string; args?: Record<string, string | number | boolean> }

/** Thuộc tính gắn được của khối lõi; khối plugin khai báo bằng BlockType.bindable. */
export const CORE_BINDABLE: Record<string, readonly string[]> = CONTENT_BINDABLE;

const sources = new Map<string, EditorBindingSource>();
const listeners = new Set<() => void>();
let snapshot: EditorBindingSource[] = [];
const changed = () => { snapshot = [...sources.values()]; listeners.forEach((l) => l()); };
export function registerBindingSource(src: EditorBindingSource) { sources.set(src.name, src); changed(); }
export function unregisterBindingSource(name: string) { if (sources.delete(name)) changed(); }
export const bindingSources = () => snapshot;
export const bindingSource = (name: string) => sources.get(name);
export const subscribeBindingSources = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

/** Nguồn lõi (trùng tên với CORE_BINDING_SOURCES của theme-sdk). Nhãn theo ngôn ngữ. */
export function registerCoreBindingSources(lang: string) {
  const t = msgs("bindings", lang);
  const SAMPLE_POST: Record<string, string> = {
    title: t.sampleTitle, excerpt: t.sampleExcerpt, date: new Date().toLocaleDateString(lang === "en" ? "en" : "vi"), modified: new Date().toLocaleDateString(lang === "en" ? "en" : "vi"),
    author: t.sampleAuthor, authorBio: t.sampleAuthorBio, category: t.sampleCategory, comments: "12", link: "/bai-viet-mau", slug: "bai-viet-mau", id: "123",
  };
  registerBindingSource({
    name: "core/post", label: t.srcPost,
    fields: [
      { value: "title", label: t.fTitle, kind: "text" }, { value: "excerpt", label: t.fExcerpt, kind: "text" }, { value: "date", label: t.fDate, kind: "date" },
      { value: "author", label: t.fAuthor, kind: "text" }, { value: "link", label: t.fLink, kind: "link" }, { value: "featuredImage", label: t.fFeaturedImage, kind: "image" },
      { value: "featuredImageAlt", label: t.fFeaturedImageAlt, kind: "text" }, { value: "category", label: t.fCategory, kind: "text" }, { value: "modified", label: t.fModified, kind: "date" },
      { value: "comments", label: t.fComments, kind: "text" }, { value: "authorAvatar", label: t.fAuthorAvatar, kind: "image" }, { value: "authorBio", label: t.fAuthorBio, kind: "text" }, { value: "slug", label: t.fSlug, kind: "text" }, { value: "id", label: "ID", kind: "text" },
    ],
    sample: (args) => SAMPLE_POST[String(args.field)],
    preview: (args, { dynamic }) => {
      const p = dynamic?.post;
      switch (args.field) {
        case "title": return p?.title; case "excerpt": return p?.excerpt; case "date": return p?.date; case "author": return p?.author;
        case "featuredImage": return p?.image ?? undefined; case "link": return "/…";
        case "category": return p?.category; case "comments": return p?.comments === undefined ? undefined : String(p.comments);
        case "modified": return p?.date; case "slug": return "slug-bai-viet"; case "id": return "123";
        default: return undefined;
      }
    },
  });
  registerBindingSource({ name: "core/post-meta", label: t.srcPostMeta, argKey: "key", sample: () => t.sampleMeta, preview: (args) => (args.key ? `{${args.key}}` : undefined) });
  registerBindingSource({
    name: "core/site", label: t.srcSite,
    fields: [{ value: "title", label: t.fSiteTitle, kind: "text" }, { value: "tagline", label: t.fTagline, kind: "text" }, { value: "url", label: "URL", kind: "link" }, { value: "logo", label: "Logo", kind: "image" }],
    sample: (args) => (args.field === "title" ? t.sampleSiteTitle : args.field === "tagline" ? t.sampleTagline : args.field === "url" ? "https://example.com" : undefined),
    preview: (args, { dynamic }) => (args.field === "title" ? dynamic?.site?.title : args.field === "tagline" ? dynamic?.site?.tagline : args.field === "logo" ? dynamic?.site?.logo ?? undefined : undefined),
  });
}

export const bindingsOf = (b: BNode) => (b.attrs.bindings as Record<string, Binding> | undefined) ?? undefined;

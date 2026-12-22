import { exampleOf, fillEmpty, samplePng } from "../core/block-examples";
import type { BNode } from "../core/model";
import type { BlockTypeRegistry } from "../core/registry";

/** Khối có nội dung mẫu cho "chèn hết mọi khối". `filled: false` = khối cần tệp mà không có tệp mẫu (video, âm thanh…). */
export function sampleBlock(registry: BlockTypeRegistry, type: string, lang: string, images: string[]): { node: BNode; filled: boolean } {
  const node = exampleOf(type, lang, () => registry.create(type));
  const vi = !lang.startsWith("en");
  const picture = (n: number) => images[n % images.length] ?? samplePng(n % 2 ? [242, 98, 81] : [26, 89, 123], [214, 230, 239], 64, 48);
  const alt = vi ? "Ảnh mẫu" : "Sample image";
  const attrs: Record<string, unknown> = {
    image: { src: picture(0), alt }, imageBox: { src: picture(1), alt }, imageOverlay: { src: picture(0), alt }, cover: { src: picture(1) },
    gallery: { images: [0, 1, 2].map((n) => ({ src: picture(n), alt: `${alt} ${n + 1}` })) },
    embed: { url: "https://www.youtube.com/watch?v=aqz-KE-bpKQ" }, map: { address: vi ? "Hồ Hoàn Kiếm, Hà Nội" : "Hoan Kiem Lake, Hanoi" },
    customHtml: { html: vi ? "<p>Đoạn HTML mẫu</p>" : "<p>Sample HTML</p>" }, shortcode: { name: "vi-du" },
  }[type] ?? {};
  const own = { ...node, attrs: { ...node.attrs, ...Object.fromEntries(Object.entries(attrs).filter(([key]) => !node.attrs[key] || (Array.isArray(node.attrs[key]) && !(node.attrs[key] as unknown[]).length))) } };
  return { node: fillEmpty(own, lang), filled: !["video", "audio", "file", "lottie"].includes(type) || !!(own.attrs.src || own.attrs.url) };
}

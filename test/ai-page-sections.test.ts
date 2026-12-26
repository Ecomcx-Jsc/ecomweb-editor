import assert from "node:assert/strict";
import { test } from "node:test";
import type { BNode } from "../src/v2/core/model";
import { EditorStore } from "../src/v2/core/store";
import { BlockTypeRegistry } from "../src/v2/core/registry";
import { registerCoreBlocks } from "../src/v2/blocks";
import { labelsV2 } from "../src/v2/labels";
import { runAiOps } from "../src/v2/ai/run-ops";

/** Mẫu lệnh lõi dạy AI khi dựng cả trang (SiteChatDocuments): phải ra đúng dải nền, lưới thẻ và biểu mẫu thật. */
test("the section recipe the site builder teaches is inserted as written", async () => {
  const registry = new BlockTypeRegistry(), labels = labelsV2("vi");
  registerCoreBlocks(registry, labels);
  const store = new EditorStore({ blocks: [] });
  const band = (background: string | undefined, children: unknown[]) => ({ op: "block.insert", type: "group", to: "end",
    attrs: { align: "full", blockStyle: "section", style: { padding: { base: { top: "3xl", bottom: "3xl" }, mobile: { top: "2xl", bottom: "2xl" } }, ...(background ? { color: { background } } : {}) } }, children });
  const r = await runAiOps({ store, registry, labels, colors: { primary: "#1a597b", surface: "#f3f6f7", dark: "#16262f" } } as never, [
    band("surface", [{ type: "heading", attrs: { level: 1 }, text: "Khám răng cho cả nhà" }, { type: "paragraph", text: "Đặt lịch trước, tới là khám." },
      { type: "buttons", children: [{ type: "button", text: "Đặt lịch", href: "/dat-lich" }] }]),
    band(undefined, [{ type: "heading", attrs: { level: 2 }, text: "Dịch vụ" },
      { type: "group", attrs: { style: { layout: { type: "grid", columns: { base: 3, tablet: 2, mobile: 1 } }, gap: { base: "lg" } } },
        children: [{ type: "iconBox", attrs: { icon: "heart", title: "Trẻ em", text: "Khám nhẹ nhàng." } }, { type: "iconBox", attrs: { icon: "shield", title: "Người lớn", text: "Kiểm tra định kỳ." } }] }]),
    band(undefined, [{ type: "columns", widths: [55, 45], children: [
      { type: "column", children: [{ type: "heading", attrs: { level: 2 }, text: "Quy trình" }, { type: "buttons", children: [{ type: "button", text: "Gọi", href: "/lien-he", variant: "outline" }] }] },
      { type: "column", children: [{ type: "iconBox", attrs: { media: "number", number: "1", title: "Đặt lịch", text: "Chọn giờ." } }] }] }]),
    band("surface", [{ type: "form", attrs: { submitText: "Gửi yêu cầu" }, children: [
      { type: "formField", attrs: { kind: "text", name: "name", label: "Họ tên", required: true, width: "half" } },
      { type: "formField", attrs: { kind: "tel", name: "phone", label: "Số điện thoại", required: true, width: "half" } }] }]),
  ] as never);
  assert.deepEqual(r.results?.map((x) => x.reason ?? "ok"), ["ok", "ok", "ok", "ok"]);
  const blocks = store.getState().docs.root.blocks as any[];
  assert.deepEqual(blocks.map((b) => [b.type, b.attrs.align, b.attrs.blockStyle, b.attrs.style?.color?.background, b.attrs.style?.padding?.base?.top]),
    [["group", "full", "section", "surface", "3xl"], ["group", "full", "section", undefined, "3xl"], ["group", "full", "section", undefined, "3xl"], ["group", "full", "section", "surface", "3xl"]]);
  assert.equal(blocks[0].content[0].attrs.level, 1);
  const grid = blocks[1].content[1] as BNode & { attrs: any };
  assert.deepEqual(grid.attrs.style.layout.columns, { base: 3, tablet: 2, mobile: 1 });
  assert.deepEqual(grid.content!.map((b) => b.attrs.title), ["Trẻ em", "Người lớn"]);
  const sides = blocks[2].content[0].content;
  assert.deepEqual(sides.map((c: any) => Math.round(c.attrs.width)), [55, 45]);
  assert.equal(sides[0].content[1].content[0].attrs.variant, "outline");
  assert.deepEqual([sides[1].content[0].attrs.media, sides[1].content[0].attrs.number], ["number", "1"]);
  assert.deepEqual(blocks[3].content[0].content.map((b: any) => [b.attrs.kind, b.attrs.name]), [["text", "name"], ["tel", "phone"]]);
});

/** Các kiểu sinh động trong cùng phần dạy: bìa ảnh, trình chiếu, ảnh trượt, ảnh phủ chữ, số đếm, thẻ tab. */
test("the lively sections the site builder teaches are inserted as written", async () => {
  const registry = new BlockTypeRegistry(), labels = labelsV2("vi");
  registerCoreBlocks(registry, labels);
  const store = new EditorStore({ blocks: [] });
  const src = "/uploads/2026/12/a.webp";
  const slide = (title: string) => ({ type: "group", attrs: { style: { padding: { base: "lg" }, radius: "lg", color: { background: "surface" } } }, children: [{ type: "heading", attrs: { level: 3 }, text: title }, { type: "paragraph", text: "Mô tả." }] });
  const r = await runAiOps({ store, registry, labels, colors: { dark: "#16262f" } } as never, [
    { op: "block.insert", type: "cover", to: "end", attrs: { align: "full", src, overlay: "#16262f", opacity: 55, minHeight: "520px" }, children: [{ type: "heading", attrs: { level: 1 }, text: "Hải sản tươi" }, { type: "buttons", children: [{ type: "button", text: "Đặt bàn", href: "/dat-ban" }] }] },
    { op: "block.insert", type: "carousel", to: "end", attrs: { slidesPerView: 3, slidesTablet: 2, slidesMobile: 1, arrows: true, dots: true }, children: [slide("Một"), slide("Hai"), slide("Ba"), slide("Bốn")] },
    { op: "block.insert", type: "gallery", to: "end", attrs: { layout: "slider", columns: 3, images: [{ src, alt: "A" }, { src, alt: "B" }, { src, alt: "C" }, { src, alt: "D" }] } },
    { op: "block.insert", type: "imageOverlay", to: "end", attrs: { src, alt: "Phòng riêng", title: "Phòng riêng", subtitle: "Cho nhóm đông.", href: "/khong-gian" } },
    { op: "block.insert", type: "counter", to: "end", attrs: { end: 12, suffix: " năm", title: "Kinh nghiệm" } },
    { op: "block.insert", type: "tabs", to: "end", children: [{ type: "tab", attrs: { title: "Món nướng" }, children: [{ type: "paragraph", text: "Tôm." }] }, { type: "tab", attrs: { title: "Lẩu" }, children: [{ type: "paragraph", text: "Lẩu." }] }] },
  ] as never);
  assert.deepEqual(r.results?.map((x) => [x.reason ?? "ok", x.warnings ?? []]), Array(6).fill(["ok", []]));
  const [cover, carousel, gallery, , , tabs] = store.getState().docs.root.blocks as any[];
  assert.equal(cover.content[0].content?.length ?? cover.content.length, 2);
  assert.equal(carousel.content.length, 4);
  assert.equal(gallery.attrs.images.length, 4);
  assert.deepEqual(tabs.content.map((t: any) => t.attrs.title), ["Món nướng", "Lẩu"]);
});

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

/** Mẫu dựng sẵn phần dạy AI dùng khi dựng trang: chỉ gửi chữ + ảnh, dải nền và lưới thẻ do trình soạn dựng. */
test("the presets the site builder teaches are inserted as written", async () => {
  const registry = new BlockTypeRegistry(), labels = labelsV2("vi");
  registerCoreBlocks(registry, labels);
  const store = new EditorStore({ blocks: [] });
  const src = "/uploads/2026/12/a.webp";
  const band = (rest: object) => ({ op: "block.insert", type: "group", preset: "band", to: "end", ...rest });
  const r = await runAiOps({ store, registry, labels, colors: { primary: "#1a597b", surface: "#f3f6f7", dark: "#16262f" } } as never, [
    { op: "block.insert", type: "cover", preset: "left", to: "end", align: "full", level: 1, src, alt: "Phòng khám", eyebrow: "Nha khoa", title: "Khám răng cho cả nhà", text: "Đặt lịch trước.", buttons: [{ text: "Đặt lịch", href: "/dat-lich" }] },
    band({ background: "surface", title: "Dịch vụ", text: "Chọn đúng nhu cầu.", center: true, buttons: [{ text: "Xem thêm", href: "/dich-vu" }],
      children: [{ type: "group", preset: "cards", columns: 3, items: [{ icon: "heart", title: "Trẻ em", text: "Nhẹ nhàng.", href: "/tre-em" }, { icon: "shield", title: "Người lớn", text: "Định kỳ." }, { icon: "clock", title: "Cấp cứu", text: "Nhanh." }] }] }),
    band({ title: "Quy trình", children: [{ type: "group", preset: "steps", items: [{ title: "Gọi", text: "Báo tên." }, { title: "Đến", text: "Đúng giờ." }] }] }),
    band({ background: "dark", title: "Hỏi chúng tôi", children: [{ type: "form", preset: "booking", submitText: "Đặt lịch" }] }),
    band({ title: "Không gian", children: [{ type: "group", preset: "grid", columns: 2, children: [{ type: "imageOverlay", preset: "corner", src, alt: "Phòng", title: "Phòng", subtitle: "Riêng", href: "/khong-gian" }] },
      { type: "carousel", preset: "cards", items: [{ src, title: "Một", text: "A", button: "Xem", href: "/mot" }, { title: "Hai", text: "B" }] }] }),
    band({ children: [{ type: "columns", widths: [55, 45], children: [{ type: "column", children: [{ type: "heading", level: 2, text: "Chữ" }] }, { type: "column", children: [{ type: "iconList", attrs: { items: [{ text: "Một" }] } }] }] }] }),
  ] as never);
  assert.deepEqual(r.results?.map((x) => [x.reason ?? "ok", x.warnings ?? []]), Array(6).fill(["ok", []]));
  const [cover, services, steps, booking, space] = store.getState().docs.root.blocks as any[];
  const find = (b: any, type: string): any[] => [...(b.type === type ? [b] : []), ...(Array.isArray(b.content) ? b.content : []).flatMap((x: any) => find(x, type))];
  assert.equal(cover.attrs.align, "full");
  assert.equal(cover.attrs.style.textAlign.base, "left");
  assert.deepEqual(find(cover, "heading").map((h) => h.attrs.level), [1]);
  assert.deepEqual([services.attrs.align, services.attrs.blockStyle, services.attrs.style.color.background, services.attrs.style.padding.base.top, services.attrs.style.textAlign.base], ["full", "section", "surface", "3xl", "center"]);
  assert.deepEqual(services.content.map((b: any) => b.type), ["heading", "paragraph", "group", "buttons"]);
  assert.deepEqual(services.content[2].attrs.style.layout, { type: "grid", columns: { base: 3, tablet: 2, mobile: 1 } });
  // Thẻ trên dải nền xám phải có nền trắng, không chìm vào nền
  assert.deepEqual(find(services, "iconBox").map((b) => [b.attrs.icon, b.attrs.title, b.attrs.parts?.box?.style?.color?.background]), [["heart", "Trẻ em", "background"], ["shield", "Người lớn", "background"], ["clock", "Cấp cứu", "background"]]);
  assert.deepEqual(find(steps, "iconBox").map((b) => [b.attrs.media, b.attrs.number, b.attrs.parts?.box?.style?.color?.background]), [["number", "1", "surface"], ["number", "2", "surface"]]);
  assert.deepEqual(find(steps, "group")[1].attrs.style.layout.columns, { base: 2, tablet: 2, mobile: 1 });
  assert.deepEqual(booking.attrs.style.color, { background: "dark", text: "#ffffff" });
  // Theme không có màu "dark": vẫn phải là nền tối, không phải chữ trắng trên nền trắng
  await runAiOps({ store, registry, labels, colors: { primary: "#1a597b" } } as never, [band({ background: "dark", title: "Gọi" })] as never);
  assert.equal((store.getState().docs.root.blocks as any[]).at(-1).attrs.style.color.background, "#16262f");
  assert.equal(find(booking, "formField").length, 5);
  assert.deepEqual([find(space, "imageOverlay")[0].attrs.title, find(space, "imageOverlay")[0].attrs.vAlign], ["Phòng", "bottom"]);
  assert.equal(find(space, "carousel")[0].content.length, 2);
});

test("a row of cards that all carry the same icon, or none, is made without icons", async () => {
  const registry = new BlockTypeRegistry(), labels = labelsV2("vi");
  registerCoreBlocks(registry, labels);
  const medias = async (items: unknown[], preset = "cards") => {
    const store = new EditorStore({ blocks: [] });
    const r = await runAiOps({ store, registry, labels, colors: {} } as never, [{ op: "block.insert", type: "group", preset, to: "end", items }] as never);
    assert.deepEqual(r.results?.map((x) => x.reason ?? "ok"), ["ok"]);
    const found: unknown[] = [], walk = (list?: any) => { if (Array.isArray(list)) for (const b of list) { if (b.type === "iconBox") found.push(b.attrs.media); walk(b.content); } };
    walk(store.getState().docs.root.blocks);
    return found;
  };
  assert.deepEqual(await medias([{ title: "A", icon: "star" }, { title: "B", icon: "star" }]), ["none", "none"]);
  assert.deepEqual(await medias([{ title: "A" }, { title: "B" }]), ["none", "none"]);
  assert.ok(!(await medias([{ title: "A", icon: "users" }, { title: "B", icon: "clock" }])).includes("none"));
  assert.deepEqual(await medias([{ title: "A" }, { title: "B" }], "steps"), ["number", "number"]);
  // Tiêu đề, lời dẫn viết ngay trên hàng thẻ không được mất
  const store = new EditorStore({ blocks: [] });
  await runAiOps({ store, registry, labels, colors: {} } as never, [{ op: "block.insert", type: "group", preset: "cards", to: "end", title: "Dịch vụ", text: "Lời dẫn", items: [{ title: "A" }] }] as never);
  const made = store.getState().docs.root.blocks.at(-1) as any;
  assert.deepEqual(made.content.map((b: any) => b.type), ["heading", "paragraph", "group"]);
});

test("form fields the assistant names with dashes or twice still reach the website", async () => {
  const registry = new BlockTypeRegistry(), labels = labelsV2("vi");
  registerCoreBlocks(registry, labels);
  const store = new EditorStore({ blocks: [] });
  const r = await runAiOps({ store, registry, labels, colors: { primary: "#1a597b" } } as never, [{ op: "block.insert", type: "group", preset: "band", background: "primary", to: "end", title: "Báo giá", children: [
    { type: "form", children: [{ type: "formField", attrs: { kind: "text", name: "ho-ten", label: "Họ tên" } }, { type: "formField", attrs: { kind: "text", name: "ho_ten", label: "Tên khác" } },
      { type: "formField", attrs: { kind: "text", label: "Công ty", showIf: "ho-ten=A-B" } }] }, { type: "form", preset: "contact", title: "Liên hệ", text: "Lời dẫn" }] }] as never);
  assert.deepEqual(r.results?.map((x) => x.reason ?? "ok"), ["ok"]);
  const all: any[] = [], walk = (b: any): void => { all.push(b); (Array.isArray(b.content) ? b.content : []).forEach(walk); };
  (store.getState().docs.root.blocks as any[]).forEach(walk);
  const fields = all.filter((b) => b.type === "formField").slice(0, 3);
  assert.deepEqual(fields.map((f) => f.attrs.name), ["ho_ten", "ho_ten_2", "text"]);
  assert.equal(fields[2].attrs.showIf, "ho_ten=A-B");
  assert.ok(!all.some((b) => b.attrs?.style?.color?.text === "muted"), "chữ nhạt không nằm trên dải đậm");
});

test("a band in a colour outside the taught set keeps readable words", async () => {
  const registry = new BlockTypeRegistry(), labels = labelsV2("vi");
  registerCoreBlocks(registry, labels);
  const color = async (background: string) => {
    const store = new EditorStore({ blocks: [] });
    await runAiOps({ store, registry, labels, colors: { primary: "#1a597b", accent: "#8a4b12" } } as never, [{ op: "block.insert", type: "group", preset: "band", background, to: "end", title: "A" }] as never);
    const c = (store.getState().docs.root.blocks as any[]).at(-1).attrs.style.color;
    return [c.background, c.text];
  };
  assert.deepEqual(await color("success"), ["surface", undefined]);
  assert.deepEqual(await color("accent"), ["accent", "#ffffff"]);
  assert.deepEqual(await color("#0a7a3a"), ["#0a7a3a", "#ffffff"]);
  assert.deepEqual(await color("#fff3d6"), ["#fff3d6", undefined]);
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { defineBlock } from "@ecomcx/ecomweb-content";
import { inlineText, makeBlock, type BNode } from "../src/v2/core/model";
import { EditorStore } from "../src/v2/core/store";
import { BlockTypeRegistry } from "../src/v2/core/registry";
import { registerCoreBlocks } from "../src/v2/blocks";
import { labelsV2 } from "../src/v2/labels";
import { registerCoreBindingSources } from "../src/v2/core/bindings";
import { AiSession, revertChange, runAiOps, type AiRunResult } from "../src/v2/ai/run-ops";
import { registerPattern, unregisterPattern } from "../src/shared/patterns";
import { aiOutline } from "../src/v2/ai/outline";

/**
 * Nghiệm thu plan 78: 60 việc cơ bản. "AI giả" = lệnh ý định một mô hình tốt sẽ gửi; chạy trên store + registry thật,
 * kiểm bài sau khi chạy (và lý do cụ thể khi việc không làm được). Việc có lỗi cố ý: AI giả gửi lại lần 2 theo lý do.
 */
const P = (id: string, text: string) => ({ ...makeBlock("paragraph", {}, text), id });
const cell = (id: string, type: "tableCell" | "tableHeader", text: string): BNode => ({ ...makeBlock(type, {}, [P(`${id}p`, text)]), id });
const item = (id: string, text: string, sub?: BNode): BNode => ({ ...makeBlock("listItem", {}, [P(`${id}p`, text), ...(sub ? [sub] : [])]), id });

function setup() {
  const registry = new BlockTypeRegistry();
  const labels = labelsV2("vi");
  registerCoreBlocks(registry, labels);
  registerCoreBindingSources("vi");
  registry.registerDefinition(defineBlock({ name: "shopx/promo", title: "Khuyến mãi", content: "none", attributes: {
    heading: { type: "string", label: "Tiêu đề khuyến mãi", default: "" },
    tone: { type: "string", enum: ["calm", "loud"], label: "Giọng", default: "calm" },
    accent: { type: "string", label: "Màu nhấn", default: "" },
  } }) as never);
  const blocks: BNode[] = [
    { ...makeBlock("heading", { level: 2 }, "Thực đơn quán Mây"), id: "h1" },
    P("p1", "Chào mừng bạn đến quán Mây, nơi có cà phê ngon nhất phố."),
    { ...makeBlock("table", {}, [
      { ...makeBlock("tableRow", {}, [cell("h0", "tableHeader", "Món"), cell("h1c", "tableHeader", "Giá")]), id: "r0" },
      { ...makeBlock("tableRow", {}, [cell("c10", "tableCell", "Cà phê sữa"), cell("c11", "tableCell", "30.000 ₫")]), id: "r1" },
      { ...makeBlock("tableRow", {}, [cell("c20", "tableCell", "Trà đào"), cell("c21", "tableCell", "35.000 ₫")]), id: "r2" },
      { ...makeBlock("tableRow", {}, [cell("c30", "tableCell", "Bạc xỉu"), cell("c31", "tableCell", "32.000 ₫")]), id: "r3" },
    ]), id: "t" },
    { ...makeBlock("bulletList", {}, [item("i1", "Wifi miễn phí"), item("i2", "Chỗ đậu xe", { ...makeBlock("bulletList", {}, [item("i21", "Xe máy")]), id: "ul2" }), item("i3", "Mở cửa 7h–22h")]), id: "ul" },
    { ...makeBlock("orderedList", {}, [item("o1", "Chọn món"), item("o2", "Thanh toán")]), id: "ol" },
    { ...makeBlock("buttons", {}, [{ ...makeBlock("button", { text: "Đặt bàn", href: "/dat-ban" }), id: "bt1" }, { ...makeBlock("button", { text: "Gọi ngay", href: "tel:0900" }), id: "bt2" }]), id: "btns" },
    { ...makeBlock("columns", {}, [{ ...makeBlock("column", {}, [P("p2", "Sáng: cà phê")]), id: "col1" }, { ...makeBlock("column", {}, [P("p3", "Tối: trà")]), id: "col2" }]), id: "cols" },
    { ...makeBlock("image", { src: "/quan.jpg", alt: "Quán" }), id: "img" },
    { ...makeBlock("iconList", { items: [{ text: "Giao hàng" }, { text: "Đặt trước" }] }), id: "icl" },
    { ...makeBlock("shopx/promo", { heading: "Giảm 10%" }), id: "promo" },
    { ...makeBlock("group", {}, [P("p5", "Liên hệ")]), id: "grp", attrs: { lock: { remove: true } } },
    P("p4", "Hẹn gặp lại!"),
  ];
  const store = new EditorStore({ blocks });
  return { store, registry, ctx: { store, registry, labels, colors: { primary: "#1a597b", accent: "#f5a623" } } };
}
type S = EditorStore;
const B = (s: S, id: string) => s.block(id)!;
const rows = (s: S) => (B(s, "t").content ?? []).map((r) => (r.content ?? []).map((c) => inlineText(c.content?.[0]?.inline)));
const items = (s: S, id = "ul") => (B(s, id).content ?? []).map((x) => inlineText(x.content?.[0]?.inline));
const top = (s: S) => s.getState().docs.root.blocks.map((b) => b.id);
const ok = (r: AiRunResult, n = 0) => assert.equal(r.results?.[n]?.ok, true, r.results?.[n]?.reason);
const fails = (r: AiRunResult, re: RegExp, n = 0) => { assert.equal(r.results?.[n]?.ok, false); assert.match(r.results![n].reason ?? "", re); };

type Task = { name: string; cmds: unknown[]; retry?: unknown[]; check(s: S, r: AiRunResult, r2?: AiRunResult): void; before?: unknown[] };
const T: Task[] = [
  { name: "thêm dòng cuối bảng", cmds: [{ op: "table.add_row", table: "t", cells: ["Trà gừng", "35.000 ₫"] }], check: (s, r) => { ok(r); assert.deepEqual(rows(s).at(-1), ["Trà gừng", "35.000 ₫"]); assert.equal(B(s, "t").content!.at(-1)!.content![0].type, "tableCell"); assert.match(r.results![0].note!, /dòng 5/); } },
  { name: "thêm dòng sau dòng 2", cmds: [{ op: "table.add_row", table: "t", after: 2, cells: ["Ca cao", "40.000 ₫"] }], check: (s) => assert.deepEqual(rows(s)[2], ["Ca cao", "40.000 ₫"]) },
  { name: "thêm dòng thiếu giá → ô trống + báo", cmds: [{ op: "table.add_row", table: "t", cells: ["Trà gừng"] }], check: (s, r) => { assert.deepEqual(rows(s).at(-1), ["Trà gừng", ""]); assert.match(r.results![0].note!, /để trống/); } },
  { name: "cả dòng dồn vào ô đầu → tách theo cột", cmds: [{ op: "table.add_row", table: "t", cells: ["Set chiều | 199.000 ₫", ""] }], check: (s, r) => { ok(r); assert.deepEqual(rows(s).at(-1), ["Set chiều", "199.000 ₫"]); } },
  { name: "chữ có gạch đứng dài hơn số cột → giữ nguyên một ô", cmds: [{ op: "table.add_row", table: "t", cells: ["A | B | C"] }], check: (s) => assert.deepEqual(rows(s).at(-1), ["A | B | C", ""]) },
  { name: "xoá dòng 3", cmds: [{ op: "table.remove_row", table: "t", row: 3 }], check: (s) => assert.deepEqual(rows(s).map((r) => r[0]), ["Món", "Cà phê sữa", "Bạc xỉu"]) },
  { name: "xoá dòng theo chữ", cmds: [{ op: "table.remove_row", table: "t", row: "Bạc xỉu" }], check: (s) => assert.equal(rows(s).length, 3) },
  { name: "thêm cột cuối", cmds: [{ op: "table.add_column", table: "t", cells: ["Ghi chú", "Ngọt", "Chua", ""] }], check: (s) => { assert.deepEqual(rows(s)[0], ["Món", "Giá", "Ghi chú"]); assert.equal(B(s, "t").content![0].content![2].type, "tableHeader"); assert.equal(rows(s)[2][2], "Chua"); } },
  { name: "thêm cột đầu", cmds: [{ op: "table.add_column", table: "t", after: 0, cells: ["STT", "1", "2", "3"] }], check: (s) => assert.deepEqual(rows(s).map((r) => r[0]), ["STT", "1", "2", "3"]) },
  { name: "xoá cột Giá", cmds: [{ op: "table.remove_column", table: "t", column: "Giá" }], check: (s) => assert.deepEqual(rows(s)[0], ["Món"]) },
  { name: "sửa 1 ô (dòng/cột số)", cmds: [{ op: "table.set_cell", table: "t", row: 2, column: 2, text: "28.000 ₫" }], check: (s) => assert.equal(rows(s)[1][1], "28.000 ₫") },
  { name: "sửa ô theo tên cột", cmds: [{ op: "table.set_cell", table: "t", row: "Trà đào", column: "Giá", text: "36.000 ₫" }], check: (s) => assert.equal(rows(s)[2][1], "36.000 ₫") },
  { name: "gộp ô sang phải", cmds: [{ op: "table.merge", table: "t", row: 4, column: 1, dir: "right" }], check: (s) => assert.equal(B(s, "t").content![3].content![0].attrs.colspan, 2) },
  { name: "bỏ hàng tiêu đề", cmds: [{ op: "table.header_row", table: "t", on: false }], check: (s) => assert.equal(B(s, "t").content![0].content![0].type, "tableCell") },
  { name: "chữ hàng tiêu đề trên tablet (nhãn VI)", cmds: [{ op: "block.set", id: "t", control: "Chữ hàng tiêu đề", value: "#1a597b", device: "tablet" }], check: (s) => assert.deepEqual(B(s, "t").attrs.tableHeaderColor, { tablet: "#1a597b" }) },
  { name: "nền hàng tiêu đề mọi khổ", cmds: [{ op: "block.set", id: "t", control: "Nền hàng tiêu đề", value: "#fff8e1" }], check: (s) => assert.equal(B(s, "t").attrs.tableHeaderBg, "#fff8e1") },
  { name: "màu hàng xen kẽ theo khoá", cmds: [{ op: "block.set", id: "t", control: "tableStripe", value: "xám nhạt" }], check: (s) => assert.equal(B(s, "t").attrs.tableStripe, "#e0e0e0") },
  { name: "chỉ máy tính: tablet/điện thoại giữ màu cũ", before: [{ op: "block.set", id: "t", control: "tableHeaderColor", value: "#000000" }], cmds: [{ op: "block.set", id: "t", control: "tableHeaderColor", value: "#e53935", device: "desktop" }], check: (s) => assert.deepEqual(B(s, "t").attrs.tableHeaderColor, { base: "#e53935", tablet: "#000000", mobile: "#000000" }) },
  { name: "đổi ý: về màu cũ", before: [{ op: "block.set", id: "t", control: "tableHeaderBg", value: "#1a597b" }, { op: "block.set", id: "t", control: "tableHeaderBg", value: "#e53935" }], cmds: [{ op: "block.set", id: "t", control: "tableHeaderBg", value: "#1a597b" }], check: (s) => assert.equal(B(s, "t").attrs.tableHeaderBg, "#1a597b") },
  { name: "ô không theo khổ → lý do → sửa lại", cmds: [{ op: "block.set", id: "t", control: "striped", value: true, device: "mobile" }], retry: [{ op: "block.set", id: "t", control: "striped", value: true }],
    check: (s, r, r2) => { fails(r, /dùng chung mọi khổ/); ok(r2!); assert.equal(B(s, "t").attrs.striped, true); } },
  { name: "thêm mục danh sách cuối", cmds: [{ op: "list.add_item", list: "ul", text: "Có ổ cắm" }], check: (s) => assert.deepEqual(items(s).at(-1), "Có ổ cắm") },
  { name: "thêm mục sau mục 1", cmds: [{ op: "list.add_item", list: "ul", after: 1, text: "Máy lạnh" }], check: (s) => assert.equal(items(s)[1], "Máy lạnh") },
  { name: "xoá mục theo chữ", cmds: [{ op: "list.remove_item", list: "ul", item: "Mở cửa 7h–22h" }], check: (s) => assert.equal(items(s).length, 2) },
  { name: "sửa mục 2", cmds: [{ op: "list.set_item", list: "ul", item: 2, text: "Chỗ đậu ô tô" }], check: (s) => assert.equal(items(s)[1], "Chỗ đậu ô tô") },
  { name: "thụt mục 3 vào", cmds: [{ op: "list.indent", list: "ul", item: 3 }], check: (s) => assert.equal(items(s).length, 2) },
  { name: "đưa mục con 2.1 ra ngoài", cmds: [{ op: "list.outdent", list: "ul", item: "2.1" }], check: (s) => assert.deepEqual(items(s), ["Wifi miễn phí", "Chỗ đậu xe", "Xe máy", "Mở cửa 7h–22h"]) },
  { name: "đưa mục con ra theo chữ", cmds: [{ op: "list.outdent", list: "ul", item: "Xe máy" }], check: (s, r) => { ok(r); assert.ok(items(s).includes("Xe máy")); } },
  { name: "đưa mục con ra theo số 2.1 (gửi dạng số)", cmds: [{ op: "list.outdent", list: "ul", item: 2.1 }], check: (s, r) => { ok(r); assert.ok(items(s).includes("Xe máy")); } },
  { name: "thêm bước danh sách số", cmds: [{ op: "list.add_item", list: "ol", text: "Nhận đồ" }], check: (s) => assert.deepEqual(items(s, "ol"), ["Chọn món", "Thanh toán", "Nhận đồ"]) },
  { name: "kiểu dấu đầu dòng", cmds: [{ op: "block.set", id: "ul", control: "Kiểu dấu đầu dòng", value: "check" }], check: (s) => assert.equal(B(s, "ul").attrs.listMarker, "check") },
  { name: "chuyển ảnh lên dưới đoạn mở", cmds: [{ op: "block.move", id: "img", after: "p1" }], check: (s) => assert.deepEqual(top(s).slice(0, 3), ["h1", "p1", "img"]) },
  { name: "chuyển đoạn cuối lên đầu", cmds: [{ op: "block.move", id: "p4", to: "start" }], check: (s) => assert.equal(top(s)[0], "p4") },
  { name: "nhân bản đoạn", cmds: [{ op: "block.duplicate", id: "p1" }], check: (s) => { assert.equal(top(s).length, 13); assert.equal(inlineText(s.getState().docs.root.blocks[2].inline), inlineText(B(s, "p1").inline)); } },
  { name: "xoá đoạn cuối", cmds: [{ op: "block.remove", id: "p4" }], check: (s) => assert.ok(!top(s).includes("p4")) },
  { name: "thêm đoạn sau tiêu đề", cmds: [{ op: "block.insert", after: "h1", type: "paragraph", text: "Mở cửa **mỗi ngày**." }], check: (s) => assert.equal(inlineText(s.getState().docs.root.blocks[1].inline), "Mở cửa mỗi ngày.") },
  { name: "thêm tiêu đề h3 trước bảng", cmds: [{ op: "block.insert", before: "t", type: "heading", level: 3, text: "Bảng giá" }], check: (s) => { const b = s.getState().docs.root.blocks[2]; assert.equal(b.type, "heading"); assert.equal(b.attrs.level, 3); } },
  { name: "thêm danh sách mới", cmds: [{ op: "block.insert", after: "p1", type: "Danh sách", items: ["Một", "Hai"] }], check: (s) => { const b = s.getState().docs.root.blocks[2]; assert.equal(b.type, "bulletList"); assert.equal(b.content!.length, 2); } },
  { name: "thêm bảng mới", cmds: [{ op: "block.insert", to: "end", type: "table", rows: [["Giờ", "Ngày"], ["7h–22h", "T2–CN"]] }], check: (s) => { const b = s.getState().docs.root.blocks.at(-1)!; assert.equal(b.type, "table"); assert.equal(b.content![0].content![0].type, "tableHeader"); assert.equal(inlineText(b.content![1].content![1].content![0].inline), "T2–CN"); } },
  { name: "thêm nút", cmds: [{ op: "block.insert", after: "p4", type: "button", text: "Xem menu", href: "/menu" }], check: (s) => { const b = s.getState().docs.root.blocks.at(-1)!; assert.equal(b.type, "buttons"); assert.equal(b.content![0].attrs.text, "Xem menu"); assert.equal(b.content![0].attrs.href, "/menu"); } },
  { name: "đổi chữ nút", cmds: [{ op: "text.set", id: "bt1", text: "Đặt bàn ngay" }], check: (s) => assert.equal(B(s, "bt1").attrs.text, "Đặt bàn ngay") },
  { name: "đổi liên kết nút", cmds: [{ op: "block.set", id: "bt1", control: "Liên kết", value: "/booking" }], check: (s) => assert.equal(B(s, "bt1").attrs.href, "/booking") },
  { name: "màu nền nút", cmds: [{ op: "block.set", id: "bt1", control: "Màu nền", value: "cam" }], check: (s) => assert.equal((B(s, "bt1").attrs.parts as any)?.button.style.color.background, "#fb8c00") },
  { name: "nhãn đủ “Màu nền (hover)” → ô hover, không phải Màu nền", cmds: [{ op: "block.set", id: "bt1", control: "Màu nền (hover)", value: "black" }], check: (s, r) => { ok(r); assert.equal((B(s, "bt1").attrs.parts as any)?.button.hover.color.background, "#000000"); assert.equal((B(s, "bt1").attrs.parts as any)?.button.style, undefined); } },
  { name: "khoá ô thường + state hover → báo lý do, không đổi ô thường", cmds: [{ op: "block.set", id: "bt1", control: "buttonBg", state: "hover", value: "black" }], check: (s, r) => { fails(r, /rê chuột/); assert.equal(B(s, "bt1").attrs.buttonBg, undefined); } },
  { name: "chèn có cả after lẫn before chỉ hai chỗ khác nhau → báo, không đoán", cmds: [{ op: "block.insert", type: "heading", level: 3, after: "h1", before: "t", text: "Bảng giá" }], check: (s, r) => { fails(r, /chỉ dùng một/); assert.ok(!s.getState().docs.root.blocks.some((b) => b.type === "heading" && inlineText(b.inline) === "Bảng giá")); } },
  { name: "màu nền nút khi rê chuột", cmds: [{ op: "block.set", id: "bt1", control: "Màu nền", state: "hover", value: "#000000" }], check: (s) => assert.equal((B(s, "bt1").attrs.parts as any)?.button.hover.color.background, "#000000") },
  { name: "căn giữa tiêu đề", cmds: [{ op: "block.set", id: "h1", control: "Căn chữ", value: "giữa" }], check: (s) => { const b = B(s, "h1"); assert.ok(b.attrs.textAlign === "center" || (b.attrs.style as any)?.textAlign === "center"); } },
  { name: "màu chữ đoạn văn đỏ", cmds: [{ op: "block.set", id: "p1", control: "Màu chữ", value: "đỏ" }], check: (s) => assert.equal((B(s, "p1").attrs.style as any).color.text, "#e53935") },
  { name: "cỡ chữ trên điện thoại", cmds: [{ op: "block.set", id: "p1", control: "Cỡ chữ", value: 18, device: "mobile" }], check: (s) => assert.deepEqual((B(s, "p1").attrs.style as any).fontSize, { mobile: "18px" }) },
  { name: "thay cụm chữ giữ phần còn lại", cmds: [{ op: "text.replace", id: "p1", find: "ngon nhất", with: "thơm nhất" }], check: (s) => assert.equal(inlineText(B(s, "p1").inline), "Chào mừng bạn đến quán Mây, nơi có cà phê thơm nhất phố.") },
  { name: "đổi chữ tiêu đề", cmds: [{ op: "text.set", id: "h1", text: "Thực đơn mùa hè" }], check: (s) => assert.equal(inlineText(B(s, "h1").inline), "Thực đơn mùa hè") },
  { name: "ẩn trên điện thoại", cmds: [{ op: "block.set", id: "img", control: "Ẩn trên khổ", value: ["điện thoại"] }], check: (s) => assert.deepEqual((B(s, "img").attrs.style as any).hide, ["mobile"]) },
  { name: "khoảng đệm cột", cmds: [{ op: "block.set", id: "col1", control: "Khoảng đệm trong", value: "20px" }], check: (s) => assert.equal((B(s, "col1").attrs.style as any).padding, "20px") },
  { name: "bo góc ảnh (ô riêng thắng)", cmds: [{ op: "block.set", id: "img", control: "Bo góc", value: 12 }], check: (s) => assert.equal((B(s, "img").attrs.parts as any).image.style.radius, "12px") },
  { name: "khoảng giữa các cột", cmds: [{ op: "block.set", id: "cols", control: "Khoảng giữa các cột", value: "32px" }], check: (s) => assert.equal(B(s, "cols").attrs.columnsGap, "32px") },
  { name: "khối plugin: đổi ô theo nhãn", cmds: [{ op: "block.set", id: "promo", control: "Tiêu đề khuyến mãi", value: "Giảm 20%" }, { op: "block.set", id: "promo", control: "Giọng", value: "loud" }], check: (s, r) => { ok(r, 1); assert.equal(B(s, "promo").attrs.heading, "Giảm 20%"); assert.equal(B(s, "promo").attrs.tone, "loud"); } },
  { name: "khối plugin: chèn", cmds: [{ op: "block.insert", after: "p4", type: "Khuyến mãi", attrs: { heading: "Mua 1 tặng 1" } }], check: (s) => { const b = s.getState().docs.root.blocks.at(-1)!; assert.equal(b.type, "shopx/promo"); assert.equal(b.attrs.heading, "Mua 1 tặng 1"); } },
  { name: "đổi đoạn thành tiêu đề", cmds: [{ op: "block.transform", id: "p4", to: "heading" }], check: (s) => assert.equal(s.getState().docs.root.blocks.at(-1)!.type, "heading") },
  { name: "danh sách biểu tượng: chèn đoạn vào trong = thêm mục", cmds: [{ op: "block.insert", type: "paragraph", text: "Thanh toán thẻ", parent: "icl", to: "end" }], check: (s, r) => { ok(r); assert.equal((B(s, "icl").attrs.items as any[]).at(-1).text, "Thanh toán thẻ"); assert.equal(B(s, "icl").content?.length ?? 0, 0); } },
  { name: "danh sách biểu tượng: thêm mục", cmds: [{ op: "list.add_item", list: "icl", text: "Thanh toán thẻ" }], check: (s) => assert.equal((B(s, "icl").attrs.items as any[]).at(-1).text, "Thanh toán thẻ") },
  { name: "màu thương hiệu", cmds: [{ op: "block.set", id: "h1", control: "Màu chữ", value: "màu thương hiệu" }], check: (s) => assert.equal((B(s, "h1").attrs.style as any).color.text, "#1a597b") },
  { name: "màu sai → lý do cụ thể → sửa", cmds: [{ op: "block.set", id: "p1", control: "Màu chữ", value: "lấp lánh" }], retry: [{ op: "block.set", id: "p1", control: "Màu chữ", value: "#7cb342" }], check: (s, r, r2) => { fails(r, /không phải màu/); ok(r2!); } },
  { name: "tên màu bằng lời (CSS, tiếng Việt + nhạt/đậm) → mã màu", cmds: [{ op: "block.set", id: "p1", control: "Màu nền", value: "light green" }, { op: "block.set", id: "p4", control: "Màu nền", value: "xanh trời nhạt" }, { op: "mark.apply", id: "p1", marks: { background: "lightskyblue" } }],
    check: (s, r) => { ok(r, 0); ok(r, 1); ok(r, 2); assert.equal((B(s, "p1").attrs.style as any).color.background, "#c8e6c9"); assert.match(String((B(s, "p4").attrs.style as any).color.background), /^#[0-9a-f]{6}$/); } },
  // ---- Hermes P78 lần 1: nhóm lỗi gốc
  { name: "chuyển khối XUỐNG dưới một khối phía dưới (after) đúng ngay sau đích", cmds: [{ op: "block.move", id: "p1", after: "ul" }], check: (s, r) => { ok(r); const t = top(s); assert.equal(t.indexOf("p1"), t.indexOf("ul") + 1); } },
  { name: "chuyển khối xuống trước một khối (before) đúng ngay trước đích", cmds: [{ op: "block.move", id: "h1", before: "img" }], check: (s, r) => { ok(r); const t = top(s); assert.equal(t.indexOf("h1"), t.indexOf("img") - 1); } },
  { name: "mục danh sách gọi kèm số dàn bài (\"2.1. Xe máy\")", cmds: [{ op: "list.outdent", list: "ul", item: "2.1. Xe máy" }], check: (s, r) => { ok(r); assert.ok(items(s).includes("Xe máy")); } },
  { name: "thêm \"nhóm nút\" ngay sau một nút → thêm nút vào nhóm nút có sẵn", cmds: [{ op: "block.insert", type: "buttons", after: "bt1", buttons: [{ text: "Nhắn Zalo", href: "https://zalo.me/1" }] }],
    check: (s, r) => { ok(r); const kids = B(s, "btns").content!.map((b) => b.attrs.text); assert.deepEqual(kids, ["Đặt bàn", "Nhắn Zalo", "Gọi ngay"]); } },
  { name: "căn chữ riêng điện thoại: ô riêng không theo khổ → ô Kiểu dáng chung", cmds: [{ op: "block.set", id: "p1", control: "textAlign", value: "left", device: "mobile" }],
    check: (s, r) => { ok(r); assert.equal((B(s, "p1").attrs.style as any).textAlign?.mobile, "left"); } },
  { name: "sắp bảng theo giá giảm dần: đổi chỗ cả dòng, tiêu đề đứng yên", cmds: [{ op: "table.sort", table: "t", column: "Giá", order: "desc" }],
    check: (s, r) => { ok(r); assert.deepEqual(rows(s).map((x) => x[0]), ["Món", "Trà đào", "Bạc xỉu", "Cà phê sữa"]); assert.equal(B(s, "t").content![1].id, "r2"); } },
  { name: "ngưỡng \"trên 31\" trên cột giá đồng = 31.000; tô cả cột không tô ô tiêu đề", cmds: [{ op: "table.mark", table: "t", column: "Giá", rules: [{ op: "gt", value: 31, marks: { color: "green" } }, { op: "lt", value: 31, marks: { color: "red" } }] }, { op: "table.mark", table: "t", column: "Món", marks: { color: "blue" } }],
    check: (s, r) => { ok(r, 0); ok(r, 1); const col = (id: string) => JSON.stringify(B(s, id).inline); assert.match(col("c21p"), /43a047/); assert.match(col("c11p"), /e53935/); assert.match(col("c10p"), /1e88e5/); assert.doesNotMatch(col("h0p"), /1e88e5/); } },
  { name: "mục con của mục vừa thêm (under)", cmds: [{ op: "list.add_item", list: "ol", text: "Nhận món" }, { op: "list.add_item", list: "ol", under: "Nhận món", text: "Kiểm tra hoá đơn" }],
    check: (s, r) => { ok(r, 0); ok(r, 1); const last = B(s, "ol").content!.at(-1)!; assert.equal(inlineText(last.content![1].content![0].content![0].inline), "Kiểm tra hoá đơn"); } },
  { name: "đường kẻ phân cách = khối Khoảng cách có đường kẻ", cmds: [{ op: "block.insert", type: "divider", after: "p1" }], check: (s, r) => { ok(r); const b = s.getState().docs.root.blocks[2]; assert.equal(b.type, "spacer"); assert.equal(b.attrs.line, true); } },
  { name: "gom khối có sẵn vào nhóm có tên (không chép lại)", cmds: [{ op: "block.wrap", ids: ["p1", "h1"], block: "group", name: "Mở đầu" }],
    check: (s, r) => { ok(r); const g = s.getState().docs.root.blocks[0]; assert.equal(g.type, "group"); assert.deepEqual(g.content!.map((b) => b.id), ["h1", "p1"]); assert.equal(g.attrs.customName, "Mở đầu"); } },
  { name: "accordion mới với các mục (title + text)", cmds: [{ op: "block.insert", type: "accordion", after: "p4", children: [{ type: "details", title: "Chỗ đỗ xe", text: "Có 5 chỗ" }, { type: "details", title: "Wifi", text: "moc2026" }] }],
    check: (s, r) => { ok(r); const acc = s.getState().docs.root.blocks.find((b) => b.type === "accordion")!; assert.deepEqual(acc.content?.map((d) => d.attrs.summary), ["Chỗ đỗ xe", "Wifi"]); assert.equal(acc.content?.[1].content?.[0].type, "paragraph"); } },
  { name: "FAQ gửi từng câu (accordion + __PREV__) → một accordion nhiều mục", cmds: [{ op: "block.insert", type: "accordion", title: "Q1", text: "A1", to: "end" }, { op: "block.insert", type: "accordion", title: "Q2", text: "A2", after: "__PREV__" }, { op: "block.insert", type: "accordion", title: "Q3", text: "A3", after: "__PREV__" }],
    check: (s, r) => { ok(r, 0); ok(r, 1); ok(r, 2); const accs = s.getState().docs.root.blocks.filter((b) => b.type === "accordion"); assert.equal(accs.length, 1); assert.deepEqual(accs[0].content?.map((d) => d.attrs.summary), ["Q1", "Q2", "Q3"]); } },
  { name: "2 cột: ô ảnh Markdown thành khối ảnh", cmds: [{ op: "block.insert", type: "columns", columns: [["![Mặt tiền](/media/mat-tien.jpg)"], ["Giới thiệu quán"]], after: "p4" }],
    check: (s, r) => { ok(r); const c = s.getState().docs.root.blocks.find((b) => b.type === "columns" && b.id !== "cols")!; assert.equal(c.content?.[0].content?.[0].type, "image"); assert.equal(c.content?.[0].content?.[0].attrs.src, "/media/mat-tien.jpg"); } },
  { name: "hàng cột xếp dọc trên điện thoại", cmds: [{ op: "block.set", id: "cols", control: "Hướng xếp", value: "column", device: "mobile" }],
    check: (s, r) => { ok(r); const d = B(s, "cols").attrs.columnsDirection as any; assert.equal(d?.mobile, "column"); assert.equal(d?.base, undefined); } },
  { name: "mở khoá (inner null) trên khối không có con", cmds: [{ op: "block.lock", id: "p1", move: true, remove: true }, { op: "block.lock", id: "p1", move: false, remove: false, inner: null }],
    check: (s, r) => { ok(r, 0); ok(r, 1); assert.equal(B(s, "p1").attrs.lock, undefined); } },
  { name: "căn chữ chỉ máy tính: dùng ô Kiểu dáng theo khổ, khổ nhỏ căn trái", cmds: [{ op: "block.set", id: "p1", control: "textAlign", value: "center", device: "desktop" }], check: (s, r) => { ok(r); assert.deepEqual((B(s, "p1").attrs.style as any)?.textAlign, { base: "center", tablet: "left", mobile: "left" }); } },
  { name: "chỉ máy tính, chưa có giá trị cũ: khổ nhỏ về trung tính (không kế thừa)", cmds: [{ op: "block.set", id: "p1", control: "textMaxWidth", value: "720px", device: "desktop" }], check: (s, r) => { ok(r); assert.deepEqual(B(s, "p1").attrs.textMaxWidth, { base: "720px", tablet: "none", mobile: "none" }); } },
  { name: "căn chữ chỉ trên máy tính → ô Kiểu dáng theo khổ", cmds: [{ op: "block.set", id: "p1", control: "textAlign", value: "center", device: "desktop" }], check: (s, r) => { ok(r); assert.deepEqual((B(s, "p1").attrs.style as any)?.textAlign, { base: "center", tablet: "left", mobile: "left" }); } },
  { name: "đệm viết tắt kiểu CSS → 4 cạnh", cmds: [{ op: "block.set", id: "p1", control: "padding", value: "0 0 16px 0" }], check: (s, r) => { ok(r); assert.match(JSON.stringify(B(s, "p1").attrs), /"top":"0","right":"0","bottom":"16px","left":"0"/); } },
  { name: "chèn khối cột rỗng → cảnh báo còn trống", cmds: [{ op: "block.insert", type: "columns" }], check: (s, r) => { ok(r); assert.match(String((r.results?.[0] as any)?.warnings?.[0]), /còn trống/); } },
  { name: "cỡ chữ theo số cho một cụm → cỡ của thanh công cụ", cmds: [{ op: "mark.apply", id: "p1", find: "quán Mây", marks: { size: "24px" } }], check: (s, r) => { ok(r); assert.match(JSON.stringify(B(s, "p1").inline), /"size":"xlarge"/); assert.match(String((r.results?.[0] as any)?.warnings?.[0]), /gần nhất/); } },
  { name: "khối khoá xoá → lý do", cmds: [{ op: "block.remove", id: "grp" }], check: (s, r) => { fails(r, /khoá/); assert.ok(top(s).includes("grp")); } },
  { name: "ô không có → lý do", cmds: [{ op: "block.set", id: "p1", control: "Độ cong vũ trụ", value: 3 }], check: (_s, r) => fails(r, /không có ô/) },
  { name: "thay chữ không thấy → lý do kèm chữ đang có", cmds: [{ op: "text.replace", id: "p4", find: "tạm biệt", with: "x" }], check: (_s, r) => fails(r, /Hẹn gặp lại/) },
  { name: "thêm dòng ngay dưới tiêu đề bảng", cmds: [{ op: "table.add_row", table: "t", after: 1, cells: ["Nước cam", "25.000 ₫"] }], check: (s) => { assert.deepEqual(rows(s)[1], ["Nước cam", "25.000 ₫"]); assert.equal(B(s, "t").content![1].content![0].type, "tableCell"); } },
  { name: "hai lệnh một đợt = một bước hoàn tác", cmds: [{ op: "table.add_row", table: "t", cells: ["A", "1"] }, { op: "block.set", id: "t", control: "Chữ hàng tiêu đề", value: "#fff" }], check: (s, r) => { ok(r, 0); ok(r, 1); s.undo(); assert.equal(rows(s).length, 4); assert.equal(B(s, "t").attrs.tableHeaderColor, undefined); } },
  { name: "bỏ thay đổi thêm dòng → bảng về như cũ", cmds: [{ op: "table.add_row", table: "t", cells: ["A", "1"] }], check: (s, r) => { const ch = r.changes.find((c) => c.blockId === "t")!; assert.ok(revertChange({ store: s, registry: new BlockTypeRegistry() }, ch)); assert.equal(rows(s).length, 4); } },
  { name: "chữ trong ô bảng sửa bằng text.replace trên bảng", cmds: [{ op: "text.replace", id: "t", find: "Trà đào", with: "Trà vải" }], check: (s) => assert.equal(rows(s)[2][0], "Trà vải") },
];

test("nghiệm thu ≥60 việc (AI giả)", async () => {
  assert.ok(T.length >= 60);
  let pass = 0;
  const failed: string[] = [];
  for (const task of T) {
    const { store, ctx } = setup();
    try {
      if (task.before) for (const b of task.before) await runAiOps(ctx, [b]);
      const r = await runAiOps(ctx, task.cmds);
      const r2 = task.retry ? await runAiOps(ctx, task.retry) : undefined;
      task.check(store, r, r2);
      pass++;
    } catch (e) { failed.push(`${task.name}: ${(e as Error).message.split("\n")[0]}`); }
  }
  console.log(`nghiệm thu: ${pass}/${T.length} (${Math.round((pass / T.length) * 100)}%)`);
  assert.deepEqual(failed, []);
});

test("dàn bài: bảng thành lưới chữ, danh sách đánh số, chi tiết khối được nhắc", () => {
  const { store, registry } = setup();
  const o = aiOutline(store, registry, { message: "đổi màu chữ hàng tiêu đề của bảng", selection: [] });
  assert.match(o, /t table \(4 rows, row 1 = header\)/);
  assert.match(o, /  2: Cà phê sữa \| 30.000 ₫/);
  assert.match(o, /2\.1\. Xe máy/);
  assert.match(o, /bt1 button "Đặt bàn" → \/dat-ban/);
  assert.match(o, /DETAIL t \(Bảng\)/);
  assert.match(o, /Chữ hàng tiêu đề=tableHeaderColor:color\*/);
  assert.match(o, /grp group \[no remove\]/);
  assert.ok(o.length < 8000, `dàn bài ${o.length} ký tự`);
});

test("chèn khối nguyên kèm chữ: chữ vào ô chữ chính (khối plugin)", async () => {
  const { store, ctx } = setup();
  const r = await runAiOps(ctx, [{ op: "block.insert", type: "shopx/promo", to: "end", text: "Mua 1 tặng 1" }]);
  assert.equal(r.results?.[0].ok, true);
  assert.equal(store.getState().docs.root.blocks.at(-1)!.attrs.heading, "Mua 1 tặng 1");
  const c = await runAiOps(ctx, [{ op: "table.set_cell", table: "t", row: "Cà phê sữa", column: "Giá", text: "28.000 ₫" }]);
  assert.match(c.results![0].note!, /Cà phê sữa.*Giá.*30\.000 ₫.*28\.000 ₫/);
});

test("mục 8: sửa tay + AI A (chưa lưu) → AI B viết lại phần khác → A và sửa tay còn; hoàn tác B chỉ bỏ B", async () => {
  const { store, ctx } = setup();
  // sửa tay: đổi ô bảng
  await runAiOps(ctx, [{ op: "table.set_cell", table: "t", row: 2, column: 2, text: "29.000 ₫" }]);
  // AI A: thêm dòng bảng
  const a = await runAiOps(ctx, [{ op: "table.add_row", table: "t", cells: ["Trà gừng", "35.000 ₫"] }]);
  ok(a);
  // AI B: viết lại phần "Thực đơn quán Mây" (bằng lệnh trên tài liệu đang mở)
  const b = await runAiOps(ctx, [{ op: "section.write", heading: "Thực đơn quán Mây", markdown: "## Thực đơn quán Mây\n\nQuán Mây mở cửa mỗi ngày.\n\n- Cà phê\n- Trà" }]);
  ok(b);
  assert.equal(rows(store)[1][1], "29.000 ₫");
  assert.deepEqual(rows(store).at(-1), ["Trà gừng", "35.000 ₫"]);
  assert.ok(B(store, "img"), "ảnh giữ nguyên");
  assert.ok(!store.block("p1"), "đoạn cũ của phần được thay");
  assert.ok(B(store, "t"), "bảng trong phần vẫn giữ (không phải khối chữ)");
  store.undo();
  assert.ok(B(store, "p1"), "hoàn tác B: đoạn cũ trở lại");
  assert.equal(rows(store)[1][1], "29.000 ₫");
  assert.deepEqual(rows(store).at(-1), ["Trà gừng", "35.000 ₫"]);
});

test("mục 8: doc.write viết lại thân bài, giữ ảnh/bảng/nút; phần mới (tiêu đề lạ) thêm cuối bài", async () => {
  const { store, ctx } = setup();
  const r = await runAiOps(ctx, [{ op: "doc.write", markdown: "## Quán Mây\n\nĐoạn một.\n\n### Hỏi đáp\n\n1. Mở cửa mấy giờ?" }]);
  ok(r);
  const types = store.getState().docs.root.blocks.map((b) => b.type);
  assert.deepEqual(types.slice(0, 4), ["heading", "paragraph", "heading", "orderedList"]);
  for (const id of ["t", "img", "btns", "cols", "promo", "grp"]) assert.ok(B(store, id), id);
  assert.ok(!store.block("ul") && !store.block("p4"));
  const r2 = await runAiOps(ctx, [{ op: "section.write", heading: "Câu hỏi thường gặp", markdown: "## Câu hỏi thường gặp\n\nCó chỗ đậu xe." }]);
  ok(r2);
  assert.equal(store.getState().docs.root.blocks.at(-1)!.type, "paragraph");
  assert.match(r2.results![0].note!, /phần mới/);
});

test("định dạng đoạn chữ giữ nguyên các chữ và định dạng khác", async () => {
  const fx = setup();
  fx.store.setInline("p1", [
    { type: "text", text: "quán ", marks: [{ type: "italic" }] },
    { type: "text", text: "Mây", marks: [{ type: "textStyle", attrs: { size: "lg" } }] },
    { type: "text", text: " hôm nay" },
  ]);
  const run = await runAiOps(fx.ctx, [{ op: "mark.apply", id: "p1", find: "quán Mây",
    marks: { color: "#008000", bold: true, link: "/menu" } }]);
  assert.equal(run.applied, 1, JSON.stringify(run.results));
  const inline = fx.store.block("p1")!.inline!;
  assert.equal(inlineText(inline), "quán Mây hôm nay");
  assert.ok(inline[0].marks?.some((mark) => mark.type === "italic"));
  assert.deepEqual(inline[1].marks?.find((mark) => mark.type === "textStyle")?.attrs, { size: "lg", color: "#008000" });
  assert.ok(inline[1].marks?.some((mark) => mark.type === "link" && mark.attrs?.href === "/menu"));
  assert.equal(inline.at(-1)?.marks?.length ?? 0, 0);
  assert.equal(revertChange(fx.ctx, run.changes[0]), true);
  assert.equal(inlineText(fx.store.block("p1")!.inline!), "quán Mây hôm nay");
});

test("định dạng theo giá, giữ tiêu đề, giá bằng ngưỡng và cấu trúc", async () => {
  const fx = setup();
  const before = fx.store.block("t")!;
  const run = await runAiOps(fx.ctx, [
    { op: "table.mark", table: "t", column: "Giá", rules: [
      { op: "lt", value: 32000, marks: { color: "#cc0000" } },
      { op: "gt", value: 32000, marks: { color: "#008000" } },
    ] },
    { op: "table.mark", table: "t", column: "Món", marks: { bold: true } },
  ]);
  assert.equal(run.applied, 2, JSON.stringify(run.results));
  const marks = (id: string) => fx.store.block(id)!.inline?.[0]?.marks;
  assert.equal(marks("c11p")?.[0]?.attrs?.color, "#cc0000");
  assert.equal(marks("c21p")?.[0]?.attrs?.color, "#008000");
  assert.equal(marks("c31p")?.length ?? 0, 0);
  assert.equal(marks("h1cp")?.length ?? 0, 0);
  assert.equal(marks("c10p")?.[0]?.type, "bold");
  const ids = (table: BNode) => table.content?.map((row) => row.content?.map((cell) => cell.id));
  assert.deepEqual(ids(fx.store.block("t")!), ids(before));
});

test("thêm cột chưa có dữ liệu và đổi tên cột hiện có trong một lượt", async () => {
  const fx = setup();
  const run = await runAiOps(fx.ctx, [
    { op: "table.add_column", table: "t", before: "Giá", header: "Số lượng" },
    { op: "table.rename_column", table: "t", column: "Giá", text: "Đơn giá" },
  ]);
  assert.equal(run.applied, 2, JSON.stringify(run.results));
  assert.deepEqual(rows(fx.store), [
    ["Món", "Số lượng", "Đơn giá"], ["Cà phê sữa", "", "30.000 ₫"],
    ["Trà đào", "", "35.000 ₫"], ["Bạc xỉu", "", "32.000 ₫"],
  ]);
});

test("xoá chữ theo vùng ô và gộp vùng bằng thao tác bảng, hoàn tác được", async () => {
  const { store, ctx } = setup();
  const before = rows(store);
  const cleared = await runAiOps(ctx, [{ op: "table.clear_cells", table: "t", row: 2, column: "Giá", endRow: 3 }]);
  ok(cleared);
  assert.deepEqual(rows(store), [before[0], [before[1][0], ""], [before[2][0], ""], before[3]]);
  assert.ok(revertChange(ctx, cleared.changes[0]));
  const merged = await runAiOps(ctx, [{ op: "table.merge", table: "t", row: 2, column: 1, endRow: 3, endColumn: 2 }]);
  ok(merged);
  assert.equal(B(store, "c10").attrs.colspan, 2);
  assert.equal(B(store, "c10").attrs.rowspan, 2);
  assert.ok(revertChange(ctx, merged.changes[0]));
  assert.deepEqual(rows(store), before);
});

test("xoá định dạng riêng cụm chữ và giữ liên kết", async () => {
  const { store, ctx } = setup();
  const result = await runAiOps(ctx, [
    { op: "mark.apply", id: "p1", find: "quán Mây", marks: { bold: true, link: "/menu", highlight: "yellow" } },
    { op: "mark.apply", id: "p1", find: "quán Mây", clear: true },
  ]);
  assert.equal(result.applied, 2);
  assert.deepEqual(B(store, "p1").inline?.find((n) => n.text === "quán Mây")?.marks?.map((m) => m.type), ["link"]);
});

test("ảnh trong dòng chữ có thể chèn, sửa và xoá", async () => {
  const { store, ctx } = setup();
  const before = inlineText(B(store, "p1").inline);
  const image = () => B(store, "p1").inline?.find((n) => n.type === "inlineImage");
  ok(await runAiOps(ctx, [{ op: "text.image", id: "p1", at: 5, attrs: { src: "/menu.jpg", alt: "Thực đơn" } }]));
  assert.equal(image()?.attrs?.height, "1.2em");
  ok(await runAiOps(ctx, [{ op: "text.image", id: "p1", image: 1, attrs: { width: "40px", radius: "50%" } }]));
  assert.equal(image()?.attrs?.src, "/menu.jpg");
  assert.equal(image()?.attrs?.width, "40px");
  assert.equal(image()?.attrs?.height, undefined);
  ok(await runAiOps(ctx, [{ op: "text.image", id: "p1", image: 1, remove: true }]));
  assert.equal(image(), undefined);
  assert.equal(inlineText(B(store, "p1").inline), before);
});

test("đổi tên, mở khoá và bỏ nhóm vẫn giữ nội dung con khi hoàn tác", async () => {
  const { store, ctx } = setup();
  ok(await runAiOps(ctx, [{ op: "block.rename", id: "grp", name: "Địa chỉ" }]));
  assert.equal(B(store, "grp").attrs.customName, "Địa chỉ");
  fails(await runAiOps(ctx, [{ op: "block.unwrap", id: "grp" }]), /khoá/);
  ok(await runAiOps(ctx, [{ op: "block.lock", id: "grp", remove: false }]));
  const ungrouped = await runAiOps(ctx, [{ op: "block.unwrap", id: "grp" }]);
  ok(ungrouped);
  assert.ok(!store.block("grp"));
  store.setInline("p5", P("p5", "Liên hệ quán").inline!);
  assert.ok(revertChange(ctx, ungrouped.changes[0]));
  assert.equal(inlineText(B(store, "grp").content?.[0]?.inline), "Liên hệ quán");
});


test("chèn mẫu đã đăng ký giữ kiểu dáng và định dạng gốc", async () => {
  const { store, ctx } = setup();
  registerPattern({ name: "test/sample", title: "Lời mời", category: "text", content: [
    { type: "paragraph", attrs: { style: { color: { text: "#112233" } } }, content: [{ type: "text", text: "Ghé quán", marks: [{ type: "bold" }] }] },
  ] });
  try {
    const inserted = await runAiOps(ctx, [{ op: "pattern.insert", name: "Lời mời", after: "p4" }]);
    ok(inserted);
    const last = store.getState().docs.root.blocks.at(-1)!;
    assert.equal(last.inline?.[0]?.marks?.[0]?.type, "bold");
    assert.deepEqual(last.attrs.style, { color: { text: "#112233" } });
    assert.ok(revertChange(ctx, inserted.changes[0]));
    assert.equal(top(store).at(-1), "p4");
  } finally { unregisterPattern("test/sample"); }
});

test("đổi chữ qua nhiều đoạn định dạng giữ ảnh và chữ lân cận", async () => {
  const { store, ctx } = setup();
  store.setInline("p1", [
    { type: "text", text: "Trước ", marks: [{ type: "underline" }] },
    { type: "text", text: "quán ", marks: [{ type: "bold" }] },
    { type: "text", text: "Mây" },
    { type: "inlineImage", attrs: { src: "/logo.jpg" } },
    { type: "text", text: " sau", marks: [{ type: "italic" }] },
  ]);
  ok(await runAiOps(ctx, [{ op: "text.replace", id: "p1", find: "quán Mây", with: "Mây Xanh" }]));
  assert.deepEqual(B(store, "p1").inline?.map(node => [node.text, node.marks?.[0]?.type, node.attrs?.src]), [
    ["Trước ", "underline", undefined], ["Mây Xanh", "bold", undefined], [undefined, undefined, "/logo.jpg"], [" sau", "italic", undefined],
  ]);
});

test("ẩn theo khổ nhận value true/false + device; căn chữ cả cột bằng table.mark", async () => {
  const { store, ctx } = setup();
  ok(await runAiOps(ctx, [{ op: "block.set", id: "img", control: "hide", value: true, device: "mobile" }]));
  assert.deepEqual((B(store, "img").attrs.style as any).hide, ["mobile"]);
  ok(await runAiOps(ctx, [{ op: "block.set", id: "img", control: "Ẩn trên khổ", value: "true", device: "tablet" }]));
  assert.deepEqual((B(store, "img").attrs.style as any).hide, ["mobile", "tablet"]);
  ok(await runAiOps(ctx, [{ op: "block.set", id: "img", control: "hide", value: false }]));
  assert.equal((B(store, "img").attrs.style as any)?.hide, undefined);
  const before = JSON.stringify(rows(store));
  ok(await runAiOps(ctx, [{ op: "table.mark", table: "t", column: "Giá", marks: { textAlign: "end" } }]));
  assert.equal((B(store, "c21p").attrs.style as any).textAlign, "right");
  assert.equal((B(store, "h1cp").attrs.style as any).textAlign, "right");
  assert.equal(JSON.stringify(rows(store)), before);
});

test("menu khối: tạo mẫu và hành động plugin có lệnh AI", async () => {
  const { store, ctx } = setup();
  const saved: BNode[][] = [];
  const run = await runAiOps({ ...ctx, createPattern: async (blocks) => { saved.push(blocks); return null; } }, [{ op: "pattern.create", ids: ["h1", "p1"] }]);
  ok(run);
  assert.deepEqual(saved[0].map((b) => b.id), ["h1", "p1"]);
  fails(await runAiOps(ctx, [{ op: "pattern.create", id: "p1" }]), /không lưu mẫu/);
  const { registerBlockAction, unregisterBlockAction } = await import("../src/shared/panel-store");
  registerBlockAction({ id: "shopx/hot", label: "Gắn nhãn Hot", blocks: ["shopx/promo"], run: ({ setAttrs }) => setAttrs({ tone: "loud" }) });
  try {
    ok(await runAiOps(ctx, [{ op: "block.action", id: "promo", action: "Gắn nhãn Hot" }]));
    assert.equal(B(store, "promo").attrs.tone, "loud");
    fails(await runAiOps(ctx, [{ op: "block.action", id: "p1", action: "shopx/hot" }]), /không có hành động/);
  } finally { unregisterBlockAction("shopx/hot"); }
});

test("cột đưa bằng chữ của ô (không phải tiêu đề) vẫn tìm đúng cột", async () => {
  const { store, ctx } = setup();
  ok(await runAiOps(ctx, [{ op: "table.merge", table: "t", row: "Bạc xỉu", column: "Bạc xỉu", dir: "right" }]));
  assert.equal(Number(B(store, "t").content?.[3]?.content?.[0]?.attrs.colspan), 2);
  ok(await runAiOps(ctx, [{ op: "table.set_cell", table: "t", row: "Trà đào", column: "30.000 ₫", text: "36.000 ₫" }]));
  assert.equal(rows(store)[2][1], "36.000 ₫");
});

test("dàn bài liệt kê hành động plugin trong menu khối", async () => {
  const { store, registry } = setup();
  const { registerBlockAction, unregisterBlockAction } = await import("../src/shared/panel-store");
  registerBlockAction({ id: "shopx/hl", label: "Đánh dấu nổi bật", blocks: ["paragraph"], run: () => {} });
  try { assert.match(aiOutline(store, registry, { lang: "vi" }), /MENU ACTIONS[^\n]*Đánh dấu nổi bật=shopx\/hl \(paragraph\)/); }
  finally { unregisterBlockAction("shopx/hl"); }
});

test("table.mark không ô nào khớp: báo lỗi kèm giá trị thật, không ok", async () => {
  const { ctx } = setup();
  const r = await runAiOps(ctx, [{ op: "table.mark", table: "t", column: "Giá", rules: [{ op: "gt", value: 900000, marks: { color: "red" } }] }]);
  assert.equal(r.results?.[0]?.ok, false);
  assert.match(String(r.results?.[0]?.reason), /chưa đổi gì/);
});

test("table.mark theo dòng chỉ tô ô của dòng đó", async () => {
  const { store, ctx } = setup();
  ok(await runAiOps(ctx, [{ op: "table.mark", table: "t", row: "Trà đào", column: "Giá", marks: { color: "red" } }]));
  const colorOf = (id: string) => B(store, id).inline?.find((n) => n.marks?.some((m) => m.type === "textStyle"));
  assert.ok(colorOf("c21p"));
  assert.equal(colorOf("c11p"), undefined);
  assert.equal(colorOf("h1cp"), undefined);
  ok(await runAiOps(ctx, [{ op: "table.mark", table: "t", rows: [2, "Bạc xỉu"], column: 1, marks: { bold: true } }]));
  assert.ok(B(store, "c10p").inline?.[0]?.marks?.some((m) => m.type === "bold"));
  assert.ok(B(store, "c30p").inline?.[0]?.marks?.some((m) => m.type === "bold"));
  assert.ok(!B(store, "c20p").inline?.[0]?.marks?.some((m) => m.type === "bold"));
});

test("change.undo: lượt sau trả lại đúng thay đổi của lượt AI trước (xoá → để lại)", async () => {
  const { store, ctx } = setup();
  const session = new AiSession();
  await runAiOps(ctx, [{ op: "text.set", id: "h1", text: "Tiêu đề mới" }], {}, session);
  const removed = await runAiOps(ctx, [{ op: "block.remove", id: "p4" }], {}, session);
  assert.equal(removed.applied, 1);
  assert.ok(!top(store).includes("p4"));
  const back = await runAiOps(ctx, [{ op: "change.undo" }], {}, session);
  assert.equal(back.results?.[0]?.ok, true);
  assert.ok(top(store).includes("p4"));
  // chỉ lần chạy trước: chữ tiêu đề của lần trước nữa vẫn giữ
  assert.equal(inlineText(B(store, "h1").inline), "Tiêu đề mới");
  // plan 81 A8: lịch sử theo cuộc chat, không mất khi phiên duyệt đóng — lần nữa trả lượt đầu, hết lượt thì báo không có gì
  const first = await runAiOps(ctx, [{ op: "change.undo" }], {}, new AiSession());
  assert.equal(first.results?.[0]?.ok, true);
  assert.equal(inlineText(B(store, "h1").inline), "Thực đơn quán Mây");
  const none = await runAiOps(ctx, [{ op: "change.undo" }], {}, new AiSession());
  assert.equal(none.results?.[0]?.ok, false);
  assert.equal(none.results?.[0]?.code, "nothing_to_undo");
});

for (const count of [72, 300]) {
  test(`block.set ramps and cycles across all ${count} paragraphs`, async () => {
    const { store, ctx } = setup();
    const paragraphs = Array.from({ length: count }, (_, index) => P(`long${index}`, `Paragraph ${index}`));
    store.commit("root", [paragraphs[0], makeBlock("group", {}, paragraphs.slice(1))]);
    const sizes = await runAiOps(ctx, [{ op: "block.set", all: "paragraph", control: "fontSize", ramp: { from: 14, to: 32 } }]);
    ok(sizes);
    assert.equal(sizes.results[0].appliedCount, count);
    const value = (id: string, key: string) => (B(store, id).attrs.style as Record<string, any>)[key];
    const ramp = paragraphs.map(({ id }) => parseFloat(value(id, "fontSize")?.base ?? value(id, "fontSize")));
    assert.equal(ramp[0], 14);
    assert.equal(ramp.at(-1), 32);
    assert.ok(ramp.every((size, index) => !index || size > ramp[index - 1]));
    const colors = await runAiOps(ctx, [{ op: "block.set", all: "paragraph", control: "color.text", cycle: ["primary", "#821e44", "#126944"] }]);
    ok(colors);
    assert.equal(colors.results[0].appliedCount, count);
    const palette = paragraphs.map(({ id }) => value(id, "color")?.text);
    assert.ok(palette.every((color, index) => color && (!index || JSON.stringify(color) !== JSON.stringify(palette[index - 1]))));
    assert.match(aiOutline(store, ctx.registry), new RegExp(`targets ${count} paragraphs`));
    assert.deepEqual(paragraphs.map(({ id }) => inlineText(B(store, id).inline)), paragraphs.map(b => inlineText(b.inline)));
  });
}

test("block.set supports filtered inclusive ranges, stepped ramps and repeating cycles", async () => {
  const { store, ctx } = setup();
  store.commit("root", [P("a", "A"), makeBlock("heading", {}, "Skip"), P("b", "B"), P("c", "C"), P("d", "D")]);
  const ramp = await runAiOps(ctx, [{ op: "block.set", range: { from: "a", to: "c", type: "paragraph" }, control: "fontSize", ramp: { from: 20, to: 14, step: 4 } }]);
  ok(ramp);
  const style = (id: string) => B(store, id).attrs.style as Record<string, any> | undefined;
  const sizes = ["a", "b", "c", "d"].map(id => style(id)?.fontSize?.base ?? style(id)?.fontSize);
  assert.deepEqual(sizes, ["20px", "16px", "14px", undefined]);
  const colors = await runAiOps(ctx, [{ op: "block.set", ids: ["c", "b", "a"], control: "color.text", cycle: ["#112233", "#445566"] }]);
  ok(colors);
  assert.deepEqual(["a", "b", "c"].map(id => style(id)?.color?.text?.base ?? style(id)?.color?.text), ["#112233", "#445566", "#112233"]);
  const partial = await runAiOps(ctx, [{ op: "block.set", ids: ["a", "b", "c"], control: "color.text", values: ["#223344", "invalid-color-123"] }]);
  assert.equal(partial.results[0].ok, false);
  assert.equal(partial.results[0].appliedCount, 2);
  assert.deepEqual(partial.results[0].ids, ["a", "c"]);
});

// Plugin chưa ai biết trước ("acme"): mọi thứ nó cắm vào trình soạn, AI phải thấy và dùng được mà không cần sửa lõi
test("một plugin lạ cắm vào mọi chỗ của trình soạn: AI thấy và dùng được hết", async () => {
  const { store, ctx, registry } = setup();
  const panel = await import("../src/shared/panel-store"), motion = await import("../src/shared/animation-store"), bind = await import("../src/v2/core/bindings");
  panel.registerBlockPanel({ id: "acme/tracking", title: "Theo dõi", blocks: ["paragraph"], component: () => null,
    attributes: { acmeCampaign: { type: "string", label: "Mã chiến dịch" }, acmeMode: { type: "enum", label: "Chế độ", options: ["a", "b"] }, acmeSilent: { default: false, label: "Im lặng" } } } as never);
  panel.registerBlockAction({ id: "acme/tag", label: "Gắn nhãn Acme", blocks: ["paragraph"], run: ({ setAttrs }) => setAttrs({ acmeCampaign: "tet" }) });
  motion.storeAnimation({ id: "acme-bounce", label: "Nảy tưng" });
  bind.registerBindingSource({ name: "acme/stock", label: "Kho Acme", fields: [{ value: "left", label: "Còn lại" }] } as never);
  try {
    const outline = aiOutline(store, registry, { lang: "vi", message: "cho đoạn này nảy tưng", selection: ["p1"] });
    assert.match(outline, /acmeCampaign/); assert.match(outline, /acme\/tag/); assert.match(outline, /acme-bounce/);
    const all = await runAiOps(ctx, [
      { op: "block.set", id: "p1", control: "Mã chiến dịch", value: "he" },
      { op: "block.set", id: "p1", control: "acmeMode", value: "b" },
      { op: "block.set", id: "p1", control: "Im lặng", value: true },
      { op: "block.set", id: "p1", control: "motion.in", value: "Nảy tưng" },
      { op: "bind", id: "p1", attr: "content", source: "acme/stock", args: { field: "left" } },
    ]);
    assert.deepEqual(all.results!.filter((x) => !x.ok).map((x) => x.reason), []);
    const p = B(store, "p1");
    assert.equal(p.attrs.acmeCampaign, "he"); assert.equal(p.attrs.acmeMode, "b"); assert.equal(p.attrs.acmeSilent, true);
    assert.equal((p.attrs.style as any).motion.in, "acme-bounce");
    assert.equal((p.attrs.bindings as any).content.source, "acme/stock");
    ok(await runAiOps(ctx, [{ op: "block.action", id: "p1", action: "Gắn nhãn Acme" }]));
    assert.equal(B(store, "p1").attrs.acmeCampaign, "tet");
  } finally { panel.unregisterBlockPanel("acme/tracking"); panel.unregisterBlockAction("acme/tag"); motion.dropAnimation("acme-bounce"); bind.unregisterBindingSource?.("acme/stock"); }
});

test("nền chuyển màu cho riêng icon: nền của cả hộp còn nguyên; cho cả hộp thì thay nền cũ", async () => {
  const { registry } = setup();
  const make = () => new EditorStore({ blocks: [{ ...registry.get("iconBox")!.create!(), id: "ib" }] });
  const box = (store: EditorStore) => (store.block("ib")!.attrs.parts as any).box.style;
  const value = "linear-gradient(135deg, #1a597b 0%, #f26251 100%)";
  const icon = make();
  assert.equal((await runAiOps({ store: icon, registry }, [{ op: "block.set", id: "ib", control: "parts.icon.gradient", value }])).results?.[0]?.ok, true);
  assert.equal(box(icon).color.background, "surface");
  const whole = make();
  await runAiOps({ store: whole, registry }, [{ op: "block.set", id: "ib", control: "parts.box.gradient", value }]);
  assert.equal(box(whole).color?.background, undefined);
  assert.ok(box(whole).gradient);
});

test("đổi bố cục Icon Box: AI ghi như bảng phải — icon trái thì hết căn giữa", async () => {
  const { registry } = setup();
  const store = new EditorStore({ blocks: [{ ...registry.get("iconBox")!.create!(), id: "ib" }] });
  const run = await runAiOps({ store, registry }, [{ op: "layout", id: "ib", name: "left" }] as never);
  assert.equal(run.applied, 1, JSON.stringify(run));
  const { attrs } = store.block("ib")!;
  assert.equal(attrs.position, "left");
  assert.equal(attrs.textAlign ?? (attrs.style as any)?.textAlign, undefined);
});

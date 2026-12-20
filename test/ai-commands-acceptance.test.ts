import assert from "node:assert/strict";
import { test } from "node:test";
import { defineBlock } from "@ecomcx/ecomweb-content";
import { inlineText, makeBlock, type BNode } from "../src/v2/core/model";
import { EditorStore } from "../src/v2/core/store";
import { BlockTypeRegistry } from "../src/v2/core/registry";
import { registerCoreBlocks } from "../src/v2/blocks";
import { labelsV2 } from "../src/v2/labels";
import { registerCoreBindingSources } from "../src/v2/core/bindings";
import { revertChange, runAiOps, type AiRunResult } from "../src/v2/ai/run-ops";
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
  { name: "màu nền nút", cmds: [{ op: "block.set", id: "bt1", control: "Màu nền", value: "cam" }], check: (s) => assert.equal(B(s, "bt1").attrs.buttonBg, "#fb8c00") },
  { name: "nhãn đủ “Màu nền (hover)” → ô hover, không phải Màu nền", cmds: [{ op: "block.set", id: "bt1", control: "Màu nền (hover)", value: "black" }], check: (s, r) => { ok(r); assert.equal(B(s, "bt1").attrs.buttonHoverBg, "#000000"); assert.equal(B(s, "bt1").attrs.buttonBg, undefined); } },
  { name: "khoá ô thường + state hover → báo lý do, không đổi ô thường", cmds: [{ op: "block.set", id: "bt1", control: "buttonBg", state: "hover", value: "black" }], check: (s, r) => { fails(r, /rê chuột/); assert.equal(B(s, "bt1").attrs.buttonBg, undefined); } },
  { name: "chèn có cả after lẫn before chỉ hai chỗ khác nhau → báo, không đoán", cmds: [{ op: "block.insert", type: "heading", level: 3, after: "h1", before: "t", text: "Bảng giá" }], check: (s, r) => { fails(r, /chỉ dùng một/); assert.ok(!s.getState().docs.root.blocks.some((b) => b.type === "heading" && inlineText(b.inline) === "Bảng giá")); } },
  { name: "màu nền nút khi rê chuột", cmds: [{ op: "block.set", id: "bt1", control: "Màu nền", state: "hover", value: "#000000" }], check: (s) => assert.equal(B(s, "bt1").attrs.buttonHoverBg, "#000000") },
  { name: "căn giữa tiêu đề", cmds: [{ op: "block.set", id: "h1", control: "Căn chữ", value: "giữa" }], check: (s) => { const b = B(s, "h1"); assert.ok(b.attrs.textAlign === "center" || (b.attrs.style as any)?.textAlign === "center"); } },
  { name: "màu chữ đoạn văn đỏ", cmds: [{ op: "block.set", id: "p1", control: "Màu chữ", value: "đỏ" }], check: (s) => assert.equal((B(s, "p1").attrs.style as any).color.text, "#e53935") },
  { name: "cỡ chữ trên điện thoại", cmds: [{ op: "block.set", id: "p1", control: "Cỡ chữ", value: 18, device: "mobile" }], check: (s) => assert.deepEqual((B(s, "p1").attrs.style as any).fontSize, { mobile: "18px" }) },
  { name: "thay cụm chữ giữ phần còn lại", cmds: [{ op: "text.replace", id: "p1", find: "ngon nhất", with: "thơm nhất" }], check: (s) => assert.equal(inlineText(B(s, "p1").inline), "Chào mừng bạn đến quán Mây, nơi có cà phê thơm nhất phố.") },
  { name: "đổi chữ tiêu đề", cmds: [{ op: "text.set", id: "h1", text: "Thực đơn mùa hè" }], check: (s) => assert.equal(inlineText(B(s, "h1").inline), "Thực đơn mùa hè") },
  { name: "ẩn trên điện thoại", cmds: [{ op: "block.set", id: "img", control: "Ẩn trên khổ", value: ["điện thoại"] }], check: (s) => assert.deepEqual((B(s, "img").attrs.style as any).hide, ["mobile"]) },
  { name: "khoảng đệm cột", cmds: [{ op: "block.set", id: "col1", control: "Khoảng đệm trong", value: "20px" }], check: (s) => assert.equal((B(s, "col1").attrs.style as any).padding, "20px") },
  { name: "bo góc ảnh (ô riêng thắng)", cmds: [{ op: "block.set", id: "img", control: "Bo góc", value: 12 }], check: (s) => assert.equal(B(s, "img").attrs.imageRadius, "12px") },
  { name: "khoảng giữa các cột", cmds: [{ op: "block.set", id: "cols", control: "Khoảng giữa các cột", value: "32px" }], check: (s) => assert.equal(B(s, "cols").attrs.columnsGap, "32px") },
  { name: "khối plugin: đổi ô theo nhãn", cmds: [{ op: "block.set", id: "promo", control: "Tiêu đề khuyến mãi", value: "Giảm 20%" }, { op: "block.set", id: "promo", control: "Giọng", value: "loud" }], check: (s, r) => { ok(r, 1); assert.equal(B(s, "promo").attrs.heading, "Giảm 20%"); assert.equal(B(s, "promo").attrs.tone, "loud"); } },
  { name: "khối plugin: chèn", cmds: [{ op: "block.insert", after: "p4", type: "Khuyến mãi", attrs: { heading: "Mua 1 tặng 1" } }], check: (s) => { const b = s.getState().docs.root.blocks.at(-1)!; assert.equal(b.type, "shopx/promo"); assert.equal(b.attrs.heading, "Mua 1 tặng 1"); } },
  { name: "đổi đoạn thành tiêu đề", cmds: [{ op: "block.transform", id: "p4", to: "heading" }], check: (s) => assert.equal(s.getState().docs.root.blocks.at(-1)!.type, "heading") },
  { name: "danh sách biểu tượng: thêm mục", cmds: [{ op: "list.add_item", list: "icl", text: "Thanh toán thẻ" }], check: (s) => assert.equal((B(s, "icl").attrs.items as any[]).at(-1).text, "Thanh toán thẻ") },
  { name: "màu thương hiệu", cmds: [{ op: "block.set", id: "h1", control: "Màu chữ", value: "màu thương hiệu" }], check: (s) => assert.equal((B(s, "h1").attrs.style as any).color.text, "#1a597b") },
  { name: "màu sai → lý do cụ thể → sửa", cmds: [{ op: "block.set", id: "p1", control: "Màu chữ", value: "xanh lè" }], retry: [{ op: "block.set", id: "p1", control: "Màu chữ", value: "#7cb342" }], check: (s, r, r2) => { fails(r, /không phải màu/); ok(r2!); } },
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

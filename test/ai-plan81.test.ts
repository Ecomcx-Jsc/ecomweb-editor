import { iconName } from "../src/v2/ai/values";
import assert from "node:assert/strict";
import { test } from "node:test";
import { controlsCss, normalizeStyle, styleCss } from "@ecomcx/ecomweb-content";
import { registerCoreBlocks } from "../src/v2/blocks";
import { registerCoreBindingSources } from "../src/v2/core/bindings";
import { inlineText, makeBlock, type BNode } from "../src/v2/core/model";
import { BlockTypeRegistry } from "../src/v2/core/registry";
import { canContain } from "../src/v2/core/structure";
import { registerIconLibrary } from "@ecomcx/ecomweb-content";
import { ICON_LIBRARY } from "@ecomcx/ecomweb-content/icon-library";
import { EditorStore } from "../src/v2/core/store";
import { labelsV2 } from "../src/v2/labels";
import { blockControls } from "../src/shared/panel-store";
import { AiSession, revertChange, runAiOps } from "../src/v2/ai/run-ops";
import { aiOutline } from "../src/v2/ai/outline";
import { changeRows } from "../src/v2/ai/describe";
import { buildSection } from "../src/v2/ai/build";
import { aiWritten } from "../src/v2/ai/history";
import { layoutSignature } from "../src/v2/ai/effective";

/**
 * Ca nghiệm thu plan 81 (plans/81/ca-nghiem-thu.json) phía trình soạn: "AI giả" gửi lệnh một mô hình tốt sẽ gửi;
 * chấm bằng trạng thái bài và CSS hiệu lực, không bằng lời.
 */
const registry = new BlockTypeRegistry();
registerCoreBlocks(registry, labelsV2("vi"));
registerCoreBindingSources("vi");
registerIconLibrary(ICON_LIBRARY);

const P = (id: string, text: string, attrs: Record<string, unknown> = {}) => ({ ...makeBlock("paragraph", attrs, text), id });
const wrap = (id: string, type: string, attrs: Record<string, unknown>, content: BNode[]): BNode => ({ ...makeBlock(type, attrs, content), id });
const item = (id: string, text: string) => wrap(id, "listItem", {}, [P(`${id}p`, text)]);
const cell = (id: string, header: boolean, text: string) => wrap(id, header ? "tableHeader" : "tableCell", {}, [P(`${id}p`, text)]);
const grid = (values: string[][]) => wrap("tb", "table", {}, values.map((row, r) => wrap(`r${r}`, "tableRow", {}, row.map((t, c) => cell(`c${r}${c}`, r === 0, t)))));
const TABLE = [["Món", "Giá", "Ghi chú"], ["Trà đào", "35.000", ""], ["Bạc xỉu", "30.000", ""], ["Latte", "", ""]];

function setup(extra: BNode[] = []) {
  const blocks: BNode[] = [
    { ...makeBlock("heading", { level: 2 }, "Quán Mây"), id: "h" },
    P("p1", "Đoạn một"), P("p2", "Đoạn hai"),
    wrap("q", "blockquote", {}, [P("qp", "Câu trích dẫn mẫu")]),
    wrap("il", "iconList", { items: [{ text: "Một" }, { text: "Hai" }, { text: "Ba" }] }, []),
    wrap("ul", "bulletList", {}, [item("u1", "A"), item("u2", "B")]),
    wrap("ol", "orderedList", {}, [item("o1", "Một"), item("o2", "Hai"), item("o3", "Ba")]),
    wrap("bs", "buttons", {}, [{ ...makeBlock("button", { text: "Đặt bàn" }), id: "bt" }]),
    grid(TABLE),
    wrap("img", "image", { src: "/uploads/a.jpg" }, []),
    ...extra,
  ];
  const store = new EditorStore({ blocks });
  const session = new AiSession();
  const run = (...ops: Array<Record<string, unknown>>) => runAiOps({ store, registry }, ops, {}, session);
  const B = (id: string) => store.block(id)!;
  const style = (id: string) => (B(id).attrs.style ?? {}) as Record<string, any>;
  /** CSS khối đó sinh ra (Kiểu dáng + ô riêng + phần) — đúng hàm website dùng. */
  const css = (id: string) => { const b = B(id), st = normalizeStyle(b.attrs.style); return (st ? styleCss(st, "s") : "") + (controlsCss(blockControls(), b.type, b.attrs)?.css ?? ""); };
  const top = () => store.getState().docs.root.blocks;
  return { store, run, B, style, css, top };
}
const ok = (r: Awaited<ReturnType<typeof runAiOps>>) => assert.deepEqual(r.results?.filter((x) => !x.ok).map((x) => x.reason), []);
const marksColor = (b: BNode) => (b.inline ?? []).some((n) => n.marks?.some((m) => m.type === "textStyle" && m.attrs?.color));

test("q1-q4: màu trích dẫn → chuyển màu → tím đặc → bỏ chuyển màu; thứ che được gỡ", async () => {
  const { run, style, css, B } = setup();
  ok(await run({ op: "block.set", id: "q", control: "Màu chữ", value: "đỏ" }));
  ok(await run({ op: "block.set", id: "q", control: "color.text", value: "chuyển màu gadient xanh vàng" }));
  assert.match(style("q").textGradient, /linear-gradient\(135deg, #1e88e5 0%, #fdd835 100%\)/);
  assert.equal(style("q").color?.text, undefined);
  ok(await run({ op: "block.set", id: "q", control: "color.text", value: "tím" }));
  assert.equal(style("q").textGradient, undefined);
  assert.match(css("q"), /color:#8e24aa/);
  assert.doesNotMatch(css("q"), /text-fill-color:transparent/);
  ok(await run({ op: "block.set", id: "q", control: "textGradient", value: "xanh đỏ" }, { op: "block.set", id: "q", control: "border.color", value: "đen" }));
  ok(await run({ op: "block.set", id: "q", control: "textGradient", value: null }));
  assert.equal(style("q").textGradient, undefined);
  assert.equal(style("q").border.color, "#000000");
  assert.equal(inlineText(B("qp").inline), "Câu trích dẫn mẫu");
});

test("lệnh không đổi gì nhìn thấy: ok=false kèm lý do; CSS riêng đang che thì nói tên", async () => {
  const { run, B } = setup();
  ok(await run({ op: "block.set", id: "p1", control: "color.text", value: "đỏ" }));
  const again = await run({ op: "block.set", id: "p1", control: "color.text", value: "#e53935" });
  assert.deepEqual([again.results![0].ok, again.results![0].changed, again.results![0].code], [false, false, "no_change"]);
  ok(await run({ op: "block.set", id: "p2", control: "customCss", value: "color: green" }));
  const covered = await run({ op: "block.set", id: "p2", control: "color.text", value: "đỏ" });
  assert.equal(covered.results![0].code, "covered");
  assert.match(covered.results![0].reason!, /CSS riêng/);
  assert.equal((B("p2").attrs.style as any).color, undefined, "lệnh không tính thì không để lại rác");
});

test("b1-b3: đổi chữ nút + nhấp nháy; góc vuông; bóng hồng nằm trên nút, khung bọc không đổi", async () => {
  const { run, css, B, style } = setup();
  ok(await run({ op: "block.set", id: "bt", control: "text", value: "Xem thêm" }, { op: "block.set", id: "bt", control: "motion.loop", value: "pulse" }));
  assert.equal(B("bt").attrs.text, "Xem thêm");
  assert.match(css("bt"), /animation:ecx-loop-pulse/);
  ok(await run({ op: "block.set", id: "bt", control: "Bo góc", value: 0 }));
  assert.match(css("bt"), /(:is\(a\)|\sa)[^{}]*\{[^}]*border-radius:0|--ecx-button-radius: 0px/);
  assert.equal(style("bt").radius, undefined, "khung bọc không đổi");
  ok(await run({ op: "block.set", id: "bt", control: "shadow", value: "hồng" }));
  assert.match(css("bt"), /:is\(a\)[^{}]*\{box-shadow:0px 6px 18px #ec407a8c\}/);
  assert.equal(style("bt").shadow, undefined);
  assert.doesNotMatch(css("bt"), /\.s\.s\{box-shadow/);
  // đổi lại bóng có sẵn thì quy tắc bóng màu được gỡ
  ok(await run({ op: "block.set", id: "bt", control: "shadow", value: "lg" }));
  assert.equal(style("bt").customCss, undefined);
  assert.match(css("bt"), /box-shadow:var\(--ecx-shadow-lg/);
});

test("b4-b5: CSS sóng biển động trúng nút, giữ @keyframes; ẩn đúng tablet", async () => {
  const { run, css, style } = setup();
  ok(await run({ op: "block.set", id: "bt", control: "customCss", value: "selector { background: linear-gradient(90deg, #1e88e5, #26a69a); animation: wave 3s infinite; } @keyframes wave { 50% { background-position: 100% 0; } }" }));
  assert.match(css("bt"), /@keyframes wave-/);
  assert.match(css("bt"), /\.s\.s:is\(a\),\.s\.s a\{[^}]*animation:wave-/);
  ok(await run({ op: "block.set", id: "bt", control: "hide", value: true, device: "tablet" }));
  assert.deepEqual(style("bt").hide, ["tablet"]);
});

test("l1-l3: biểu tượng mục đầu là mặt cười; icon vuông; ABC → chữ hoa đánh thứ tự", async () => {
  const { run, B } = setup();
  ok(await run({ op: "list.set_item", list: "il", item: 1, icon: "mặt cười" }));
  assert.deepEqual((B("il").attrs.items as any[]).map((x) => [x.text, x.icon]), [["Một", "face-slightly-smiling"], ["Hai", undefined], ["Ba", undefined]]);
  ok(await run({ op: "block.set", id: "ul", control: "listMarker", value: "vuông" }));
  assert.equal(B("ul").attrs.listMarker, "square");
  ok(await run({ op: "block.set", id: "ul", control: "listMarker", value: "Chữ hoa ABC" }));
  assert.equal(B("ul").attrs.listMarker, "upper-alpha");
});

test("l4-l5: mỗi dòng một màu; rồi chuyển màu xanh đỏ thật (gỡ ba màu rời)", async () => {
  const { run, style, css } = setup();
  ok(await run({ op: "block.set", ids: ["o1", "o2", "o3"], control: "color.text", values: ["đỏ", "xanh lá", "tím"] }));
  assert.equal(new Set(["o1", "o2", "o3"].map((id) => style(id).color.text)).size, 3);
  ok(await run({ op: "block.set", id: "ol", control: "color.text", value: "gradient xanh đỏ" }));
  assert.match(css("ol"), /linear-gradient\(135deg, #1e88e5 0%, #e53935 100%\)/);
  for (const id of ["o1", "o2", "o3"]) assert.equal(style(id).color?.text, undefined);
});

test("t1-t4: thêm dòng, cột; gộp cột 2 và 3 mọi dòng không mất chữ; trả bảng về như cũ đúng từng byte", async () => {
  const { run, B, store } = setup();
  ok(await run({ op: "table.add_row", table: "tb" }));
  assert.equal(B("tb").content!.length, 5);
  ok(await run({ op: "table.add_column", table: "tb" }));
  assert.ok(B("tb").content!.every((r) => r.content!.length === 4));
  const before = JSON.stringify(B("tb"));
  const words = (b: BNode): string[] => (b.inline ? [inlineText(b.inline)] : (b.content ?? []).flatMap(words)).filter(Boolean);
  const text = words(B("tb")).sort();
  ok(await run({ op: "table.merge", table: "tb", columns: [2, 3] }));
  assert.ok(B("tb").content!.every((r) => r.content!.length === 3 && r.content![1].attrs.colspan === 2), JSON.stringify(B("tb")));
  assert.deepEqual(words(B("tb")).sort(), text);
  ok(await run({ op: "change.undo", scope: "block", id: "tb" }));
  assert.equal(JSON.stringify(B("tb")), before);
  assert.equal(store.getState().docs.root.blocks.length, 10);
  // gộp rồi tách lại được (không cần chỉ từng ô)
  ok(await run({ op: "table.merge", table: "tb", columns: [2, 3] }));
  ok(await run({ op: "table.split", table: "tb" }));
  assert.ok(B("tb").content!.every((r) => r.content!.length === 4));
});

const contrast = (bg: string, fg: string) => {
  const lum = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)).reduce((a, c, i) => a + c * [0.2126, 0.7152, 0.0722][i], 0);
  const [a, b] = [lum(bg), lum(fg)].sort((x, y) => y - x);
  return (a + 0.05) / (b + 0.05);
};

test("t5-t6: mỗi ô một màu nền (đọc được); mỗi dòng một màu", async () => {
  const { run, B, style } = setup();
  ok(await run({ op: "table.paint", table: "tb", by: "cell", background: "auto" }));
  const cells = B("tb").content!.flatMap((r) => r.content!);
  const bgs = cells.map((c) => style(c.id).color.background as string);
  assert.equal(new Set(bgs).size, cells.length);
  for (const c of cells) assert.ok(contrast(style(c.id).color.background, style(c.id).color.text) >= 4.5, c.id);
  ok(await run({ op: "table.paint", table: "tb", by: "row", rows: [1, 2, 3], background: ["hồng nhạt", "vàng nhạt", "xanh nhạt"] }));
  const rowColors = [0, 1, 2].map((r) => new Set(B("tb").content![r].content!.map((c) => style(c.id).color.background)));
  assert.ok(rowColors.every((s) => s.size === 1));
  assert.equal(new Set(rowColors.map((s) => [...s][0])).size, 3);
});

test("t7-t8: chèn danh sách vào một ô trống và nói rõ ô nào; chèn khối ảnh vào cột bảng", async () => {
  const { run, B } = setup();
  const r = await run({ op: "table.insert", table: "tb", type: "bulletList", items: ["x", "y"] });
  ok(r);
  assert.match(r.results![0].note!, /dòng 2.*cột 3/);
  assert.equal(B("c12").content![0].type, "bulletList");
  ok(await run({ op: "table.insert", table: "tb", column: 2, type: "image", attrs: { src: "/uploads/a.jpg" } }));
  assert.ok(B("tb").content!.some((row) => row.content![1].content!.some((x) => x.type === "image")));
});

test("t9-t11: viền 2cm ≈ 76px; viền kép đủ dày để thấy hai nét; viền đen 2px", async () => {
  const { run, B } = setup();
  ok(await run({ op: "block.set", id: "tb", control: "border.width", value: "2cm" }));
  assert.equal(B("tb").attrs.tableBorderWidth, "76px");
  ok(await run({ op: "block.set", id: "tb", control: "border.width", value: "1px" }));
  const dbl = await run({ op: "block.set", id: "tb", control: "border.style", value: "kép" });
  ok(dbl);
  assert.equal(B("tb").attrs.tableBorderStyle, "double");
  assert.equal(B("tb").attrs.tableBorderWidth, "3px");
  assert.match(dbl.results![0].note!, /3px/);
  const r = await run({ op: "block.set", id: "tb", control: "border.color", value: "đen" }, { op: "block.set", id: "tb", control: "border.width", value: "2px" });
  ok(r);
  assert.equal(B("tb").attrs.tableBorderColor, "#000000");
  assert.match(r.results![1].note!, /2px/);
});

test("t12-t13: riêng dòng 2 cao hơn; hiệu ứng rê + bo góc còn đủ viền", async () => {
  const { run, B, css } = setup();
  const r = await run({ op: "table.row_height", table: "tb", row: 2 });
  ok(r);
  assert.ok((B("r1").attrs.height as number) > 40);
  assert.ok(["r0", "r2", "r3"].every((id) => B(id).attrs.height === undefined));
  ok(await run({ op: "block.set", id: "tb", control: "hoverRows", value: true }, { op: "block.set", id: "tb", control: "radius", value: "12px" }));
  assert.equal(B("tb").attrs.tableRadius, "12px");
  assert.match(css("tb"), /border-end-end-radius: 12px/);
});

test("t14-t16: chỉ điền ô trống; trả lại dữ liệu trước khi chèn; tiêu đề + chân bảng + ghim", async () => {
  const { run, B } = setup();
  ok(await run({ op: "block.set", id: "c10p", control: "color.text", value: "đỏ" }));
  const before = JSON.stringify(B("tb"));
  const texts = () => B("tb").content!.flatMap((row) => row.content!.map((c) => inlineText(c.content![0].inline)));
  const old = texts();
  ok(await run({ op: "table.fill_empty", table: "tb", text: "mẫu" }));
  texts().forEach((t, i) => { if (old[i]) assert.equal(t, old[i]); else assert.ok(t.length > 0, `ô ${i} còn trống`); });
  assert.equal((B("c10p").attrs.style as any).color.text, "#e53935");
  ok(await run({ op: "change.undo", scope: "block", id: "tb" }));
  assert.equal(JSON.stringify(B("tb")), before);
  ok(await run({ op: "table.header_row", table: "tb", on: true }, { op: "block.set", id: "tb", control: "footer", value: true }, { op: "block.set", id: "tb", control: "stickyHead", value: true }).then((x) => ({ ...x, results: x.results!.filter((y) => y.code !== "no_change") })));
  assert.deepEqual([B("c00").type, B("tb").attrs.footer, B("tb").attrs.stickyHead], ["tableHeader", true, true]);
});

test("c1-c2: tạo 2–6 cột; cột từ khối đang có, ngay dưới bảng, không nhân đôi", async () => {
  const { run, top, B } = setup();
  ok(await run({ op: "block.insert", type: "columns", columns: 2, to: "end" }));
  assert.equal(top().at(-1)!.content!.length, 2);
  ok(await run({ op: "block.insert", type: "columns", count: 6, to: "end" }));
  assert.equal(top().at(-1)!.content!.length, 6);
  ok(await run({ op: "block.wrap", block: "columns", columns: [["ul"], ["img"]], after: "tb" }));
  const at = top().findIndex((b) => b.id === "tb");
  const row = top()[at + 1];
  assert.equal(row.type, "columns");
  assert.deepEqual(row.content!.map((c) => c.content!.map((x) => x.id)), [["ul"], ["img"]]);
  assert.equal(top().filter((b) => b.id === "ul" || b.id === "img").length, 0);
  assert.equal(B("ul").content!.length, 2);
});

test("p2: chèn hết mọi loại khối trong hộp Thêm khối, mỗi khối có nội dung mẫu", async () => {
  const { run, store } = setup();
  const r = await run({ op: "block.insert_all" });
  ok(r);
  const have = new Set<string>();
  const walk = (list: BNode[]) => list.forEach((b) => { have.add(b.type); walk(b.content ?? []); });
  walk(store.getState().docs.root.blocks);
  const want = registry.all().filter((t) => !t.hidden && !t.templateOnly && t.category !== "theme" && canContain(null, t.name)).map((t) => t.name);
  assert.deepEqual(want.filter((t) => !have.has(t)), []);
  assert.ok(want.length > 30, String(want.length));
});

test("u1 + p1: sau nhiều lượt sửa, về ban đầu giống hệt từng byte; 72 đoạn mỗi đoạn một màu, cỡ tăng dần", async () => {
  const paragraphs = Array.from({ length: 72 }, (_, i) => P(`x${i}`, `Đoạn ${i}`));
  const { run, store, style } = setup(paragraphs);
  const start = JSON.stringify(store.getState().docs.root.blocks);
  ok(await run({ op: "block.set", range: { from: "x0", to: "x71", type: "paragraph" }, control: "color.text", cycle: ["đỏ", "cam", "xanh lá", "tím"] }));
  ok(await run({ op: "block.set", range: { from: "x0", to: "x71", type: "paragraph" }, control: "fontSize", ramp: { from: 14, to: 50 } }));
  const sizes = paragraphs.map((p) => parseFloat(style(p.id).fontSize));
  assert.ok(sizes.every((s, i) => !i || s > sizes[i - 1]));
  assert.ok(paragraphs.every((p, i) => !i || style(p.id).color.text !== style(paragraphs[i - 1].id).color.text));
  ok(await run({ op: "text.set", id: "h", text: "Khác" }));
  ok(await run({ op: "block.remove", id: "tb" }));
  ok(await run({ op: "table.add_row", table: "tb" }).then((x) => ({ ...x, results: [] })));
  ok(await run({ op: "block.set", id: "img", control: "radius", value: "20px" }));
  ok(await run({ op: "change.undo", scope: "session" }));
  assert.equal(JSON.stringify(store.getState().docs.root.blocks), start);
});

test("p4: các đoạn cách nhau đúng 16px", async () => {
  const { run, style } = setup();
  ok(await run({ op: "block.set", all: "paragraph", control: "margin", value: "0 0 16px 0" }));
  assert.equal(style("p1").margin.bottom ?? style("p1").margin.base.bottom, "16px");
  assert.equal(style("p1").margin.top ?? style("p1").margin.base.top, "0");
});

test("q5 + x1: đoạn trong trích dẫn thành tiêu đề 2, chữ tím, có hiệu ứng, vẫn trong trích dẫn; xoá trích dẫn làm ngay", async () => {
  const { run, B, top } = setup();
  ok(await run({ op: "block.transform", id: "qp", to: "heading" }));
  const inner = B("q").content![0];
  ok(await run({ op: "block.set", id: inner.id, control: "level", value: 2 }).then((r) => ({ ...r, results: r.results!.filter((x) => x.code !== "no_change") })));
  ok(await run({ op: "block.set", id: inner.id, control: "color.text", value: "tím" }, { op: "block.set", id: inner.id, control: "motion.in", value: "fade" }));
  assert.deepEqual([B("q").content![0].type, B("q").content![0].attrs.level ?? 2], ["heading", 2]);
  ok(await run({ op: "block.remove", id: "q" }));
  assert.ok(!top().some((b) => b.id === "q"));
});

test("dàn bài nói cho AI biết các lệnh mới và ô của từng phần (không cần đoán)", () => {
  const { store } = setup();
  const text = aiOutline(store, registry, { message: "nút" });
  for (const word of ["table.paint", "table.row_height", "table.fill_empty", "table.insert", "block.wrap", "block.insert_all", "change.undo", "scope"]) assert.ok(text.includes(word), word);
  assert.match(text, /parts\.button\.color\.background/);
});

test("bảng Trước / Sau đọc được cả thay đổi ở phần của khối", async () => {
  const { run, store } = setup();
  const session = await run({ op: "block.set", id: "bt", control: "padding", value: "20px" });
  const rows = changeRows({ store, registry }, session.changes.find((c) => c.blockId === "bt")!);
  assert.ok(rows.some((r) => /Nút: Khoảng đệm trong/.test(r.label) && r.after === "20px"), JSON.stringify(rows));
});

test("màu cụm chữ bị chữ chuyển màu che: nói đúng thứ đang che", async () => {
  const { run } = setup();
  ok(await run({ op: "block.set", id: "p1", control: "textGradient", value: "xanh đỏ" }));
  const r = await run({ op: "mark.apply", id: "p1", marks: { color: "#000000" } });
  assert.equal(r.results![0].code, "covered");
  assert.match(r.results![0].reason!, /chuyển màu/);
});

test("u1: phần dựng section cũng trả lại được (theo lượt và về ban đầu)", async () => {
  const { store } = setup();
  const g = globalThis as { window?: unknown };
  const had = g.window;
  g.window = { matchMedia: () => ({ matches: true }), setTimeout };
  try {
    const start = JSON.stringify(store.getState().docs.root.blocks);
    const built = await buildSection({ store, registry, ui: {} as never }, { block: { type: "group", children: [{ type: "paragraph", text: "Dựng" }] }, parent: null, index: 0 });
    assert.equal(built.applied, 1);
    ok(await runAiOps({ store, registry }, [{ op: "change.undo", scope: "turn" }]));
    assert.equal(JSON.stringify(store.getState().docs.root.blocks), start);
  } finally { g.window = had; }
});

test("CSS riêng của nút đang đặt nền thì đổi màu nền nút báo bị che, không nói đã làm", async () => {
  const { run } = setup();
  ok(await run({ op: "block.set", id: "bt", control: "customCss", value: "background: #000000" }));
  const r = await run({ op: "block.set", id: "bt", control: "color.background", value: "đỏ" });
  assert.equal(r.results![0].code, "covered");
  assert.match(r.results![0].reason!, /CSS riêng/);
});

test("icon-only controls cannot edit a button without an icon", async () => {
  for (const [control, value] of [["iconLoopFx", "pulse"], ["iconHoverFx", "spin"], ["iconRotate", "90"], ["iconGap", 20], ["iconOnly", true]]) {
    const { run, B } = setup();
    const before = B("bt");
    const { results } = await run({ op: "block.set", id: "bt", control, value });
    assert.equal(results![0].code, "covered", String(control));
    assert.match(results![0].reason!, /biểu tượng/);
    assert.match(results![0].reason!, /motion\.loop/);
    assert.deepEqual(B("bt"), before);
  }
});

test("adding an item icon converts a flat list in place and keeps other bullets neutral", async () => {
  const { run, B } = setup();
  ok(await run({ op: "list.set_item", list: "ul", item: 1, icon: "trái tim" }));
  assert.equal(B("ul").type, "iconList");
  assert.deepEqual((B("ul").attrs.items as any[]).map(({ text, icon }) => [text, icon]), [["A", "heart"], ["B", "dot"]]);
});

test("adding an icon refuses to lose a nested list", async () => {
  const nested = wrap("nested", "bulletList", {}, [wrap("parent", "listItem", {}, [P("intro", "Text"),
    wrap("child", "bulletList", {}, [item("child-item", "Keep me")])])]);
  const { run, B } = setup([nested]);
  const { results } = await run({ op: "list.set_item", list: "nested", item: 1, icon: "ngôi sao" });
  assert.match(results![0].reason!, /mục con/);
  assert.deepEqual(B("nested"), nested);
});

test("list.paint gives each item a readable distinct color without changing markers", async () => {
  const { run, B, style } = setup();
  ok(await run({ op: "block.set", id: "ol", control: "color.background", value: "#101010" }));
  for (const [id, children, bg] of [["ol", ["o1", "o2", "o3"], "#101010"], ["ul", ["u1", "u2"], "#ffffff"], ["il", [], "#ffffff"]] as const) {
    const before = B(id);
    ok(await run({ op: "list.paint", list: id, colors: "auto" }));
    const colors: string[] = children.length ? children.map(x => style(x).color.text) : (B(id).attrs.items as any[]).map(x => x.textColor);
    assert.equal(new Set(colors).size, colors.length);
    assert.ok(colors.every(color => contrast(bg, color) >= 4.5));
    assert.equal(B(id).type, before.type);
    assert.equal(B(id).attrs.listMarker, before.attrs.listMarker);
  }
});

test("wrapper transform returns its text block id and retargets the rest of the batch", async () => {
  const { run, B, style } = setup();
  const result = await run({ op: "block.transform", id: "q", to: "heading" },
    { op: "block.set", id: "q", control: "level", value: 3 },
    { op: "block.set", id: "q", control: "color.text", value: "tím" },
    { op: "block.set", id: "q", control: "motion.in", value: "fade" });
  ok(result);
  const heading = B("q").content![0];
  assert.deepEqual(result.results![0].ids, [heading.id]);
  assert.equal(B("q").type, "blockquote");
  assert.deepEqual([heading.type, heading.attrs.level, inlineText(heading.inline)], ["heading", 3, "Câu trích dẫn mẫu"]);
  assert.equal(style(heading.id).color.text, "#8e24aa");
  assert.equal(style(heading.id).motion.in, "fade");
});

test("edit then undo in a batch has no successful net change", async () => {
  const { run, top } = setup();
  const before = JSON.stringify(top());
  const result = await run({ op: "table.merge", table: "tb", columns: [2, 3] }, { op: "change.undo", scope: "turn" });
  assert.equal(JSON.stringify(top()), before);
  assert.equal(result.applied, 0);
  assert.ok(result.results!.every(x => !x.changed));
});

test("turn undo restores every batch from the latest chat message and leaves earlier messages intact", async () => {
  const { store, B } = setup();
  const session = new AiSession();
  const run = (revision: string, op: Record<string, unknown>) => runAiOps({ store, registry }, [op], { revision }, session);
  ok(await run("first", { op: "text.set", id: "p1", text: "Keep this" }));
  ok(await run("second", { op: "table.add_row", table: "tb" }));
  ok(await run("second", { op: "table.add_column", table: "tb" }));
  ok(await run("third", { op: "change.undo", scope: "turn" }));
  assert.equal(B("tb").content!.length, 4);
  assert.ok(B("tb").content!.every(row => row.content!.length === 3));
  assert.equal(inlineText(B("p1").inline), "Keep this");
});

test("icon-only text styles require an icon in the text block", async () => {
  const { run } = setup();
  for (const [control, value] of [["textIconColor", "red"], ["textIconSize", "18px"], ["textIconGap", "8px"]]) {
    const result = await run({ op: "block.set", id: "p1", control, value });
    assert.equal(result.results![0].code, "covered", String(control));
  }
});

test("list.paint preserves valid supplied colors and adds distinct readable colors", async () => {
  const { run, style } = setup();
  ok(await run({ op: "list.paint", list: "ul", colors: ["#000", "#000099"] }));
  assert.deepEqual([style("u1").color.text, style("u2").color.text], ["#000000", "#000099"]);
  ok(await run({ op: "list.paint", list: "ul", colors: ["#000000"] }));
  assert.equal(style("u1").color.text, "#000000");
  assert.notEqual(style("u2").color.text, "#000000");
  assert.ok(contrast("#ffffff", style("u2").color.text) >= 4.5);
});

test("list.paint adjusts the supplied colors for contrast at every breakpoint", async () => {
  const { run, style } = setup();
  ok(await run({ op: "block.set", id: "ul", control: "background.color", device: "tablet", value: "#000" }));
  ok(await run({ op: "list.paint", list: "ul", colors: ["#000", "#000099"] }));
  const colors = [style("u1").color.text, style("u2").color.text];
  assert.equal(new Set(colors).size, 2);
  for (const color of colors) {
    assert.ok(contrast("#ffffff", color) >= 4.5);
    assert.ok(contrast("#000000", color) >= 4.5);
  }
});

test("text selection follows document order, including pending and nested text", () => {
  const { store } = setup();
  store.selectText({ id: "p1", offset: 0 }, { id: "p1", offset: 4 });
  assert.deepEqual(store.selectedText(), [{ id: "p1", from: 0, to: 4, text: "Đoạn" }]);
  store.reportCaret({ id: "p1", offset: 4, to: 4 });
  assert.deepEqual(store.selectedText(), []);
  store.selectText({ id: "u2p", offset: 1 }, { id: "u1p", offset: 0 });
  assert.deepEqual(store.selectedText().map(x => x.id), ["u1p", "u2p"]);
  store.select(["p2"]);
  assert.deepEqual(store.selectedText(), []);
});

test("range plus find edits exactly one repeated phrase, even when it shifts", async () => {
  const { run, B } = setup([P("repeat", "one two one")]);
  ok(await run({ op: "mark.apply", id: "repeat", find: "one", range: { from: 8, to: 11 }, marks: { bold: true } }));
  assert.deepEqual(B("repeat").inline!.map(x => [x.text, !!x.marks?.length]), [["one two ", false], ["one", true]]);
  ok(await run({ op: "text.replace", id: "repeat", find: "one", range: { from: 7, to: 10 }, with: "three" }));
  assert.deepEqual(B("repeat").inline!.map(x => [x.text, !!x.marks?.length]), [["one two ", false], ["three", true]]);
});

test("short palettes expand and session undo restores only the requested block", async () => {
  const { run, B, style } = setup();
  const before = JSON.stringify(B("tb"));
  ok(await run({ op: "table.paint", table: "tb", background: ["#ffffff"] }));
  assert.equal(new Set(B("tb").content!.flatMap(r => r.content!.map(c => style(c.id).color.background))).size, 12);
  ok(await run({ op: "table.add_row", table: "tb" }, { op: "text.set", id: "p1", text: "Keep me" }));
  ok(await run({ op: "change.undo", scope: "session", id: "tb" }));
  assert.equal(JSON.stringify(B("tb")), before);
  assert.equal(inlineText(B("p1").inline), "Keep me");
});

test("ramp reaches its endpoint on the final block and color-only list edits preserve text", async () => {
  const ids = Array.from({ length: 72 }, (_, i) => "ramp" + i);
  const { run, B, style } = setup(ids.map(id => P(id, id)));
  ok(await run({ op: "block.set", ids, control: "fontSize", ramp: { from: 14, to: 32, step: 1 } }));
  const sizes = ids.map(id => parseFloat(style(id).fontSize));
  assert.equal(sizes[71], 32);
  assert.ok(sizes.every((size, i) => !i || size > sizes[i - 1]));
  ok(await run({ op: "list.set_item", list: "ul", item: 1, textColor: "#ff0000" }));
  assert.equal(inlineText(B("u1p").inline), "A");
});

test("receipts say what really happened: contents of each column, text colour is not a background", async () => {
  const { run } = setup();
  const [columns] = (await run({ op: "block.insert", type: "columns", to: "end", columns: [["Một", "Hai"], [{ type: "image" }]] })).results;
  assert.match(columns.note!, /cột 1 = paragraph \+ paragraph; cột 2 = image \(trống\)/);
  const [mark] = (await run({ op: "table.mark", table: "tb", column: 1, marks: { color: "#aa0000" } })).results;
  assert.match(mark.note!, /màu CHỮ, chưa đổi nền/);
  const [painted] = (await run({ op: "table.paint", table: "tb", by: "row", rows: [1], background: "#ffee00" })).results;
  assert.match(painted.note!, /đã tô 1 dòng \(số 1/);
  const [bold] = (await run({ op: "table.mark", table: "tb", column: 1, marks: { bold: true } })).results;
  assert.doesNotMatch(bold.note ?? "", /màu CHỮ/);
});

test("common ways a model phrases an edit do what was asked", async () => {
  const { run, B, style, css } = setup();
  ok(await run({ op: "block.set", ids: ["p1", "p2"], control: "color.text", colors: "auto" }));
  assert.ok(style("p1").color.text && style("p2").color.text && style("p1").color.text !== style("p2").color.text);
  assert.equal((await run({ op: "block.set", id: "p1", control: "color.text" })).results[0].ok, false);
  assert.ok(style("p1").color.text);
  ok(await run({ op: "block.set", id: "p1", control: "margin", value: { top: "4px" } }));
  ok(await run({ op: "block.set", ids: ["p1", "p2"], control: "margin", value: { bottom: "16px" } }));
  assert.deepEqual(style("p1").margin, { top: "4px", bottom: "16px" });
  assert.match(css("p2"), /margin-bottom: ?16px/);
  ok(await run({ op: "block.set", id: "bt", control: "shadow", value: "#ff69b4" }, { op: "block.set", id: "bt", control: "text", value: "Đặt" }));
  const size = await run({ op: "block.set", id: "bt", control: "shadow", value: "lg" });
  assert.match(size.results[0].warnings!.join(), /màu bóng đặt trước đó đã mất/);
  ok(await run({ op: "block.set", id: "bt", control: "shadow", value: "none" }));
  assert.doesNotMatch(css("bt"), /#ff69b4/);
  const made = [(await run({ op: "block.transform", id: "p1", to: "heading" })).results[0], (await run({ op: "block.transform", id: "p2", to: "h3" })).results[0]];
  assert.deepEqual(made.map((r) => B(r.ids![0]).attrs.level), [2, 3]);
});

test("columns accept explicit children and parse Markdown lists", async () => {
  const { run, top } = setup();
  ok(await run({ op: "block.insert", type: "columns", children: [
    { type: "column", children: [{ type: "paragraph", text: "- a\n- b" }] },
    { type: "column", children: [{ id: "img" }] },
  ] }));
  assert.deepEqual(top().at(-1)!.content!.map(col => col.content![0].type), ["bulletList", "image"]);
  assert.equal(top().at(-1)!.content![1].content![0].id, "img");
});

test("block.set extends a short color palette while keeping the supplied colors first", async () => {
  const { run, style } = setup();
  ok(await run({ op: "block.set", ids: ["p1", "p2", "h"], control: "color.text", values: ["#112233", "#445566"] }));
  const colors = ["p1", "p2", "h"].map(id => style(id).color.text);
  assert.deepEqual(colors.slice(0, 2), ["#112233", "#445566"]);
  assert.equal(new Set(colors).size, 3);
  assert.ok(contrast("#ffffff", colors[2]) >= 4.5);
});

test("table.paint targets the requested cells and hover lift accepts redundant hover state", async () => {
  const { run, B, style } = setup();
  const before = B("c12");
  ok(await run({ op: "table.paint", table: "tb", cells: ["c10", "c11"], background: "#ffff00" }));
  assert.equal(B("c12"), before);
  assert.equal(style("c10").color.background, "#ffff00");
  assert.equal(style("c11").color.background, "#ffff00");
  ok(await run({ op: "block.set", id: "p1", control: "hover.lift", state: "hover", value: true }));
});

test("undoing the rest of a turn preserves a table already restored separately", async () => {
  const { run, B } = setup();
  const before = JSON.stringify(B("tb"));
  ok(await run({ op: "table.add_row", table: "tb" }));
  ok(await run({ op: "table.add_column", table: "tb" }, { op: "text.set", id: "p1", text: "New draft" }));
  ok(await run({ op: "change.undo", scope: "session", id: "tb" }));
  ok(await run({ op: "change.undo", scope: "turn" }));
  assert.equal(JSON.stringify(B("tb")), before);
  assert.equal(inlineText(B("p1").inline), "Đoạn một");
});

test("bài cũ: đặt màu phần của accordion / tab gỡ giá trị ở ô cũ, trạng thái thường và đang mở không lẫn nhau", async () => {
  const acc = { ...makeBlock("accordion", { accTitleBg: "#111111", accActiveColor: "#222222", accTitleColor: "#333333" }, [makeBlock("details", { summary: "A" }, [P("dp", "x")])]), id: "acc" };
  const tabs = { ...makeBlock("tabs", { tabsTitleBg: "#111111", tabsActiveBg: "#222222" }, []), id: "tabs" };
  const { run, B } = setup([acc, tabs]);
  await run({ op: "block.set", id: "acc", control: "parts.title.color.background", value: "#aaaaaa" });
  assert.deepEqual([B("acc").attrs.accTitleBg, B("acc").attrs.accActiveColor, B("acc").attrs.accTitleColor], [undefined, "#222222", "#333333"]);
  await run({ op: "block.set", id: "acc", control: "parts.title.active.color.text", value: "#bbbbbb" });
  assert.deepEqual([B("acc").attrs.accActiveColor, B("acc").attrs.accTitleColor], [undefined, "#333333"]);
  assert.equal((B("acc").attrs.parts as any).title.active.color.text, "#bbbbbb");
  await run({ op: "block.set", id: "tabs", control: "tabsActiveBg", value: "#cccccc" });
  assert.deepEqual([B("tabs").attrs.tabsTitleBg, B("tabs").attrs.tabsActiveBg], ["#111111", undefined]);
});

test("viền kép giữ bề dày đã đặt ở phần; chưa đặt thì dày 3px", async () => {
  const im = (id: string, parts?: object) => ({ ...makeBlock("image", { src: "/a.jpg", ...(parts ? { parts } : {}) }), id });
  const { run, B } = setup([im("a", { image: { style: { border: { width: "8px" } } } }), im("b")]);
  for (const id of ["a", "b"]) await run({ op: "block.set", id, control: "parts.image.border.style", value: "double" });
  assert.deepEqual(["a", "b"].map((id) => (B(id).attrs.parts as any).image.style.border), [{ width: "8px", style: "double" }, { style: "double", width: "3px" }]);
});

test("biểu tượng gửi bằng emoji ra đúng hình", () => {
  assert.deepEqual(["⭐", "❤️", "✅", "📞"].map(iconName), ["star", "heart", "check", "phone"].map(iconName));
  assert.ok(iconName("⭐"));
});

test("giá trị AI hay gửi: tên hiệu ứng khác, bật trống, một màu cho ô chuyển màu, khối dạng chuỗi JSON", async () => {
  const { run, B, store } = setup([{ ...P("p", "Chữ") }]);
  await run({ op: "block.set", id: "p", control: "motion.in", value: "fade-up" });
  assert.match(JSON.stringify(B("p").attrs.style), /slide-up/);
  await run({ op: "block.set", id: "p", control: "motion.loop", value: "wave" });
  assert.match(JSON.stringify(B("p").attrs.style), /float/);
  await run({ op: "block.set", id: "p", control: "motion.in", value: true });
  assert.match(JSON.stringify(B("p").attrs.style), /"fade"/);
  const g = await run({ op: "block.set", id: "p", control: "textGradient", value: "purple" });
  ok(g);
  assert.ok((B("p").attrs.style as any).color.text && !(B("p").attrs.style as any).textGradient);
  const gap = await run({ op: "block.set", id: "p", control: "gap", value: "16px" });
  assert.match(gap.results[0].reason ?? "", /margin/);
  await run({ op: "block.insert", type: "columns", after: "p", columns: [["Trái"], ['{"type":"image"}']] } as any);
  const cols = store.getState().docs.root.blocks.at(-1)!;
  assert.equal(cols.content![1].content![0].type, "image");
});

test("cột ghi tên loại khối thành đúng khối; chữ thường vẫn là đoạn văn", async () => {
  const { run, store } = setup([P("p", "Chữ")]);
  await run({ op: "block.insert", type: "columns", after: "p", columns: [["bulletList"], ["image"], ["Giới thiệu"]] } as any);
  const cols = store.getState().docs.root.blocks.at(-1)!;
  assert.deepEqual(cols.content!.map((c) => c.content![0].type), ["bulletList", "image", "paragraph"]);
});

test("recursive aliases share the block tree across tabs, table cells, accordions and lists", async () => {
  const { run, top } = setup();
  const result = await run({ op: "block.insert", type: "tabs", tabs: [{ title: "Trà", children: [
    { type: "table", children: [{ type: "tableRow", children: [{ type: "tableCell", children: [
      { type: "accordion", items: [{ title: "Có trà?", children: [{ type: "bulletList", items: [
        { children: [{ type: "paragraph", text: "Có" }, { type: "orderedList", items: ["Trà đào"] }] },
      ] }] }] },
    ] }] }] },
  ] }] });
  ok(result);
  const tab = top().at(-1)!.content![0];
  assert.equal(tab.attrs.title, "Trà");
  const details = tab.content![0].content![0].content![0].content![0].content![0];
  assert.equal(details.attrs.summary, "Có trà?");
  const nested = details.content![0].content![0].content![1];
  assert.equal(nested.type, "orderedList");
  assert.equal(inlineText(nested.content![0].content![0].inline), "Trà đào");
});

test("discarded tree fields have a path; invalid or empty content fails without insertion", async () => {
  const { run, top } = setup();
  const result = await run({ op: "block.insert", type: "group", children: [
    { type: "group", children: [{ type: "paragraph", text: "Nội dung", invented: true, attrs: { mystery: "x" } }] },
  ] });
  ok(result);
  assert.match(result.results[0].warnings!.join(" "), /group\.children\[0\]\.children\[0\].*invented.*mystery/);
  const size = top().length;
  const invalid = await run(
    { op: "block.insert", type: "tabs", columns: [["Nội dung"]] },
    { op: "block.insert", type: "tabs", children: [{ type: "paragraph", text: "Sai con" }] },
    { op: "block.insert", type: "group", text: "Nội dung", children: [] },
    { op: "block.insert", type: "group", children: [{ type: "column", text: "Sai cha" }] },
    { op: "block.insert", type: "image", children: [{ type: "paragraph", text: "Sai cha" }] },
  );
  assert.ok(invalid.results.every((receipt) => !receipt.ok));
  assert.equal(top().length, size);
});

test("inside anchors and same-run aliases use the new containers while retaining moved blocks", async () => {
  const { run, B, top, store } = setup();
  const result = await run(
    { op: "block.wrap", block: { type: "group", children: [{ type: "group", children: [{ id: "p1" }] }] }, as: "frame" },
    { op: "block.set", id: "frame", control: "color.background", value: "#eeeeee" },
    { op: "block.insert", type: "columns", inside: "frame", at: "start", widths: [30, 70], as: "row" },
    { op: "block.move", id: "img", inside: "frame", before: "row" },
  );
  ok(result);
  const frame = B(result.results[0].ids![0]);
  assert.deepEqual(frame.content!.map((child) => child.type), ["image", "columns", "group"]);
  assert.equal(frame.content![2].content![0].id, "p1");
  assert.match(JSON.stringify(frame.attrs.style), /#eeeeee/);
  assert.deepEqual(frame.content![1].content!.map((child) => child.attrs.width), [30, 70]);
  assert.ok(!top().some((child) => child.id === "img" || child.id === "p1"));
  const before = JSON.stringify(store.getState().docs.root.blocks);
  const invalid = await run({ op: "block.move", id: "img", inside: frame.id, after: "p2" });
  assert.equal(invalid.results[0].ok, false);
  assert.equal(JSON.stringify(store.getState().docs.root.blocks), before);
  assert.equal((await run({ op: "block.set", id: "frame", control: "radius", value: "8px" })).results[0].ok, false);
});

test("column controls store real percentages and compare the entire row in the picture", async () => {
  const { store, run, B } = setup([wrap("row", "columns", {}, [wrap("left", "column", {}, []), wrap("right", "column", {}, [])])]);
  ok(await run({ op: "block.set", id: "left", control: "width", value: "30%" }));
  assert.equal(B("left").attrs.width, 30);
  ok(await run({ op: "block.set", id: "row", control: "widths", value: [2, 1] }));
  assert.equal(B("left").attrs.width, 100 * (2 / 3));
  assert.equal(B("right").attrs.width, 100 * (1 / 3));
  const touched: string[][] = [];
  const result = await runAiOps({ store, registry, picture: async (ids) => { touched.push(ids); return "unchanged"; } },
    [{ op: "block.set", id: "left", control: "width", value: 45 }]);
  assert.deepEqual(touched, [["row", "left", "right"], ["row", "left", "right"]]);
  assert.equal(result.results[0].changed, false);
  assert.equal(B("left").attrs.width, 100 * (2 / 3));
  for (const control of ["style.width", "grow"]) assert.equal((await run({ op: "block.set", id: "left", control, value: 2 })).results[0].ok, false);
});

test("image display width accepts percentages and px; color values cannot replace a button label", async () => {
  const { run, B, css } = setup();
  ok(await run({ op: "block.set", id: "img", control: "width", value: "60%" }));
  assert.equal(B("img").attrs.imageWidth, "60%");
  assert.equal(B("img").attrs.width, undefined);
  ok(await run({ op: "block.set", id: "img", control: "intrinsicWidth", value: 600 }));
  ok(await run({ op: "block.set", id: "img", control: "width", value: "50%" }));
  assert.equal(B("img").attrs.width, 600);
  assert.match(controlsCss(blockControls(), "image", B("img").attrs)!.css, /width: 50%!important/);

  ok(await run({ op: "block.set", id: "img", control: "imageWidth", value: "180px" }));
  assert.equal(B("img").attrs.imageWidth, "180px");
  for (const value of ["#ffffff", "white", "trắng"]) {
    ok(await run({ op: "block.set", id: "bt", control: "color.text", value: "#000000" }));
    const paint = await run({ op: "block.set", id: "bt", control: "text", value });
    ok(paint);
    assert.match(paint.results[0].note ?? "", /color\.text.*text\.set/);
    assert.equal(B("bt").attrs.text, "Đặt bàn");
    assert.match(css("bt"), /(?:^|[;{])color:#ffffff(?:[!;}])/);
  }
  ok(await run({ op: "text.set", id: "bt", text: "white" }));
  assert.equal(B("bt").attrs.text, "white");
});

test("editor outline describes nested children, inside, named aliases and row widths", () => {
  const { store } = setup();
  const outline = aiOutline(store, registry);
  for (const token of ["children", "inside", "as:name", "widths"]) assert.ok(outline.includes(token));
});

test("layout signature distinguishes position and size changes on unpainted child boxes", () => {
  let left = 5, width = 30;
  const rect = (left: number, width: number) => ({ left, top: 0, width, height: 10 });
  const child = { getClientRects: () => [rect(left, width)], getBoundingClientRect: () => rect(left, width) };
  const root = {
    querySelectorAll: () => [child], getClientRects: () => [rect(0, 100)], getBoundingClientRect: () => rect(0, 100),
    ownerDocument: { documentElement: { getBoundingClientRect: () => rect(0, 100) } },
  } as unknown as Element;
  const original = layoutSignature(root);
  left = 10;
  assert.notEqual(layoutSignature(root), original);
  left = 5;
  width = 40;
  assert.notEqual(layoutSignature(root), original);
});

test("discarding a new wrapper returns existing children with their latest content", async () => {
  const { run, store, top, B } = setup();
  const result = await run({ op: "block.wrap", block: "group", ids: ["p1", "p2"] });
  ok(result);
  ok(await run({ op: "text.set", id: "p1", text: "Edited inside the wrapper" }));
  const wrapper = result.changes.find((change) => change.blockId === result.results[0].ids![0])!;
  assert.ok(revertChange({ store, registry }, wrapper));
  assert.deepEqual(top().slice(0, 4).map((b) => b.id), ["h", "p1", "p2", "q"]);
  assert.equal(inlineText(B("p1").inline), "Edited inside the wrapper");
});

test("tree shorthands misplaced in attrs still build the intended content and colors", async () => {
  const { run, B, top, style } = setup();
  const result = await run({ op: "block.insert", type: "columns", attrs: { widths: "30/70", children: [
    { type: "column", attrs: { children: [{ type: "heading", attrs: { text: "Menu", level: 3 } }] } },
    { type: "column", attrs: { color: { background: "xanh" }, "color.text": "#ffffff", children: [{ type: "bulletList", attrs: { items: ["Trà"] } }] } },
  ] } });
  ok(result);
  assert.deepEqual(result.results![0].warnings, undefined);
  const row = top().at(-1)!;
  const [left, right] = row.content!;
  assert.deepEqual([left.attrs.width, right.attrs.width], [30, 70]);
  assert.equal(left.content![0].attrs.level, 3);
  assert.equal(inlineText(left.content![0].inline), "Menu");
  assert.equal(inlineText(right.content![0].content![0].content![0].inline), "Trà");
  assert.equal(style(right.id).color.background, "#1e88e5");
  assert.equal(style(right.id).color.text, "#ffffff");

  ok(await run({ op: "block.set", id: row.id, attrs: { widths: "2:1" } },
    { op: "block.set", id: right.id, attrs: { color: "vàng", background: "đen" } },
    { op: "block.set", id: left.id, control: "color", value: "đỏ" }));
  assert.equal(Math.round(Number(B(left.id).attrs.width)), 67);
  assert.equal(style(right.id).color.text, "#fdd835");
  assert.equal(style(right.id).color.background, "#000000");
  assert.equal(style(left.id).color.text, "#e53935");
  ok(await run({ op: "block.set", id: row.id, control: "widths", value: "30,70" }));
  assert.equal(B(left.id).attrs.width, 30);
});

test("nested columns attach to the right column and sibling insertions report the row count", async () => {
  const { store, run, B } = setup([wrap("outer", "columns", {}, [
    wrap("left", "column", {}, [P("lp", "Trái")]), wrap("right", "column", {}, [P("rp", "Phải")]),
  ])]);
  const outline = aiOutline(store, registry);
  assert.match(outline, /right column \(cột phải của hàng outer\)/);
  const result = await runAiOps({ store, registry }, [
    { op: "block.insert", type: "columns", inside: "right", children: [
      { type: "column", children: [{ type: "button", text: "Một" }] },
      { type: "column", children: [{ type: "button", text: "Hai" }] },
    ] },
  ], { revision: "turn-2" });
  ok(result);
  assert.equal(B("outer").content!.length, 2);
  assert.equal(B("right").content!.at(-1)!.type, "columns");
  assert.equal(B("right").content!.at(-1)!.content!.length, 2);
  assert.match(result.results![0].note!, /^@insert:2:/);
  const sibling = await run({ op: "block.insert", type: "column", inside: "outer", text: "Ba" });
  ok(sibling);
  assert.match(sibling.results![0].note!, /hàng outer giờ có 3 cột/);
});

test("a failed insertion alias cannot remove an existing block with the same id", async () => {
  const { run, B } = setup();
  const result = await run(
    { op: "block.insert", type: "paragraph", text: "Mới", as: "p1" },
    { op: "block.remove", id: "p1", requiresAliases: ["p1"] },
  );
  assert.deepEqual(result.results!.map(entry => entry.ok), [false, false]);
  assert.equal(inlineText(B("p1").inline), "Đoạn một");
  ok(await run(
    { op: "block.insert", type: "paragraph", text: "Mới", as: "fresh" },
    { op: "text.set", id: "fresh", text: "Đã sửa", requiresAliases: ["fresh"] },
  ));
});

test("nested two-column insertion keeps both buttons when given three ratios", async () => {
  const { run, B } = setup([wrap("cols", "columns", {}, [
    wrap("col1", "column", {}, []), wrap("col2", "column", {}, [P("existing", "Giữ nguyên")]),
  ])]);
  const result = await run({
    op: "block.insert", type: "columns", inside: "col2", at: "end", attrs: { widths: [2, 1, 1] },
    children: [
      { type: "column", children: [{ type: "button", text: "Đặt bàn", href: "/dat-ban" }] },
      { type: "column", children: [{ type: "button", text: "Gọi ngay", href: "tel:0900" }] },
    ],
  });
  ok(result);
  const row = B("col2").content![1];
  assert.equal(row.type, "columns");
  assert.deepEqual(row.content!.map((col) => col.attrs.width), [50, 50]);
  assert.deepEqual(row.content!.map((col) => col.content![0].content![0].attrs.text), ["Đặt bàn", "Gọi ngay"]);
  assert.equal(inlineText(B("existing").inline), "Giữ nguyên");
  assert.match(result.results![0].warnings!.join(" "), /widths:.*3.*2/);

  const failed = await run({ op: "block.set", id: row.id, control: "widths", value: [2, 1, 1] });
  assert.equal(failed.results![0].code, "invalid_value");
  assert.match(failed.results![0].reason!, /widths.*2/);
  assert.deepEqual(B(row.id).content!.map((col) => col.attrs.width), [50, 50]);
});

test("heading transform retains its words and accepts Vietnamese style names", async () => {
  for (const [color, motion, expectedMotion] of [
    ["Tím", "Mờ dần", "fade"], ["TIM", "mO dAn", "fade"], ["tím", "TRUOT SANG TRAI", "slide-left"],
  ]) {
    const { run, B } = setup();
    const result = await run(
      { op: "block.transform", id: "p1", to: "heading", level: 2 },
      { op: "block.set", id: "p1", control: "color.text", value: color },
      { op: "block.set", id: "p1", control: "motion.in", value: motion },
    );
    ok(result);
    const heading = B(result.results![0].ids![0]);
    assert.equal(heading.type, "heading");
    assert.equal(heading.attrs.level, 2);
    assert.equal(inlineText(heading.inline), "Đoạn một");
    const style = normalizeStyle(heading.attrs.style);
    assert.equal(style?.color?.text, "#8e24aa");
    assert.equal(style?.motion?.in, expectedMotion);
  }
});

test("registry attributes at the top level are applied in a block tree", async () => {
  const { run, B } = setup();
  const result = await run({
    op: "block.insert", type: "columns", children: [
      { type: "column", width: "30%", children: [
        { type: "image", src: "/food.jpg", alt: "Món ăn" },
        { type: "heading", level: 3, text: "Thực đơn" },
        { type: "iconList", items: [{ text: "Trà" }, { text: "Cà phê" }] },
      ] },
      { type: "column", width: "60%", attrs: { width: "70%" }, children: [{ type: "paragraph", text: "Giới thiệu" }] },
    ],
  });
  ok(result);
  const [first, second] = B(result.results[0].ids![0]).content!;
  assert.deepEqual([first.attrs.width, second.attrs.width], [30, 70]);
  const [image, heading, list] = first.content!;
  assert.equal(image.attrs.src, "/food.jpg");
  assert.equal(image.attrs.alt, "Món ăn");
  assert.equal(heading.attrs.level, 3);
  assert.equal(inlineText(heading.inline), "Thực đơn");
  assert.equal((list.attrs.items as { text: string }[])[0].text, "Trà");
});

test("flat d3 children group with their heading and emit new row metadata without revision", async () => {
  const { run, B, store } = setup();
  const children = [
    { type: "heading", text: "Thực đơn hôm nay", level: 3 },
    { type: "bulletList", items: ["Cà phê sữa", "Trà đào"] },
    { type: "paragraph", text: "Giới thiệu quán" },
  ];
  const result = await run({ op: "block.insert", after: "h", type: "columns", widths: [3, 7], children });
  ok(result);
  const row = B(result.results[0].ids![0]);
  assert.ok(result.results[0].note?.startsWith(`@insert:2:${row.id},`));
  assert.deepEqual(row.content!.map(column => column.attrs.width), [30, 70]);
  assert.deepEqual(row.content!.map(column => column.content!.map(block => block.type)),
    [["heading", "bulletList"], ["paragraph"]]);
  assert.equal(inlineText(row.content![0].content![0].inline), "Thực đơn hôm nay");
  const before = store.getState().docs.root.blocks;
  const ambiguous = await run({
    op: "block.insert", type: "columns", widths: [3, 7],
    children: [children[2], children[2], children[2]],
  });
  assert.equal(ambiguous.results[0].code, "invalid_value");
  assert.match(ambiguous.results[0].reason!, /đúng 2 khối column/);
  assert.deepEqual(store.getState().docs.root.blocks, before);
});

test("already adjacent columns report actual order and how to reverse the move", async () => {
  const { run, B } = setup([wrap("cols", "columns", {}, [
    wrap("col1", "column", {}, [P("left", "Trái")]), wrap("col2", "column", {}, [P("right", "Phải")]),
  ])]);
  const same = await run({ op: "block.move", id: "col2", after: "col1" });
  assert.equal(same.results[0].code, "no_change");
  assert.match(same.results[0].reason!, /col1, col2.*before:col1/);
  ok(await run({ op: "block.move", id: "col2", before: "col1" }));
  assert.deepEqual(B("cols").content!.map(column => column.id), ["col2", "col1"]);
});

test("dựng cây khối bằng cách viết tự nhiên: tên khối con lạ, số cột nói lại, viền / đệm gộp trong attrs", async () => {
  const t = setup();
  ok(await t.run(
    { op: "block.insert", type: "accordion", to: "end", as: "faq", children: [{ type: "accordionItem", title: "Giờ mở cửa?", children: [{ type: "paragraph", text: "7h" }] }] },
    { op: "block.insert", type: "columns", to: "end", attrs: { columns: 2 }, children: [{ type: "column", children: [{ type: "paragraph", text: "A" }] }, { type: "column", children: [{ type: "paragraph", text: "B" }] }] },
    { op: "block.insert", widths: [30, 70], to: "end" },
    { op: "block.wrap", ids: ["p1", "p2"], type: "group", attrs: { padding: "20px", radius: "8px", border: { width: "1px", style: "solid", color: "#cccccc" }, color: { background: "#f2f2f2" } } },
  ));
  const top = t.top();
  assert.equal(top.find((b) => b.type === "accordion")!.content![0].type, "details");
  assert.deepEqual(top.filter((b) => b.type === "columns").map((b) => b.content!.length), [2, 2]);
  assert.match(t.css(top.find((b) => b.type === "group")!.id), /border/);
  assert.match(t.css(top.find((b) => b.type === "group")!.id), /padding[^;}]*20px/);
});

test("đảo cột trên điện thoại: cột đang xếp chồng nên đảo theo chiều dọc", async () => {
  const t = setup([wrap("cols", "columns", {}, [wrap("c1", "column", {}, [P("a", "A")]), wrap("c2", "column", {}, [P("b", "B")])])]);
  ok(await t.run({ op: "block.set", id: "cols", control: "columnsDirection", value: "row-reverse", device: "mobile" }));
  assert.match(JSON.stringify(t.B("cols").attrs.columnsDirection), /"mobile":"column-reverse"/);
});

test("chỉ điền chỗ trống: ô đã có dữ liệu giữ nguyên dù AI gửi lệnh ghi đè cả bảng; chữ mẫu vừa điền thì sửa tiếp được", async () => {
  const t = setup();
  const cells = () => t.B("tb").content!.map((r) => r.content!.map((c) => inlineText(c.content![0].inline ?? [])));
  const before = cells();
  const ops = before.flatMap((row, r) => row.map((_, c) => ({ op: "table.set_cell", table: "tb", row: r + 1, column: c + 1, text: `mẫu ${r}${c}`, onlyEmpty: true })));
  const session = new AiSession();
  const r = await runAiOps({ store: t.store, registry }, ops, { revision: "m1" }, session);
  assert.deepEqual(cells().map((row, i) => row.map((x, c) => before[i][c] ? x === before[i][c] : x === `mẫu ${i}${c}`)).flat().filter((x) => !x), []);
  assert.equal(r.results!.filter((x) => !x.ok).every((x) => x.code === "kept"), true);
  const [i, c] = before.flatMap((row, a) => row.flatMap((x, b) => x ? [] : [[a, b]]))[0];
  const again = { op: "table.set_cell", table: "tb", row: i + 1, column: c + 1, text: "hay hơn", onlyEmpty: true };
  ok(await runAiOps({ store: t.store, registry }, [again], { revision: "m1" }, session));
  const later = await runAiOps({ store: t.store, registry }, [{ ...again, text: "đè" }], { revision: "m2" }, session);
  assert.equal(later.results![0].ok, false);
});

test("căn giữa hàng nút gọi bằng layout.justify vẫn vào ô căn của nút; ô lạ thì kể các ô có thật", async () => {
  const t = setup();
  ok(await runAiOps({ store: t.store, registry }, [{ op: "block.insert", type: "buttons", to: "end", as: "nut", children: [{ type: "button", attrs: { text: "A" } }] }, { op: "block.set", id: "nut", control: "layout.justify", value: "center" }]));
  const row = t.store.getState().docs[Object.keys(t.store.getState().docs)[0]].blocks.at(-1)!;
  assert.equal(row.attrs?.align, "center");
  const r = await runAiOps({ store: t.store, registry }, [{ op: "block.set", id: row.id, control: "hoa van ky la", value: "x" }]);
  assert.match(r.results![0].reason!, /các ô có: .*align/);
});

test("chữ hàng tiêu đề màu trắng: nêu dòng không nêu cột = cả dòng, kể cả tiêu đề; nền đậm thì chữ tự đổi sang trắng", async () => {
  const t = setup();
  const colors = (r: number) => t.B("tb").content![r].content!.map((c) => JSON.stringify(c.content![0].inline ?? []).includes("#ffffff"));
  ok(await runAiOps({ store: t.store, registry }, [{ op: "table.mark", table: "tb", rows: [1], marks: { color: "#ffffff" } }]));
  assert.equal(colors(0).every(Boolean), true);
  assert.equal(colors(1).some(Boolean), false);
  const all = await runAiOps({ store: t.store, registry }, [{ op: "table.mark", table: "tb", marks: { color: "red" } }]);
  assert.equal(all.results![0].ok, true); // không nêu dòng / cột = cả bảng, như table.paint
  assert.equal(colors(0).some(Boolean), false);
  ok(await runAiOps({ store: t.store, registry }, [{ op: "table.paint", table: "tb", rows: [1], background: "#1a597b" }]));
  assert.equal(t.B("tb").content![0].content!.every((c) => (c.attrs.style as any).color.text === "#ffffff"), true);
});

test("đặt cỡ chữ đúng bằng cỡ trang đang hiện: vẫn làm được, không vỡ", async () => {
  const t = setup([P("a", "A")]);
  const el = { ownerDocument: { defaultView: { getComputedStyle: () => ({ getPropertyValue: () => "16px" }) }, documentElement: {}, styleSheets: [] }, style: {}, getAttribute: () => null, closest: () => null, matches: () => false, querySelectorAll: () => [] } as any;
  // giống EditorUi: blockEl cần `this`
  const ui = { canvas: el, blockEl(this: any) { return this.canvas; } };
  const r = await runAiOps({ store: t.store, registry, ui, picture: async () => "không đổi" }, [{ op: "block.set", id: "a", control: "fontSize", value: "16px" }], { fx: false });
  assert.equal(r.results![0].ok, true, r.results![0].reason);
});

// Replay 2026-12-23: bảng gửi kèm đủ chữ mà trình soạn chèn bảng trống một cột
const shown = (b: BNode): string => b.type === "table" || b.type === "tableRow" ? (b.content ?? []).map(shown).join(b.type === "table" ? " / " : " | ") : inlineText(b.inline ?? []) + (b.content ?? []).map(shown).join("");
test("a table keeps every cell whichever way its rows are written", async () => {
  const want = "Tên | Giá / Trà | 30 / Sữa | 40";
  const row = (a: string, b: string) => [a, b];
  const shapes: Record<string, unknown>[] = [
    { rows: [row("Tên", "Giá"), row("Trà", "30"), row("Sữa", "40")] },
    { children: [{ cells: row("Tên", "Giá") }, { cells: row("Trà", "30") }, { cells: row("Sữa", "40") }] },
    { rows: [{ cells: row("Tên", "Giá") }, { cells: row("Trà", "30") }, { cells: row("Sữa", "40") }] },
    { children: [{ type: "tableRow", children: [{ cells: row("Tên", "Giá") }] }, { type: "tableRow", children: [{ cells: row("Trà", "30") }] }, { type: "tableRow", children: [{ cells: row("Sữa", "40") }] }] },
    { children: [{ type: "tableRow", children: row("Tên", "Giá") }, { type: "tableRow", children: row("Trà", "30") }, { type: "tableRow", children: row("Sữa", "40") }] },
    { children: [row("Tên", "Giá"), row("Trà", "30"), row("Sữa", "40")] },
    { children: [{ type: "tableHead", children: [{ cells: row("Tên", "Giá") }] }, { type: "tableBody", children: [{ cells: row("Trà", "30") }, { cells: row("Sữa", "40") }] }] },
    { columns: ["Tên", "Giá"], rows: [{ "Tên": "Trà", "Giá": 30 }, { "Giá": 40, "Tên": "Sữa" }] },
    { children: [], rows: [row("Tên", "Giá"), row("Trà", "30"), row("Sữa", "40")] },
    { rows: [{ cells: [{ text: "Tên" }, { text: "Giá" }] }, { cells: [{ text: "Trà" }, { text: "30" }] }, { cells: [{ text: "Sữa" }, { text: "40" }] }] },
    { data: [row("Tên", "Giá"), row("Trà", "30"), row("Sữa", "40")] },
  ];
  for (const shape of shapes) {
    const { run, B } = setup();
    const r = await run({ op: "block.insert", type: "table", ...shape });
    ok(r);
    const table = B(r.results[0].ids![0]);
    assert.equal(shown(table), want, JSON.stringify(shape));
    assert.ok(table.content![0].content!.every((c) => c.type === "tableHeader"), JSON.stringify(shape));
  }
});

test("text that has no place stops the command instead of vanishing; an unknown child list is the content", async () => {
  const { run, B, top } = setup();
  const size = top().length;
  const lost = await run(
    { op: "block.insert", type: "paragraph", text: "Một", lines: ["Hai", "Ba"] },
    { op: "block.insert", type: "bulletList", items: ["A"], content: "Chữ mở đầu" },
  );
  assert.ok(lost.results.every((x) => !x.ok), JSON.stringify(lost.results));
  assert.equal(top().length, size);
  const kept = await run(
    { op: "block.insert", type: "group", blocks: [{ type: "paragraph", text: "Trong nhóm" }] },
    { op: "block.insert", type: "bulletList", children: ["A", "B"] },
    { op: "block.insert", type: "accordion", questions: [{ title: "Mở cửa mấy giờ?", text: "8 giờ" }] },
  );
  ok(kept);
  assert.equal(shown(B(kept.results[0].ids![0])), "Trong nhóm");
  assert.equal(B(kept.results[1].ids![0]).content!.length, 2);
  assert.match(shown(B(kept.results[2].ids![0])), /8 giờ/);
});

test("block.content replaces everything in a container and leaves no sample text", async () => {
  const { run, B, store } = setup([wrap("cs", "columns", {}, [
    wrap("cl", "column", {}, [P("s1", "Chữ mẫu trái")]), wrap("cr", "column", {}, [P("s2", "Chữ mẫu phải"), P("s3", "Giữ đoạn này")]),
  ])]);
  const r = await run(
    { op: "block.content", id: "cl", children: [{ type: "image" }] },
    { op: "block.content", id: "cr", children: [{ type: "bulletList", items: ["Trà", "Sữa"] }, { id: "s3" }] },
  );
  ok(r);
  assert.deepEqual(B("cl").content!.map((b) => b.type), ["image"]);
  assert.deepEqual(B("cr").content!.map((b) => b.type), ["bulletList", "paragraph"]);
  assert.equal(B("cr").content![1].id, "s3");
  assert.equal(store.block("s1"), null);
  ok(await run({ op: "block.content", id: "cl", type: "bulletList", items: ["Một"] }));
  assert.deepEqual(B("cl").content!.map((b) => b.type), ["bulletList"]);
  ok(await run({ op: "block.content", id: "cl", text: "Một đoạn" }));
  assert.equal(shown(B("cl")), "Một đoạn");
  const bad = await run({ op: "block.content", id: "cr", children: [{ type: "column", text: "sai" }] }, { op: "block.content", id: "p1", children: [{ type: "image" }] }, { op: "block.content", id: "cr" });
  assert.ok(bad.results.every((x) => !x.ok));
  assert.deepEqual(B("cr").content!.map((b) => b.type), ["bulletList", "paragraph"]);
});

test("only blocks the AI added and nobody retyped count as AI-written", async () => {
  const { run, store } = setup();
  const r = await run({ op: "block.insert", type: "group", children: [{ type: "paragraph", text: "Mẫu một" }, { type: "paragraph", text: "Mẫu hai" }] }, { op: "text.set", id: "p1", text: "AI viết lại đoạn của chủ bài" });
  ok(r);
  const group = store.block(r.results[0].ids![0])!, [a, b] = group.content!;
  let mine = aiWritten(store);
  assert.ok([group.id, a.id, b.id].every((id) => mine.has(id)));
  assert.ok(!mine.has("p1") && !mine.has("p2"));
  store.commit(store.activeDocId, store.getState().docs[store.activeDocId].blocks.map((x) => x.id !== group.id ? x : { ...x, content: x.content!.map((c) => c.id === b.id ? { ...c, inline: [{ type: "text", text: "Tôi tự gõ" }] } : c) }), { structural: false, select: undefined } as never);
  mine = aiWritten(store);
  assert.ok(mine.has(a.id) && !mine.has(b.id));
});

test("the reason quoted with a command is not reported as an unused setting", async () => {
  const { run } = setup();
  const r = await run({ op: "block.insert", type: "columns", children: [{ type: "column", children: ["A"] }, { type: "column", children: ["B"] }], because: "tạo 2 cột" });
  const holder = r.results[0].ids![0];
  const next = await run({ op: "block.content", id: r.results[0].ids!.length > 1 ? r.results[0].ids![1] : holder, children: [{ type: "image" }], because: "Cột trái là ảnh" });
  for (const x of [r, next]) assert.deepEqual(x.results[0].warnings ?? [], []);
});

test("a new table with only its header row is reported, a table with rows is not", async () => {
  const { run } = setup();
  const one = await run({ op: "block.insert", type: "table", rows: [["Hạng mục", "Nội dung"]] });
  assert.match(one.results[0].warnings?.join() ?? "", /chỉ có hàng tiêu đề/);
  const two = await run({ op: "block.insert", type: "table", rows: [["Hạng mục", "Nội dung"], ["a", "b"]] });
  assert.deepEqual(two.results[0].warnings ?? [], []);
});

test("columns put inside a column become one nested row", async () => {
  const cols = () => wrap("cols", "columns", {}, [wrap("col1", "column", {}, [P("l", "Sáng")]), wrap("col2", "column", {}, [P("r", "Tối")])]);
  const { run, store } = setup([cols()]);
  const add = (text: string) => ({ op: "block.insert", type: "column", inside: "col2", at: "end", children: [{ type: "button", text }] });
  ok(await run(add("Đặt bàn"), add("Gọi ngay")));
  const right = store.block("col2")!;
  assert.deepEqual(right.content!.map((x) => x.type), ["paragraph", "columns"]);
  assert.deepEqual(right.content![1].content!.map((x) => x.content!.map((y) => y.type)), [["buttons"], ["buttons"]]);
  assert.equal(store.block("cols")!.content!.length, 2);
});

test("ungrouping a column row keeps every block, in order, and can be undone", async () => {
  const { run, store } = setup([wrap("cols", "columns", {}, [wrap("col1", "column", {}, [P("l", "Sáng"), P("l2", "Trưa")]), wrap("col2", "column", {}, [P("r", "Tối")])])]);
  const ids = () => store.getState().docs[store.activeDocId].blocks.map((x) => x.id), before = ids();
  const done = await run({ op: "block.unwrap", id: "cols" });
  ok(done);
  assert.deepEqual(ids().slice(-3), ["l", "l2", "r"]);
  assert.ok(revertChange({ store, registry }, done.changes[0]));
  assert.deepEqual(ids(), before);
  assert.deepEqual(store.block("cols")!.content!.map((x) => x.content!.map((y) => y.id)), [["l", "l2"], ["r"]]);
});

test("a single colour sent to the text gradient becomes the plain text colour", async () => {
  const { run, store } = setup();
  ok(await run({ op: "block.set", id: "q", control: "textGradient", value: "xanh vàng" }));
  ok(await run({ op: "block.set", id: "q", control: "textGradient", value: "#8e44ad" }));
  const style = store.block("q")!.attrs.style as any;
  assert.equal(style.textGradient, undefined);
  assert.equal(style.color.text, "#8e44ad");
});

test("wrapping works when the wrapper is written inside children, with or without ids", async () => {
  const box = { type: "group", attrs: { padding: "16px" }, children: [{ id: "p1" }, { id: "p2" }] };
  for (const cmd of [{ ids: ["p1", "p2"], children: box }, { children: [box] }, { ids: ["p1", "p2"], block: box }]) {
    const { run, store } = setup();
    ok(await run({ op: "block.wrap", ...cmd }));
    const group = store.getState().docs[store.activeDocId].blocks.find((x) => x.type === "group")!;
    assert.deepEqual(group.content!.map((x) => x.id), ["p1", "p2"]);
  }
});

test("colours sent to the text control never replace the words", async () => {
  const { run, B } = setup();
  const r = await run({ op: "block.set", id: "bt", control: "text", value: "#1a597b #e53935" });
  assert.equal(B("bt").attrs.text, "Đặt bàn");
  assert.match(r.results[0].reason ?? "", /không phải màu/); // nút không có chữ chuyển màu: báo lý do, không ghi đè chữ
});

test("a question list keeps its questions as the titles, however they are written", async () => {
  const forms = [
    { type: "details", text: "Mấy giờ mở?", children: [{ type: "paragraph", text: "7h" }, { type: "bulletList", children: [{ type: "listItem", text: "Wifi" }] }] },
    { type: "details", text: "## Mấy giờ mở?", children: [{ type: "paragraph", text: "7h" }] },
    { type: "details", children: [{ type: "heading", level: 3, text: "Mấy giờ mở?" }, { type: "paragraph", text: "7h" }] },
  ];
  for (const child of forms) {
    const { run, store } = setup();
    ok(await run({ op: "block.insert", type: "accordion", to: "end", children: [child] }));
    const d = JSON.stringify(store.getState().docs[store.activeDocId].blocks.at(-1));
    assert.match(d, /"summary":"Mấy giờ mở\?"/, JSON.stringify(child));
    assert.equal(d.split("Mấy giờ mở").length, 2);
  }
});

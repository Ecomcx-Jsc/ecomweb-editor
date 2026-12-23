import assert from "node:assert/strict";
import { test } from "node:test";
import { makeBlock, type BNode } from "../src/v2/core/model";
import { EditorStore } from "../src/v2/core/store";
import { contractRegistry } from "../src/v2/ai/contract";
import { aiOutline } from "../src/v2/ai/outline";
import { runAiOps } from "../src/v2/ai/run-ops";

// Plan 88: quy tắc chung rút ra từ 36 ca trượt của Hermes lần 2. Mỗi bài kiểm một quy tắc, không kiểm một câu nói.
const P = (id: string, text: string): BNode => ({ ...makeBlock("paragraph", {}, text), id });
const cell = (id: string, header: boolean, text: string): BNode => ({ ...makeBlock(header ? "tableHeader" : "tableCell", {}, [P(`${id}p`, text)]), id });
const item = (id: string, text: string, sub?: BNode): BNode => ({ ...makeBlock("listItem", {}, [P(`${id}p`, text), ...(sub ? [sub] : [])]), id });
function setup() {
  const linked = P("p", "");
  linked.inline = [{ type: "text", text: "Mời bạn " }, { type: "text", text: "đặt bàn", marks: [{ type: "link", attrs: { href: "/dat-ban" } }] }, { type: "text", text: ", món bí nướng hết hàng." }] as BNode["inline"];
  const table = { ...makeBlock("table", {}, [["Món", "Giá"], ["Cà phê", "35.000 ₫"], ["Soup", "60.000 ₫"], ["Combo", "120.000 ₫"]].map((r, y) => ({ ...makeBlock("tableRow", {}, r.map((x, c) => cell(`c${y}${c}`, y === 0, x))), id: `r${y}` }))), id: "tb" };
  const store = new EditorStore({ blocks: [linked, table,
    { ...makeBlock("bulletList", {}, [item("top", "Topping", { ...makeBlock("bulletList", {}, [item("tc", "Trân châu"), item("th", "Thạch")]), id: "sub" })]), id: "l" },
    { ...makeBlock("buttons", {}, [{ ...makeBlock("button", { text: "Đặt bàn", href: "/dat-ban" }), id: "bt" }]), id: "bs" },
    { ...P("lk", "Ghi chú"), attrs: { lock: { move: true, remove: true } } },
    { ...makeBlock("group", { templateLock: "all" }, [P("g1", "Trong nhóm")]), id: "g" },
    P("end", "Hết")] });
  const registry = contractRegistry();
  const run = async (...ops: unknown[]) => (await runAiOps({ store, registry }, ops)).results!;
  const text = (id: string) => (store.block(id)!.inline ?? []).map((x) => x.text ?? "").join("");
  const mark = (id: string, words: string) => (store.block(id)!.inline ?? []).filter((x) => x.text?.includes(words)).flatMap((x) => (x.marks ?? []).map((m: any) => m.type));
  const bg = (id: string) => ((store.block(id)!.attrs.style as any)?.color?.background ?? (store.block(id)!.attrs.style as any)?.background?.color) as unknown;
  return { store, run, text, mark, bg };
}

test("E1: chữ thay vào hiểu cùng cách viết với text.set, định dạng quanh đó còn", async () => {
  const t = setup();
  const [r] = await t.run({ op: "text.replace", id: "p", find: "hết hàng", with: "~~hết hàng~~" });
  assert.equal(r.ok, true, r.reason);
  assert.equal(t.text("p"), "Mời bạn đặt bàn, món bí nướng hết hàng.");
  assert.deepEqual(t.mark("p", "hết hàng"), ["strike"]);
  await t.run({ op: "text.replace", id: "p", find: "đặt bàn", with: "**đặt bàn ngay**" });
  assert.deepEqual(t.mark("p", "đặt bàn ngay").sort(), ["bold", "link"]);
});

test("E2: ký hiệu đứng lẻ là chữ thường", async () => {
  const t = setup();
  for (const words of ["2*3 = 6", "a_b", "* mục", "5 ~ 6"]) {
    await t.run({ op: "text.set", id: "end", text: "Hết" });
    await t.run({ op: "text.replace", id: "end", find: "Hết", with: words });
    assert.equal(t.text("end"), words);
  }
});

test("E3: thay bằng chính chữ cũ: lý do chỉ cách đổi định dạng và link", async () => {
  const t = setup();
  const [r] = await t.run({ op: "text.replace", id: "p", find: "đặt bàn", with: "đặt bàn" });
  assert.equal(r.ok, false);
  assert.match(r.reason!, /mark\.apply/);
  assert.match(r.reason!, /link/);
});

test("E4: mở khoá là một lệnh, dù khối khoá kiểu nào", async () => {
  const t = setup();
  const done = await t.run({ op: "block.lock", id: "lk", unlock: true }, { op: "block.lock", id: "g", unlock: true });
  assert.deepEqual(done.map((r) => r.ok), [true, true], JSON.stringify(done));
  assert.equal(t.store.block("lk")!.attrs.lock, undefined);
  assert.equal(t.store.block("g")!.attrs.templateLock, undefined);
  const [again] = await t.run({ op: "block.lock", id: "lk", unlock: true });
  assert.match(again.reason!, /không khoá/);
  const locked = setup();
  const [same] = await locked.run({ op: "block.lock", id: "lk", move: true, remove: true });
  assert.match(same.reason!, /unlock/);
});

test("E8: sao chép tới chỗ được nói, bản gốc ở nguyên", async () => {
  const t = setup();
  const [r] = await t.run({ op: "block.duplicate", id: "bs", to: "end" });
  assert.equal(r.ok, true, r.reason);
  const top = t.store.getState().docs.root.blocks;
  assert.equal(top.at(-1)!.type, "buttons");
  assert.notEqual(top.at(-1)!.id, "bs");
  assert.equal(top.findIndex((b) => b.id === "bs"), 3);
  await t.run({ op: "block.duplicate", id: "end", before: "p" });
  assert.equal(t.store.getState().docs.root.blocks[0].type, "paragraph");
  assert.equal(t.text(t.store.getState().docs.root.blocks[0].id), "Hết");
});

test("E9 E10: tô nền trỏ ô như tô chữ: theo cột là ô dữ liệu, có điều kiện số", async () => {
  const t = setup();
  const [r] = await t.run({ op: "table.paint", table: "tb", columns: ["Giá"], rules: [{ op: "gte", value: 60000, background: "#43a047" }, { op: "lt", value: 60000, background: "#eeeeee" }] });
  assert.equal(r.ok, true, r.reason);
  assert.deepEqual(["c01", "c11", "c21", "c31", "c10"].map(t.bg), [undefined, "#eeeeee", "#43a047", "#43a047", undefined]);
  const [none] = await t.run({ op: "table.paint", table: "tb", columns: ["Giá"], rules: [{ op: "gt", value: 900000, background: "red" }] });
  assert.equal(none.ok, false);
  assert.match(none.reason!, /120\.000/);
  const u = setup();
  await u.run({ op: "table.paint", table: "tb", columns: ["Món"], background: "#e6f2f8" });
  assert.deepEqual(["c00", "c10", "c30"].map(u.bg), [undefined, "#e6f2f8", "#e6f2f8"]);
  await u.run({ op: "table.paint", table: "tb", columns: ["Món"], header: true, background: "#fde2e2" });
  assert.deepEqual(["c00", "c10"].map(u.bg), ["#fde2e2", "#fde2e2"]);
});

test("E11 E12: thêm thẳng vào dưới một mục; không thụt được thì nói mục đang là con của ai", async () => {
  const t = setup();
  const done = await t.run({ op: "list.add_item", list: "l", under: "Topping", text: "Pudding" }, { op: "list.add_item", list: "l", under: "Pudding", text: "Trân châu đường đen" });
  assert.deepEqual(done.map((r) => r.ok), [true, true], JSON.stringify(done));
  const tree = (b: BNode): unknown => (b.content ?? []).map((x) => [t.text(x.content![0].id), ...(x.content!.slice(1).map(tree))]);
  assert.deepEqual(tree(t.store.block("l")!), [["Topping", [["Trân châu"], ["Thạch"], ["Pudding", [["Trân châu đường đen"]]]]]]);
  const [r] = await t.run({ op: "list.indent", list: "l", item: "Trân châu" });
  assert.equal(r.ok, false);
  assert.match(r.reason!, /Topping/);
});

test("E13: rộng tối đa và căn giữa khối đặt được trên đoạn văn", async () => {
  const t = setup();
  const done = await t.run({ op: "block.set", id: "end", control: "maxWidth", value: "720px" }, { op: "block.set", id: "end", control: "margin", value: "0 auto" });
  assert.deepEqual(done.map((r) => r.ok), [true, true], JSON.stringify(done));
  assert.equal(t.store.block("end")!.attrs.textMaxWidth, "720px");
  assert.deepEqual((t.store.block("end")!.attrs.style as any).margin, { top: "0", right: "auto", bottom: "0", left: "auto" });
});

test("khối được nhắc: AI thấy đủ chữ và chỗ có link, định dạng", () => {
  const long = "Khách đặt bàn trực tiếp tại quầy hoặc gọi điện cho quán trước ít nhất một giờ, hoặc qua ";
  const store = new EditorStore({ blocks: [{ ...makeBlock("paragraph"), id: "p", inline: [{ type: "text", text: long }, { type: "text", text: "trang đặt bàn", marks: [{ type: "link", attrs: { href: "/dat-ban" } }] }] }] });
  const sent = aiOutline(store, contractRegistry(), { lang: "vi", message: "bỏ link chỗ 'đặt bàn' đi" });
  assert.ok(sent.includes("[trang đặt bàn](/dat-ban)"), sent);
});

test("nút được chép hay chuyển ra cấp trang thì mang theo khung nút; nút gốc còn nguyên", async () => {
  const button = (id: string, text: string) => ({ ...makeBlock("button", { text, href: `/${id}` }), id });
  const store = new EditorStore({ blocks: [{ ...makeBlock("buttons", {}, [button("a", "Đặt bàn"), button("b", "Gọi món")]), id: "bs" }, P("p", "Cuối bài")] });
  const run = (ops: unknown[]) => runAiOps({ store, registry: contractRegistry() }, ops);
  assert.equal((await run([{ op: "block.duplicate", id: "a", to: "end" }])).applied, 1);
  const blocks = () => store.getState().docs.root.blocks;
  assert.deepEqual(blocks().map((b) => b.type), ["buttons", "paragraph", "buttons"]);
  assert.deepEqual(blocks()[0].content!.map((b) => b.attrs.text), ["Đặt bàn", "Gọi món"]);
  assert.deepEqual(blocks()[2].content!.map((b) => b.attrs.text), ["Đặt bàn"]);
  await run([{ op: "block.move", id: blocks()[2].content![0].id, to: "start" }]);
  assert.deepEqual(blocks().map((b) => b.type), ["buttons", "buttons", "paragraph"]);
});

test("sửa mô tả ảnh nằm trong câu: không chèn thêm bản thứ hai; chữ có màu riêng thì AI thấy", async () => {
  const p = { ...makeBlock("paragraph"), id: "p", inline: [{ type: "inlineImage", attrs: { src: "/media/menu.jpg", alt: "Cũ" } }, { type: "text", text: "Giá sốc", marks: [{ type: "textStyle", attrs: { color: "#e53935" } }] }] } as BNode;
  const store = new EditorStore({ blocks: [p] });
  await runAiOps({ store, registry: contractRegistry() }, [{ op: "text.image", id: "p", at: 0, attrs: { src: "/media/menu.jpg", alt: "Menu" } }]);
  const images = store.block("p")!.inline!.filter((n) => n.type === "inlineImage");
  assert.deepEqual(images.map((n) => n.attrs!.alt), ["Menu"]);
  assert.match(aiOutline(store, contractRegistry(), { selection: ["p"] }), /"Giá sốc" color=#e53935/);
});

test("khoá, đặt tên, đổi loại khối: cách gọi khác vẫn hiểu, id giữ nguyên", async () => {
  const p = { ...makeBlock("paragraph"), id: "p", inline: [{ type: "text", text: "Nháp" }] } as BNode;
  const store = new EditorStore({ blocks: [p] });
  const run = (op: object) => runAiOps({ store, registry: contractRegistry() }, [op as never]);
  await run({ op: "block.lock", id: "p", move: true, remove: true, inner: true });
  assert.deepEqual(store.block("p")!.attrs.lock, { move: true, remove: true });
  await run({ op: "block.lock", id: "p", unlock: true });
  assert.deepEqual((await run({ op: "block.set", id: "p", control: "customName", value: "Ghi chú" })).results.filter((r) => !r.ok), []);
  assert.equal(store.block("p")!.attrs.customName, "Ghi chú");
  await run({ op: "block.transform", id: "p", to: "heading", level: 2 });
  await run({ op: "block.transform", id: "p", to: "heading", level: 3 });
  assert.equal(store.block("p")?.type, "heading");
  assert.equal(store.block("p")!.attrs.level, 3);
});

test("thêm mục kèm mục con trong một lệnh; báo rõ nằm trong mục nào", async () => {
  const store = new EditorStore({ blocks: [] });
  const run = (op: object) => runAiOps({ store, registry: contractRegistry() }, [op as never]);
  const [made] = (await run({ op: "block.insert", type: "bulletList", children: [{ type: "listItem", children: [{ type: "paragraph", text: "Topping" }, { type: "bulletList", children: [{ type: "listItem", children: [{ type: "paragraph", text: "Thạch" }] }] }] }] })).results;
  const list = store.getState().docs[store.activeDocId].blocks.find((b) => b.type === "bulletList")!;
  assert.ok(made.ok, made.reason);
  const [r] = (await run({ op: "list.add_item", list: list.id, under: "Topping", items: [{ text: "Pudding", children: ["Trân châu"] }] })).results;
  assert.match(String(r.note), /trong “Topping”: Pudding \(con: Trân châu\)/);
  const pudding = store.block(list.id)!.content![0].content![1].content![1];
  assert.equal(pudding.content![1].content![0].content![0].inline![0].text, "Trân châu");
});

test("nền nút gọi ngược tên vẫn đúng ô; phần chữ tô sáng không có thì nói rõ; chèn chỉ có children", async () => {
  const buttons = { ...makeBlock("buttons"), id: "bs", content: [{ ...makeBlock("button", { text: "Đặt bàn" }), id: "b" }] } as BNode;
  const h = { ...makeBlock("heading"), id: "h", inline: [{ type: "text", text: "Menu" }] } as BNode;
  const store = new EditorStore({ blocks: [h, buttons] });
  const run = async (op: object) => (await runAiOps({ store, registry: contractRegistry() }, [op as never])).results[0];
  assert.ok((await run({ op: "block.set", id: "b", control: "background.color", value: "#c05000", state: "hover" })).ok);
  assert.match(JSON.stringify(store.block("b")!.attrs), /#c05000/);
  const part = await run({ op: "block.set", id: "h", control: "parts.highlight.fontSize", value: "32px" });
  assert.equal(part.ok, false);
  assert.match(String(part.reason), /fontSize/);
  assert.ok((await run({ op: "block.insert", after: "h", children: [{ type: "paragraph", text: "Mới" }] })).ok);
  assert.equal(store.getState().docs[store.activeDocId].blocks[1].type, "paragraph");
});

test("rê chuột vào phần của khối không đổi màu lúc thường; hai lệnh màu khác ô không báo đè nhau", async () => {
  const buttons = { ...makeBlock("buttons"), id: "bs", content: [{ ...makeBlock("button", { text: "Đặt bàn", href: "/dat-ban" }), id: "b" }] } as BNode;
  const store = new EditorStore({ blocks: [buttons] });
  const ctx = { store, registry: contractRegistry() };
  const { results } = await runAiOps(ctx, [
    { op: "block.set", id: "bs", control: "align", value: "center" },
    { op: "block.set", id: "b", control: "color.background", value: "accent" },
    { op: "block.set", id: "b", control: "text", value: "white" },
  ] as never[]);
  assert.deepEqual(results.map((r) => r.reason ?? "ok"), ["ok", "ok", "ok"]);
  const calm = JSON.stringify(store.block("b")!.attrs);
  const [r] = (await runAiOps(ctx, [{ op: "block.set", id: "b", control: "parts.button.color.text", value: "#f5a623", state: "hover" } as never])).results;
  assert.ok(r.ok, r.reason);
  const attrs = store.block("b")!.attrs as Record<string, unknown>;
  assert.match(JSON.stringify(Object.entries(attrs).filter(([k]) => /hover/i.test(k)).concat([["parts", attrs.parts]] as never)), /hover.*#f5a623/);
  assert.notEqual(attrs.buttonColor, "#f5a623");
  assert.notEqual(calm, JSON.stringify(attrs));
});

test("chỉ đúng một ô thì chỉ ô đó đổi; cách chỉ chỗ lạ không được hiểu là cả bảng", async () => {
  const cell = (text: string) => ({ ...makeBlock("tableCell"), content: [{ ...makeBlock("paragraph"), inline: [{ type: "text", text }] }] });
  const t = { ...makeBlock("table"), id: "t", content: [["A", "B"], ["C", "D"]].map((r) => ({ ...makeBlock("tableRow"), content: r.map(cell) })) } as BNode;
  const store = new EditorStore({ blocks: [t] });
  const run = async (op: object) => (await runAiOps({ store, registry: contractRegistry() }, [op as never])).results[0];
  assert.ok((await run({ op: "table.mark", table: "t", cells: [{ row: 2, column: 1 }], marks: { bold: true } })).ok);
  assert.equal(JSON.stringify(store.block("t")).split('"bold"').length - 1, 1);
  assert.ok((await run({ op: "table.paint", table: "t", cells: [{ row: 1, column: 2 }], background: "#ffeeaa" })).ok);
  assert.equal(JSON.stringify(store.block("t")).split("#ffeeaa").length - 1, 1);
  assert.equal((await run({ op: "table.mark", table: "t", where: "D", marks: { italic: true } })).ok, false);
});

test("thêm mục: phiếu nói rõ đứng cạnh mục nào", async () => {
  const t = setup();
  const [last] = await t.run({ op: "list.add_item", list: "sub", text: "Pudding" });
  assert.match(last.note!, /cuối danh sách, sau “Thạch”/);
  const [first] = await t.run({ op: "list.add_item", list: "sub", after: 0, text: "Kem" });
  assert.match(first.note!, /ĐẦU danh sách, trước “Trân châu”/);
  const [mid] = await t.run({ op: "list.add_item", list: "sub", after: 1, text: "Rau câu" });
  assert.match(mid.note!, /giữa “Kem” và “Trân châu”/);
});

test("đưa một cột ra ngoài khối cột: chữ và định dạng còn nguyên, không phải chép lại", async () => {
  const rich = P("cp", ""); rich.inline = [{ type: "text", text: "view sông", marks: [{ type: "bold" }] }];
  const store = new EditorStore({ blocks: [{ ...makeBlock("columns", {}, [
    { ...makeBlock("column", {}, [P("lp", "Ảnh")]), id: "cl" }, { ...makeBlock("column", {}, [rich]), id: "cr" }]), id: "cs" }, P("z", "Hết")] });
  const [r] = (await runAiOps({ store, registry: contractRegistry() }, [{ op: "block.move", id: "cr", after: "cs" }])).results!;
  assert.equal(r.ok, true, r.reason);
  assert.deepEqual(store.block("cp")!.inline, rich.inline);
});

test("vị trí nói kiểu to:before + id khối đích là đúng chỗ đó, không rơi xuống cuối bài", async () => {
  for (const at of [{ to: "before", anchor: "end" }, { to: "before", target: "end" }, { position: "before", anchor: "end" }]) {
    const t = setup();
    const [r] = await t.run({ op: "block.insert", type: "heading", text: "Khách nói gì", ...at });
    assert.equal(r.ok, true, r.reason);
    const list = t.store.getState().docs[t.store.activeDocId].blocks;
    assert.equal(list[list.length - 2].id, r.ids![0]);
    assert.match(r.note!, /ngay trước end/);
  }
  const t = setup();
  const [r] = await t.run({ op: "block.insert", type: "paragraph", text: "x", to: "before" });
  assert.equal(r.ok, false);
});

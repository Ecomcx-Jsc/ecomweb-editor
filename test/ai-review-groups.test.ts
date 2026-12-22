import assert from "node:assert/strict";
import { test } from "node:test";
import { registerCoreBlocks } from "../src/v2/blocks";
import { findBlock } from "../src/v2/core/ops";
import { inlineText, makeBlock, type BNode } from "../src/v2/core/model";
import { BlockTypeRegistry } from "../src/v2/core/registry";
import { EditorStore } from "../src/v2/core/store";
import { labelsV2 } from "../src/v2/labels";
import { reviewGroups, revertItem } from "../src/v2/ai/groups";
import { aiOutline } from "../src/v2/ai/outline";
import { AiSession, runAiOps } from "../src/v2/ai/run-ops";
import { aiControls } from "../src/v2/ai/commands";
import { readable } from "../src/v2/ai/describe";

const registry = new BlockTypeRegistry();
registerCoreBlocks(registry, labelsV2("vi"));
const P = (id: string, text: string) => ({ ...makeBlock("paragraph", {}, text), id });
const box = (id: string, type: string, content: BNode[]): BNode => ({ ...makeBlock(type, {}), id, content });
const table = () => box("tb", "table", [["Món", "Giá"], ["Phở bò", "65.000 ₫"], ["Bún chả", "55.000 ₫"]].map((row, r) =>
  box(`r${r}`, "tableRow", row.map((text, c) => box(`c${r}${c}`, r ? "tableCell" : "tableHeader", [P(`p${r}${c}`, text)])))));

function setup(blocks: BNode[]) {
  const store = new EditorStore({ kind: "post", blocks });
  const session = new AiSession(), ctx = { store, registry, lang: "vi" };
  const root = () => store.getState().docs[store.getState().rootId].blocks;
  const run = async (revision: string, ...ops: unknown[]) => {
    const r = await runAiOps({ store, registry }, ops, { revision }, session);
    assert.deepEqual(r.results!.filter((x) => !x.ok).map((x) => x.reason), []);
  };
  return { store, session, ctx, root, run, groups: () => reviewGroups(ctx, session), B: (id: string) => findBlock(root(), id)!.block };
}

test("cột Giá là MỘT dòng, sáng đúng các ô cột Giá; trả lại dòng đó giữ các thay đổi khác", async () => {
  const t = setup([table()]);
  await t.run("m1", { op: "table.mark", table: "tb", column: "Giá", marks: { textAlign: "right" } }, { op: "table.paint", table: "tb", rows: [1], background: "#1a597b" });
  const [g, ...rest] = t.groups();
  assert.equal(rest.length, 0);
  const price = g.items.find((x) => x.label === "Căn chữ")!;
  assert.deepEqual([price.place, price.before, price.after, price.whole], ["Cột Giá", "—", "Phải", true]);
  assert.deepEqual(price.spots, ["c01", "c11", "c21"]);
  assert.deepEqual(price.blockIds, ["p01", "p11", "p21"]);
  assert.ok(g.items.some((x) => x.place === "Hàng tiêu đề" && x.key === "color.background"));
  t.store.commit("root", revertItem(t.root(), price)!);
  assert.equal((t.B("p11").attrs.style as any)?.textAlign, undefined);
  assert.equal((t.B("c00").attrs.style as any).color.background, "#1a597b");
  assert.equal(t.groups()[0].items.some((x) => x.label === "Căn chữ"), false);
});

test("nhiều đoạn đổi giống nhau gộp một dòng; nhiều lần chat chỉ so lúc đầu với bây giờ", async () => {
  const ids = Array.from({ length: 24 }, (_, i) => `d${i}`);
  const t = setup([...ids.map((id) => P(id, `Đoạn ${id}`)), table()]);
  await t.run("m1", ...ids.map((id, i) => ({ op: "block.set", id, control: "fontSize", value: `${14 + i}px` })));
  await t.run("m2", { op: "table.paint", table: "tb", rows: [1], background: "#1a597b" });
  await t.run("m3", { op: "table.paint", table: "tb", rows: [1], background: "#f26251" });
  const [p, tb] = t.groups();
  assert.equal(p.blockIds.length, 24);
  assert.match(p.name, /^24 /);
  assert.equal(p.items[0].after, "14 đến 37px");
  assert.equal(p.latest, false);
  assert.equal(tb.latest, true);
  const bg = tb.items.filter((x) => x.key === "color.background");
  assert.equal(bg.length, 1);
  assert.match(bg[0].after, /F26251/);
  // Đổi rồi đổi về như cũ: không còn gì để duyệt ở khối đó
  await t.run("m4", ...ids.map((id) => ({ op: "block.set", id, control: "fontSize", value: null })));
  assert.equal(t.groups().length, 1);
});

test("sửa chữ và tô một cụm chữ chỉ rõ đúng những chữ đổi; trả lại đúng chữ cũ", async () => {
  const t = setup([P("a", "Thực đơn"), P("b", "Mở cửa 7h mỗi ngày")]);
  await t.run("m1", { op: "text.set", id: "a", text: "Thực đơn hôm nay" }, { op: "mark.apply", id: "b", range: { from: 7, to: 9 }, marks: { color: "#f26251" } });
  const [a, b] = t.groups();
  const [from, to] = a.items[0].ranges!.a[0];
  assert.equal("Thực đơn hôm nay".slice(from, to).trim(), "hôm nay");
  assert.equal(b.items[0].label, "Màu chữ");
  assert.deepEqual(b.items[0].ranges!.b.map(([x, y]) => "Mở cửa 7h mỗi ngày".slice(x, y)), ["7h"]);
  assert.match(b.items[0].after, /F26251/);
  t.store.commit("root", revertItem(t.root(), a.items[0])!);
  assert.equal(inlineText(t.B("a").inline!), "Thực đơn");
});

test("khối mới là một dòng dù AI sửa tiếp bên trong; thêm hàng vào bảng vẫn thuộc dòng của bảng", async () => {
  const t = setup([table()]);
  await t.run("m1", { op: "block.insert", type: "paragraph", text: "Mới", to: "end", as: "n" }, { op: "block.set", id: "n", control: "fontSize", value: "20px" },
    { op: "table.add_row", table: "tb", cells: ["Trà đá", "5.000 ₫"] });
  const g = t.groups();
  assert.equal(g.length, 2);
  assert.deepEqual(g.map((x) => x.kind).sort(), ["attrs", "insert"]);
  assert.deepEqual(g.find((x) => x.kind === "insert")!.items.map((x) => [x.label, x.after]), [["Cỡ chữ", "20px"]]);
});

test("thêm hàng, xoá cột ghi rõ và trả lại riêng được; cột vẫn gọi đúng tên khi bảng vừa có hàng mới", async () => {
  const t = setup([table()]);
  await t.run("m1", { op: "table.mark", table: "tb", column: "Giá", marks: { textAlign: "right" } }, { op: "table.add_row", table: "tb", cells: ["Trà đá", "5.000 ₫"] },
    { op: "table.set_cell", table: "tb", row: "Phở bò", column: "Giá", text: "70.000 ₫" });
  const items = () => t.groups()[0]?.items ?? [];
  const names = () => items().map((x) => `${x.place} · ${x.label}: ${x.after}`).join("\n");
  assert.match(names(), /^Cột Giá · Căn chữ: Phải/m);
  assert.match(names(), /Thêm hàng: Trà đá/);
  assert.match(names(), /^Ô 70\.000 ₫ · Chữ/m);
  t.store.commit("root", revertItem(t.root(), items().find((x) => x.label === "Thêm hàng")!)!);
  assert.equal(t.B("tb").content!.length, 3);
  assert.equal((t.B("p11").attrs.style as any).textAlign, "right");
  assert.equal(inlineText(t.B("p11").inline!), "70.000 ₫");
  assert.doesNotMatch(names(), /Thêm hàng/);
  await t.run("m2", { op: "table.remove_column", table: "tb", column: "Món" });
  t.store.commit("root", revertItem(t.root(), items().find((x) => x.label === "Xoá cột")!)!);
  assert.deepEqual(t.B("tb").content![0].content!.map((c) => c.id), ["c00", "c01"]);
});

test("sửa bảng qua nhiều lượt: hàng mới, đổi thứ tự hàng vẫn hiện trong danh sách", async () => {
  const t = setup([table()]);
  await t.run("m1", { op: "table.mark", table: "tb", column: "Giá", marks: { textAlign: "right" } });
  await t.run("m1", { op: "table.add_row", table: "tb", cells: ["Trà đá", "5.000 ₫"] });
  const names = () => t.groups().flatMap((g) => g.items.map((x) => `${x.place} · ${x.label}: ${x.after}`)).join("\n");
  assert.match(names(), /^Cột Giá · Căn chữ: Phải/m);
  assert.match(names(), /Thêm hàng: Trà đá/);
  const s = setup([table()]);
  await s.run("m1", { op: "table.sort", table: "tb", column: "Giá" });
  assert.match(s.groups()[0].items.map((x) => x.label).join(), /Đổi thứ tự hàng/);
  s.store.commit("root", revertItem(s.root(), s.groups()[0].items[0])!);
  assert.deepEqual(s.B("tb").content!.map((r) => r.id), ["r0", "r1", "r2"]);
});

test("điền ô trống: số chữ không khớp số ô thì báo tên từng ô, không điền lệch cột", async () => {
  const blank = (id: string) => box(id, "tableCell", [P(`${id}p`, "")]);
  const t0 = table(); t0.content![1].content![1] = blank("e1"); t0.content![2].content![1] = blank("e2"); t0.content!.push(box("r3", "tableRow", [box("c30", "tableCell", [P("p30", "Trà đá")]), blank("e3")]));
  const t = setup([t0]);
  const bad = await runAiOps({ store: t.store, registry }, [{ op: "table.fill_empty", table: "tb", texts: ["a", "b"] }], {}, t.session);
  assert.match(bad.results![0].reason!, /Giá của Phở bò, Giá của Bún chả, Giá của Trà đá/);
  for (const op of [{}, { texts: ["1", "", "3"] }]) {
    const r = await runAiOps({ store: t.store, registry }, [{ op: "table.fill_empty", table: "tb", ...op }], {}, t.session);
    assert.match(r.results![0].reason!, /Giá của Phở bò/);
  }
  await t.run("m", { op: "table.fill_empty", table: "tb", texts: ["65.000 ₫", "55.000 ₫", "5.000 ₫"] });
  assert.equal(inlineText(t.B("e3").content![0].inline!), "5.000 ₫");
  const v = setup([t0]); // ghi rõ hàng + cột: gửi lộn thứ tự vẫn vào đúng ô
  await v.run("m", { op: "table.fill_empty", table: "tb", cells: [{ row: "Trà đá", column: "Giá", text: "5" }, { row: 2, column: 2, text: "65" }, { row: 3, column: "Giá", text: 55 }] });
  assert.deepEqual(["e1", "e2", "e3"].map((id) => inlineText(v.B(id).content![0].inline!)), ["65", "55", "5"]);
  const u = setup([t0]), done = await runAiOps({ store: u.store, registry }, [{ op: "table.fill_empty", table: "tb", texts: ["1", "2", "3"] }], {}, u.session);
  assert.match(done.results![0].note!, /Giá của Trà đá = “3”/);
});

test("sửa tiếp bên trong hàng cột AI vừa dựng: vẫn một dòng 'mới thêm', khối có sẵn của bài thì vẫn ghi riêng", async () => {
  const t = setup([P("p1", "Đoạn có sẵn")]);
  await t.run("m1", { op: "block.insert", type: "columns", columns: [[{ type: "heading", text: "Cột trái" }, { type: "paragraph", text: "Chữ mẫu" }], [{ type: "paragraph", text: "Phải" }]], to: "end" });
  const row = t.root().at(-1)!, [head, para] = row.content![0].content!;
  await t.run("m2", { op: "block.remove", id: head.id }, { op: "block.set", id: para.id, control: "color.text", value: "#e53935" });
  assert.deepEqual(t.groups().map((g) => [g.id, g.kind]), [[row.id, "insert"]]);
  await t.run("m3", { op: "block.remove", id: "p1" });
  assert.deepEqual(t.groups().map((g) => g.kind), ["insert", "remove"]);
});

test("chữ chuyển màu đọc bằng tên màu, không hiện mã", () => {
  assert.equal(readable("linear-gradient(135deg, #e53935 0%, #43a047 20%, #1e88e5 100%)", "textGradient"), "đỏ, xanh lá, xanh dương");
});

test("lệnh bị lệnh KHÁC phía sau đè mất hết thì báo chưa làm; đặt lại cùng một ô là cố ý", async () => {
  const t = setup([table()]);
  const run = (...ops: unknown[]) => runAiOps({ store: t.store, registry }, ops, { revision: "m" }, t.session);
  const lost = await run({ op: "table.mark", table: "tb", rows: [1], marks: { color: "#e53935" } }, { op: "table.paint", table: "tb", by: "row", background: "auto" });
  assert.deepEqual(lost.results!.map((r) => r.code ?? "ok"), ["overwritten", "ok"]);
  const kept = await run({ op: "table.paint", table: "tb", by: "row", background: ["#fde2e2", "#e2f0fd", "#e2fde8"] }, { op: "table.mark", table: "tb", rows: [1], marks: { color: "#b91c1c" } });
  assert.deepEqual(kept.results!.map((r) => r.code ?? "ok"), ["ok", "ok"]);
  const again = await run({ op: "block.set", id: "p11", control: "fontSize", value: "18px" }, { op: "block.set", id: "p11", control: "fontSize", value: "20px" });
  assert.deepEqual(again.results!.map((r) => r.code ?? "ok"), ["ok", "ok"]);
});

test("màu nền của nút vào đúng cái nút, không tô vỏ khối", async () => {
  const t = setup([{ ...makeBlock("button", { text: "Đặt bàn" }), id: "b1" }]);
  await t.run("m1", { op: "block.set", id: "b1", control: "color.background", value: "#e53935" });
  const attrs = t.B("b1").attrs as any;
  assert.equal(attrs.parts?.button?.style?.color?.background, "#e53935");
  assert.equal(attrs.style?.color?.background, undefined);
});

test("khối mới nói rõ AI đã đặt hiệu ứng gì ở cột nào; lệnh xem không đổi bài", async () => {
  const t = setup([P("p1", "Đoạn có sẵn")]);
  await t.run("m1", { op: "block.insert", type: "columns", columns: [[{ type: "paragraph", text: "Trái" }], [{ type: "paragraph", text: "Phải" }]], to: "end" });
  const [left, right] = t.root().at(-1)!.content!;
  await t.run("m2", { op: "block.set", id: left.id, control: "motion.in", value: "slide-right" }, { op: "block.set", id: right.id, control: "motion.in", value: "slide-left" });
  const [g] = t.groups();
  assert.equal(g.kind, "insert");
  assert.deepEqual(g.items.filter((x) => x.label === "Hiệu ứng khi cuộn tới").map((x) => x.place), ["Cột 1", "Cột 2"]);
  const before = JSON.stringify(t.root());
  const r = await runAiOps({ store: t.store, registry }, [{ op: "view", do: "play" }, { op: "view", do: "play", ids: ["p1"] }], {}, t.session);
  assert.deepEqual(r.results!.map((x) => x.ok), [true, false]);
  assert.equal(JSON.stringify(t.root()), before);
});

test("mọi lựa chọn AI đặt được đều hiện bằng chữ, không ghi 'Đã chọn' chung chung", async () => {
  const missing: string[] = [];
  for (const c of aiControls(registry, "paragraph")) for (const value of c.kind === "enum" && c.target === "style" ? c.options ?? [] : []) {
    const t = setup([P("p1", "Chữ")]);
    await runAiOps({ store: t.store, registry }, [{ op: "block.set", id: "p1", control: c.key, value }], {}, t.session);
    for (const g of t.groups()) for (const x of g.items) if (x.after === "Đã chọn") missing.push(`${c.key}=${value}`);
  }
  assert.deepEqual(missing, []);
});

test("kết quả trả cho AI nói đúng mấy ô đã đổi, không để một ô bị tưởng là cả hàng", async () => {
  const t = setup([table()]);
  const run = async (...ops: unknown[]) => (await runAiOps({ store: t.store, registry }, ops, { revision: "m" }, t.session)).results![0].note!;
  assert.match(await run({ op: "table.mark", table: "tb", row: 1, column: "Món", marks: { color: "#e53935" } }), /color = #e53935: 1 \(Món\)/);
  assert.match(await run({ op: "table.mark", table: "tb", row: 1, marks: { color: "#b91c1c" } }), /color = #b91c1c: 2 \(Món, Giá\)/);
});

test("bảng: trỏ dòng, cột, cả bảng theo một cách; tên màu website thành màu thật trên cụm chữ", async () => {
  const t = setup([table()]);
  const run = async (op: unknown) => (await runAiOps({ store: t.store, registry, colors: { primary: "#1d4ed8" } }, [op], { revision: "m" }, t.session)).results![0];
  assert.match((await run({ op: "table.mark", table: "tb", rows: [2], marks: { color: "primary" } })).note!, /color = #1d4ed8: 2 /);
  assert.match((await run({ op: "table.mark", table: "tb", marks: { color: "accent" } })).note!, /color = var\(--ecx-color-accent, accent\): \d+ \(Món, Giá/);
  assert.match((await run({ op: "table.mark", table: "tb", columns: ["Món", "Giá"], rows: [1], marks: { bold: true } })).note!, /bold = .*: 2 \(Món, Giá\)/);
  assert.match((await run({ op: "table.paint", table: "tb", rows: [1], background: "primary" })).note!, /color\.background = #1d4ed8: 2 /);
  assert.match((await run({ op: "table.mark", table: "tb", rows: [1], marks: { border: { width: "2px" } } })).reason!, /border\.width/);
});

test("dàn bài đưa cho AI ghi màu thật của từng dòng bảng", async () => {
  const t = setup([table()]);
  await runAiOps({ store: t.store, registry }, [{ op: "table.mark", table: "tb", rows: [1], marks: { color: "#e53935" } }, { op: "table.paint", table: "tb", rows: [1], background: "#000000" },
    { op: "table.mark", table: "tb", rows: [2], columns: ["Giá"], marks: { color: "#1e88e5" } }], { revision: "m" }, t.session);
  const text = aiOutline(t.store, registry);
  assert.match(text, /1: .*\{text #e53935; bg #000000\}/);
  assert.match(text, /2: .*\{text - \| #1e88e5\}/);
});

test("bảng AI chèn luôn có hàng tiêu đề, dù gửi tên cột riêng hay dựng từng ô", async () => {
  const cell = (text: string) => ({ type: "tableCell", children: [{ type: "paragraph", text }] });
  for (const shape of [{ rows: [["Mục", "Giá"], ["Trà", "35"]] }, { columns: ["Mục", "Giá"], rows: [["Trà", "35"]] }, { headers: ["Mục", "Giá"], rows: [["Mục", "Giá"], ["Trà", "35"]] },
    { children: [{ type: "tableRow", children: [cell("Mục"), cell("Giá")] }, { type: "tableRow", children: [cell("Trà"), cell("35")] }] }]) {
    const t = setup([table()]);
    const [r] = (await runAiOps({ store: t.store, registry }, [{ op: "block.insert", type: "table", to: "end", ...shape }], { revision: "m" }, t.session)).results!;
    assert.equal(r.ok, true, r.reason);
    assert.match(aiOutline(t.store, registry), new RegExp(`${r.ids![0]} table \\(2 rows, row 1 = header\\)`), JSON.stringify(shape));
  }
});

test("tô chữ hàng tiêu đề khi ô còn trống: ô nhận màu, không báo suông", async () => {
  const t = setup([table()]);
  const [made] = (await runAiOps({ store: t.store, registry }, [{ op: "block.insert", type: "table", to: "end" }], { revision: "m" }, t.session)).results!;
  const [r] = (await runAiOps({ store: t.store, registry }, [{ op: "table.mark", table: made.ids![0], rows: [1], marks: { color: "red" } }], { revision: "m2" }, t.session)).results!;
  assert.equal(r.ok, true, r.reason);
  assert.match(r.note!, /color\.text = #e53935: 2/);
});

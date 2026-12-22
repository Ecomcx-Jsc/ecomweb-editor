import assert from "node:assert/strict";
import { test } from "node:test";
import { registerCoreBlocks } from "../src/v2/blocks";
import { findBlock } from "../src/v2/core/ops";
import { inlineText, makeBlock, type BNode } from "../src/v2/core/model";
import { BlockTypeRegistry } from "../src/v2/core/registry";
import { EditorStore } from "../src/v2/core/store";
import { labelsV2 } from "../src/v2/labels";
import { reviewGroups, revertItem } from "../src/v2/ai/groups";
import { AiSession, runAiOps } from "../src/v2/ai/run-ops";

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
  assert.equal(g.find((x) => x.kind === "insert")!.items.length, 0);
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

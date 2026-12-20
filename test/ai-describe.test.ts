import assert from "node:assert/strict";
import { test } from "node:test";
import { makeBlock, type BNode } from "../src/v2/core/model";
import { EditorStore } from "../src/v2/core/store";
import { BlockTypeRegistry } from "../src/v2/core/registry";
import { registerCoreBlocks } from "../src/v2/blocks";
import { labelsV2 } from "../src/v2/labels";
import { runAiOps } from "../src/v2/ai/run-ops";
import { appliedTextMarks, changeRows, colorName, readable, shortLabel, styleLeaves, textParts } from "../src/v2/ai/describe";
import { inlineNodes } from "../src/v2/core/markdown";

function setup() {
  const registry = new BlockTypeRegistry();
  const labels = labelsV2("vi");
  registerCoreBlocks(registry, labels);
  const P = (id: string, text: string): BNode => ({ ...makeBlock("paragraph", {}, text), id });
  const cell = (id: string, type: "tableCell" | "tableHeader", text: string): BNode => ({ ...makeBlock(type, {}, [P(`${id}p`, text)]), id });
  const blocks: BNode[] = [
    P("p1", "Chào mừng bạn đến quán Mây, nơi có cà phê ngon nhất phố cổ Hà Nội."),
    { ...makeBlock("table", {}, [{ ...makeBlock("tableRow", {}, [cell("h0", "tableHeader", "Món"), cell("h1", "tableHeader", "Giá")]), id: "r0" }, { ...makeBlock("tableRow", {}, [cell("c0", "tableCell", "Cà phê"), cell("c1", "tableCell", "30.000 ₫")]), id: "r1" }]), id: "t" },
  ];
  const store = new EditorStore({ blocks });
  return { store, registry, ctx: { store, registry, labels } };
}

test("mục 11: nhãn ô như Inspector, màu có tên + mã, không lặp style / color.*", async () => {
  const { store, registry, ctx } = setup();
  const r = await runAiOps(ctx, [
    { op: "block.set", id: "t", control: "Chữ hàng tiêu đề", value: "#d92d20" },
    { op: "block.set", id: "p1", control: "Màu nền", value: "#F16351" },
  ]);
  assert.equal(r.applied, 2, JSON.stringify(r.results));
  const rows = r.changes.flatMap((c) => changeRows({ store, registry }, c));
  const header = rows.find((x) => x.key === "tableHeaderColor")!;
  assert.equal(header.label, "Chữ hàng tiêu đề");
  assert.equal(header.before, "—");
  assert.match(header.after, /^đỏ \(#D92D20\)$/);
  assert.equal(header.colors?.after, "#d92d20");
  const bg = rows.filter((x) => /background/.test(x.key));
  assert.equal(bg.length, 1, JSON.stringify(rows.map((x) => x.key)));
  assert.equal(bg[0].label, "Màu nền");
  assert.equal(bg[0].tab, "style");
  assert.ok(!rows.some((x) => x.key === "style" || /[{"]/.test(x.after)), "không lộ khoá thô / JSON");
  assert.match(shortLabel([header]), /^Chữ hàng tiêu đề: — → đỏ$/);
});

test("mục 9/11: chữ sửa → chỉ phần thêm / bỏ, không chép cả đoạn", async () => {
  const { store, registry, ctx } = setup();
  const r = await runAiOps(ctx, [{ op: "text.replace", id: "p1", find: "ngon nhất", with: "thơm nhất" }]);
  const rows = r.changes.flatMap((c) => changeRows({ store, registry }, c));
  const text = rows.find((x) => x.text)!;
  assert.deepEqual(text.text!.filter((p) => p.op !== "same").map((p) => `${p.op}:${p.text}`), ["del:ngon", "add:thơm"]);
  const shown = text.text!.map((p) => p.text).join("");
  assert.ok(shown.length < 60, shown);
  // dấu trên đoạn đã áp: chữ thêm ở đúng vị trí trong chữ mới, chữ bỏ đặt tại đó
  const before = r.changes[0].before!.inline!, after = store.block("p1")!.inline!;
  const marks = appliedTextMarks(before, after)!;
  assert.equal(marks.length, 1);
  const plain = after.map((n) => n.text ?? "").join("");
  assert.equal(plain.slice(marks[0].from, marks[0].to), "thơm");
  assert.equal(marks[0].removed, "ngon");
  // viết lại gần hết → không tô chữ (chỉ viền khối)
  assert.equal(appliedTextMarks(inlineNodes("Một hai ba"), inlineNodes("Hoàn toàn khác hẳn câu cũ")), null);
});

test("tên màu, giá trị theo khổ, lá kiểu dáng", () => {
  assert.equal(colorName("#1a597b"), "xanh dương đậm");
  assert.equal(colorName("#F16351"), "đỏ");
  assert.equal(colorName("#ffffff"), "trắng");
  assert.equal(readable({ base: "#ffffff", mobile: "#000000" }, "color.text"), "mọi khổ: trắng (#FFFFFF) · điện thoại: đen (#000000)");
  assert.equal(readable(true), "bật");
  assert.deepEqual(styleLeaves({ color: { text: "#000" } }, { color: { text: "#000", background: "#fff" }, padding: { base: "8px" } }), ["color.background", "padding"]);
  assert.deepEqual(textParts("a b c", "a x c").map((p) => p.op), ["same", "del", "add", "same"]);
});

test("độ thoáng ô dùng nhãn và lựa chọn của Inspector", async () => {
  const { store, registry, ctx } = setup();
  const r = await runAiOps(ctx, [{ op: "block.set", id: "t", control: "Độ thoáng ô", value: "roomy" }]);
  assert.equal(r.applied, 1, JSON.stringify(r.results));
  const rows = changeRows({ store, registry }, r.changes[0]);
  assert.equal(shortLabel(rows), "Độ thoáng ô: — → Rộng");
  assert.equal(rows[0].after, "Rộng");
});

test("giá trị chọn của kiểu dáng đọc như Inspector, không lộ giá trị thô", async () => {
  const { store, registry, ctx } = setup();
  const r = await runAiOps(ctx, [{ op: "block.set", id: "p1", control: "Căn chữ", value: "center" }, { op: "block.set", id: "p1", control: "Chữ hoa / thường", value: "uppercase" }]);
  assert.equal(r.applied, 2, JSON.stringify(r.results));
  const rows = r.changes.flatMap((c) => changeRows({ store, registry }, c));
  const align = rows.find((x) => x.key === "textAlign")!;
  assert.equal(`${align.label}: ${align.before} → ${align.after}`, "Căn chữ: — → Giữa");
  assert.equal(rows.find((x) => x.key === "textTransform")?.after, "CHỮ HOA");
  for (const row of rows) assert.doesNotMatch(`${row.label} ${row.before} ${row.after}`, /\b(center|uppercase|textAlign|textTransform)\b/);
  assert.equal(changeRows({ store, registry, lang: "en" }, r.changes[0]).find((x) => x.key === "textAlign")?.after, "Center");
});

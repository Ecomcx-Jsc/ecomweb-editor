import assert from "node:assert/strict";
import { test } from "node:test";
import { aiControls } from "../src/v2/ai/controls";
import { makeBlock, type BNode } from "../src/v2/core/model";
import { BlockTypeRegistry } from "../src/v2/core/registry";
import { EditorStore } from "../src/v2/core/store";
import { aiOutline } from "../src/v2/ai/outline";
import { runAiOps } from "../src/v2/ai/run-ops";

// Plan 89: trình soạn dùng cho loại tài liệu khác (mẫu thư, popup của plugin…) có bộ khối riêng và thẻ thông tin nằm trong chữ.
const chip = (key: string, format = "") => ({ type: "acmeInfo", attrs: { key, ...(format && { format }) } });
function setup() {
  const registry = new BlockTypeRegistry();
  registry.setInlineToken({
    type: "acmeInfo", pattern: /\{\{\s*([\w.]+)(?:\s*\|\s*([\w-]+))?\s*\}\}/g,
    text: (n) => `{{${n.attrs?.key}${n.attrs?.format ? ` | ${n.attrs.format}` : ""}}}`, parse: (m) => chip(m[1], m[2]),
    known: (n) => n.attrs?.key !== "order.bia",
  });
  registry.register({ name: "acme/heading", like: "heading", title: "Tiêu đề", kind: "text", attributes: { level: { type: "number", default: 2 } } });
  registry.register({ name: "acme/paragraph", like: "paragraph", title: "Đoạn văn", kind: "text", attributes: {} });
  registry.register({ name: "acme/button", like: "button", title: "Nút", kind: "atom", attributes: { text: { type: "string" }, href: { type: "string" } } });
  registry.register({ name: "acme/columns", like: "columns", title: "Cột", kind: "container", structure: { allowedChildren: ["acme/column"] } });
  registry.register({ name: "acme/column", like: "column", title: "Một cột", kind: "container", hidden: true, structure: { parents: ["acme/columns"] } });
  const p = (id: string, inline: unknown[]): BNode => ({ ...makeBlock("acme/paragraph"), id, inline: inline as BNode["inline"] });
  const store = new EditorStore({ blocks: [
    { ...makeBlock("acme/heading", { level: 1 }, "Cảm ơn bạn"), id: "h" },
    p("p", [{ type: "text", text: "Chào " }, chip("customer.name"), { type: "text", text: ", đơn " }, chip("order.number"), { type: "text", text: " đã nhận, tổng " }, chip("order.total", "money"), { type: "text", text: "." }]),
    p("end", [{ type: "text", text: "Hẹn gặp lại" }]),
  ] });
  const run = async (...ops: unknown[]) => (await runAiOps({ store, registry }, ops)).results!;
  const keys = (id: string) => (store.block(id)!.inline ?? []).filter((x) => x.type === "acmeInfo").map((x) => x.attrs!.key);
  const words = (id: string) => (store.block(id)!.inline ?? []).map((x) => x.text ?? "·").join("");
  const types = () => store.getState().docs.root.blocks.map((b) => b.type);
  return { registry, store, run, keys, words, types };
}

test("thẻ thông tin: AI nhìn thấy đúng thẻ trong dàn bài", () => {
  const t = setup();
  const outline = aiOutline(t.store, t.registry, { selection: ["p"] });
  assert.match(outline, /Chào \{\{customer\.name\}\}, đơn \{\{order\.number\}\} đã nhận, tổng \{\{order\.total \| money\}\}/);
});

test("thẻ thông tin: viết lại đoạn thì thẻ vẫn là thẻ, không thành chữ thường", async () => {
  const t = setup();
  const [r] = await t.run({ op: "text.set", id: "p", text: "Xin chào **{{customer.name}}**! Đơn {{ order.number }} trị giá {{order.total | money}}." });
  assert.equal(r.ok, true, r.reason);
  assert.deepEqual(t.keys("p"), ["customer.name", "order.number", "order.total"]);
  assert.equal(t.words("p"), "Xin chào ·! Đơn · trị giá ·.");
  const node = t.store.block("p")!.inline!;
  assert.equal(node.find((x) => x.attrs?.key === "order.total")!.attrs!.format, "money");
  assert.deepEqual(node.find((x) => x.attrs?.key === "customer.name")!.marks?.map((m) => m.type), ["bold"]);
});

test("thẻ thông tin: thay chữ cạnh thẻ và thay chính thẻ", async () => {
  const t = setup();
  let [r] = await t.run({ op: "text.replace", id: "p", find: "đơn {{order.number}} đã nhận", with: "đơn hàng {{order.number}} đã được ghi nhận" });
  assert.equal(r.ok, true, r.reason);
  assert.equal(t.words("p"), "Chào ·, đơn hàng · đã được ghi nhận, tổng ·.");
  assert.deepEqual(t.keys("p"), ["customer.name", "order.number", "order.total"]);
  [r] = await t.run({ op: "text.replace", id: "p", find: "{{order.total | money}}", with: "" });
  assert.equal(r.ok, true, r.reason);
  assert.deepEqual(t.keys("p"), ["customer.name", "order.number"]);
  [r] = await t.run({ op: "text.replace", id: "p", find: "{{order.khac}}", with: "x" });
  assert.equal(r.ok, false, "thẻ khác tên không được khớp nhầm");
});

test("thẻ thông tin: tô chữ gồm cả thẻ", async () => {
  const t = setup();
  const [r] = await t.run({ op: "mark.apply", id: "p", find: "{{order.number}}", marks: { bold: true } });
  assert.equal(r.ok, true, r.reason);
  const bold = t.store.block("p")!.inline!.filter((x) => x.marks?.some((m) => m.type === "bold"));
  assert.deepEqual(bold.map((x) => x.attrs?.key), ["order.number"]);
});

test("thẻ thông tin: viết lại mà rơi mất thẻ thì phải báo", async () => {
  const t = setup();
  const [r] = await t.run({ op: "text.set", id: "p", text: "Chào {{customer.name}}, cảm ơn bạn." });
  assert.match([...(r.warnings ?? []), r.note ?? ""].join(" "), /\{\{order\.number\}\}/);
});

test("thẻ thông tin: thẻ tự bịa bị từ chối, bài không đổi", async () => {
  const t = setup();
  const done = await t.run({ op: "text.set", id: "end", text: "Mã {{order.bia}}" }, { op: "block.insert", type: "paragraph", text: "{{order.bia}}", to: "end" });
  assert.deepEqual(done.map((r) => r.ok), [false, false]);
  assert.match(done[0].reason!, /\{\{order\.bia\}\}/);
  assert.equal(t.words("end"), "Hẹn gặp lại");
  assert.equal(t.types().length, 3);
});

test("khối tương đương: gọi tên khối quen thuộc vẫn ra khối của tài liệu", async () => {
  const t = setup();
  const done = await t.run(
    { op: "block.insert", type: "heading", text: "Đơn {{order.number}}", to: "end" },
    { op: "block.insert", type: "paragraph", text: "Đoạn mới", to: "end" },
    { op: "block.insert", type: "button", text: "Xem đơn", to: "end" },
    { op: "block.insert", type: "columns", children: [{ type: "column", children: ["Trái"] }, { type: "column", children: [{ type: "heading", text: "Phải" }] }], to: "end" });
  assert.deepEqual(done.map((r) => r.ok), [true, true, true, true], JSON.stringify(done));
  assert.deepEqual(t.types().slice(3), ["acme/heading", "acme/paragraph", "acme/button", "acme/columns"]);
  const all = JSON.stringify(t.store.getState().docs.root.blocks);
  assert.doesNotMatch(all, /"type":"(paragraph|heading|button|columns|column)"/, "không khối lõi nào lọt vào tài liệu");
  assert.match(all, /"key":"order\.number"/);
});

test("khối tương đương: viết cả bài và đổi loại khối", async () => {
  const t = setup();
  let [r] = await t.run({ op: "block.transform", id: "end", to: "heading" });
  assert.equal(r.ok, true, r.reason);
  assert.equal(t.store.block("end")!.type, "acme/heading");
  [r] = await t.run({ op: "doc.write", markdown: "## Đơn {{order.number}}\n\nChào {{customer.name}}." });
  assert.equal(r.ok, true, r.reason);
  assert.ok(t.types().every((x) => x.startsWith("acme/")), t.types().join());
  assert.match(JSON.stringify(t.store.getState().docs.root.blocks), /order\.number.*customer\.name/);
});

test("bài viết thường không hiểu {{…}} là thẻ", async () => {
  const registry = new BlockTypeRegistry();
  registry.register({ name: "paragraph", title: "Đoạn", kind: "text" });
  const store = new EditorStore({ blocks: [{ ...makeBlock("paragraph", {}, "Cũ"), id: "a" }] });
  await runAiOps({ store, registry }, [{ op: "text.set", id: "a", text: "Gõ {{order.number}} nhé" }]);
  assert.deepEqual(store.block("a")!.inline, [{ type: "text", text: "Gõ {{order.number}} nhé" }]);
});

test("ô do bảng riêng của khối tự vẽ, và ô nơi dùng ẩn: AI thấy đúng những gì người thấy", async () => {
  const t = setup();
  t.registry.register({ ...t.registry.get("acme/button")!, inspectorAttributes: { showIf: { type: "string", label: "Chỉ hiện khi có" } } });
  t.registry.hideControls = ["overlay", "customCss", "anchor", "className"];
  const keys = aiControls(t.registry, "acme/button").map((c) => c.key);
  assert.ok(keys.includes("showIf"), keys.join());
  assert.ok(!keys.some((k) => /overlay|customCss|anchor|className/.test(k)), keys.join());
  const [r] = await t.run({ op: "block.insert", type: "button", text: "Xem", attrs: { showIf: "order.note" }, to: "end" });
  assert.equal(r.ok, true, r.reason);
  assert.equal(t.store.getState().docs.root.blocks.at(-1)!.attrs.showIf, "order.note");
  const [css] = await t.run({ op: "block.set", id: "end", control: "customCss", value: "selector{color:red}" });
  assert.equal(css.ok, false, "ô đã ẩn thì lệnh cũng không đặt được");
});

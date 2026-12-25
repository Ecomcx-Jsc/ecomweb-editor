import assert from "node:assert/strict";
import { test } from "node:test";
import type { RichNode } from "@ecomcx/ecomweb-content";
import { inlineText, makeBlock, type BNode } from "../src/v2/core/model";
import { flatten } from "../src/v2/core/ops";
import { EditorStore } from "../src/v2/core/store";
import { editorSelection } from "../src/v2/ai/chat/ops";

// Định dạng / đổi khối trên vùng chữ bôi đen qua nhiều khối (ca B)
const P = (text: string, attrs = {}) => makeBlock("paragraph", attrs, text);
const root = (s: EditorStore) => s.getState().docs.root.blocks;
const marks = (b: BNode) => (b.inline ?? []).map((n) => [n.text ?? n.type, (n.marks ?? []).map((m) => m.type).join("+")]);
const three = (middle?: RichNode[]) => {
  const s = new EditorStore({ blocks: [P("Một hai"), middle ? makeBlock("paragraph", {}, middle) : P("Ba bốn"), P("Năm sáu")] });
  const [a, , c] = root(s);
  s.selectText({ id: a.id, offset: 4 }, { id: c.id, offset: 3 });
  return s;
};

test("áp định dạng đúng phần đã chọn ở khối đầu, giữa, cuối; giữ vùng chọn; một lần hoàn tác", () => {
  const s = three();
  const range = s.getState().range;
  s.toggleMark("bold");
  assert.deepEqual(root(s).map(marks), [[["Một ", ""], ["hai", "bold"]], [["Ba bốn", "bold"]], [["Năm", "bold"], [" sáu", ""]]]);
  assert.deepEqual(s.getState().range, range);
  s.undo();
  assert.deepEqual(root(s).map(marks), [[["Một hai", ""]], [["Ba bốn", ""]], [["Năm sáu", ""]]]);
  assert.deepEqual(s.getState().range, range);
  assert.equal(s.canUndo, false);
});

test("chỗ có chỗ không → đậm hết; bấm lần nữa → bỏ hết", () => {
  const s = three([{ type: "text", text: "Ba ", marks: [{ type: "bold" }] }, { type: "text", text: "bốn" }]);
  s.toggleMark("bold");
  assert.equal(s.hasMark("bold"), true);
  assert.deepEqual(marks(root(s)[1]), [["Ba bốn", "bold"]]);
  s.toggleMark("bold");
  assert.equal(s.hasMark("bold"), false);
  assert.deepEqual(root(s).map(marks), [[["Một hai", ""]], [["Ba bốn", ""]], [["Năm sáu", ""]]]);
});

test("màu, cỡ chữ gộp với thuộc tính sẵn có của từng đoạn; liên kết; xoá định dạng giữ liên kết", () => {
  const s = three([{ type: "text", text: "Ba bốn", marks: [{ type: "textStyle", attrs: { size: "large" } }] }]);
  s.patchTextStyle("color", "#c62828");
  assert.deepEqual(root(s)[1].inline![0].marks, [{ type: "textStyle", attrs: { size: "large", color: "#c62828" } }]);
  assert.deepEqual(root(s)[0].inline![1].marks, [{ type: "textStyle", attrs: { color: "#c62828" } }]);
  s.setMark("highlight", { color: "#fff3a3" });
  s.setMark("link", { href: "/a" });
  assert.equal(s.markAttr("link", "href"), "/a");
  assert.equal(s.markAttr("highlight", "color"), "#fff3a3");
  s.clearMarks();
  assert.deepEqual(root(s).flatMap((b) => (b.inline as RichNode[]).flatMap((n) => (n.marks ?? []).map((m) => m.type))), ["link", "link", "link"]);
  s.setMark("link", null);
  assert.equal(s.hasMark("link"), false);
});

test("mã nguồn giữ nguyên; mã trong dòng loại trừ định dạng khác; chỉ số trên / dưới thay nhau", () => {
  const s = new EditorStore({ blocks: [P("abc"), makeBlock("codeBlock", {}, "x = 1"), P("def")] });
  const [a, , c] = root(s);
  s.selectText({ id: a.id, offset: 0 }, { id: c.id, offset: 3 });
  s.toggleMark("subscript");
  s.toggleMark("superscript");
  assert.deepEqual(marks(root(s)[0]), [["abc", "superscript"]]);
  assert.deepEqual(marks(root(s)[1]), [["x = 1", ""]]);
  s.toggleMark("bold");
  s.toggleMark("code");
  assert.deepEqual(marks(root(s)[2]), [["def", "code"]]);
});

test("đang chọn khối (⌘A): định dạng áp cho mọi chữ trong các khối đó", () => {
  const s = new EditorStore({ blocks: [P("abc"), makeBlock("bulletList", {}, [makeBlock("listItem", {}, [P("def")])])] });
  s.select(root(s).map((b) => b.id), { editing: null });
  s.toggleMark("italic");
  assert.deepEqual(flatten(root(s)).filter((b) => b.inline).map(marks), [[["abc", "italic"]], [["def", "italic"]]]);
  assert.equal(s.getState().selection.ids.length, 2);
});

test("khối chữ chạm vùng chọn: khối chỉ chạm mép (0 ký tự) không tính", () => {
  const s = three();
  const [a, b, c] = root(s);
  s.selectText({ id: a.id, offset: "Một hai".length }, { id: c.id, offset: 0 });
  assert.deepEqual(s.rangeBlockIds(), [b.id]);
  s.selectText({ id: c.id, offset: 3 }, { id: a.id, offset: 4 });
  assert.deepEqual(s.rangeBlockIds(), [a.id, b.id, c.id]);
});

test("căn lề giữ vùng chọn; đổi loại khối giữ vùng chọn trên khối mới", () => {
  const s = three();
  const range = s.getState().range!;
  s.keepRange(() => s.setAttrs(s.rangeBlockIds(), { textAlign: "center" }));
  assert.deepEqual(s.getState().range, range);
  assert.deepEqual(root(s).map((b) => b.attrs.textAlign), ["center", "center", "center"]);
  s.keepRange(() => s.batch(() => {
    const [first, ...rest] = root(s);
    s.replace(first.id, [makeBlock("bulletList", {}, root(s).map((b) => makeBlock("listItem", {}, [makeBlock("paragraph", {}, b.inline)])))]);
    s.remove(rest.map((b) => b.id), { focusNeighbor: false });
  }));
  const info = s.rangeInfo()!;
  assert.deepEqual([info.from.offset, info.to.offset, info.texts.map((b) => inlineText(b.inline))], [4, 3, ["Một hai", "Ba bốn", "Năm sáu"]]);
});

test("cùng khối: chọn ngược chiều vẫn lấy đúng đoạn chữ", () => {
  const s = new EditorStore({ blocks: [P("Một hai")] });
  const [a] = root(s);
  s.selectText({ id: a.id, offset: 7 }, { id: a.id, offset: 4 });
  assert.deepEqual(s.selectedText(), [{ id: a.id, from: 4, to: 7, text: "hai" }]);
});

test("B11 AI nhận đúng phần chữ đã chọn ở mọi khối", () => {
  const s = three();
  const got = editorSelection({ store: s } as never, "root");
  assert.deepEqual(got.text.map((p) => p.text), ["hai", "Ba bốn", "Năm"]);
});

import assert from "node:assert/strict";
import { test } from "node:test";
import type { RichNode } from "@ecomcx/ecomweb-content";
import { gridToTable, tidyPasted, tsvGrid } from "../src/v2/core/paste-table";
import { fromRich, inlineText, makeBlock, type BNode } from "../src/v2/core/model";
import { EditorStore } from "../src/v2/core/store";
import { pasteTable, tableSize } from "../src/v2/core/tables";

const textOf = (n: RichNode): string => n.type === "hardBreak" ? "\n" : n.text ?? (n.content ?? []).map(textOf).join("");
const rows = (t: RichNode) => t.content!.map((r) => r.content!.map(textOf));
const types = (t: RichNode) => t.content!.map((r) => r.content![0].type);

test("A2: TSV nhiều dòng → lưới", () => {
  assert.deepEqual(tsvGrid("Tên\tGiá\r\nÁo\t65.000\r\nQuần\t70.000\r\n"), [["Tên", "Giá"], ["Áo", "65.000"], ["Quần", "70.000"]]);
});

test("A4: ô trong ngoặc kép giữ xuống dòng, \"\" là một dấu nháy; nháy lẻ giữ nguyên", () => {
  assert.deepEqual(tsvGrid('a\t"dòng 1\ndòng 2"\nb\t"nói ""xin chào"""'), [["a", "dòng 1\ndòng 2"], ["b", 'nói "xin chào"']]);
  assert.deepEqual(tsvGrid('"abc"\t6" ống\n"mở\tx'), [['"abc"', '6" ống'], ['"mở', "x"]]);
});

test("A5: giữ nguyên từng ký tự", () => {
  const v = ["65.000", "65,000 ₫", "007", "1/2", "15%", "05/03/2026"];
  const grid = tsvGrid(`${v.join("\t")}\n${v.join("\t")}`)!;
  assert.deepEqual(rows(gridToTable(grid))[1], v);
});

test("A6: ô trống ở giữa và cuối dòng giữ đúng cột", () => {
  assert.deepEqual(tsvGrid("a\t\tc\nd\t\t\n\t\t"), [["a", "", "c"], ["d", "", ""], ["", "", ""]]);
  assert.deepEqual(tsvGrid("a\tb\tc\nd\te"), [["a", "b", "c"], ["d", "e", ""]]);
});

test("A9: một ký tự Tab hay mã thụt Tab không phải bảng", () => {
  for (const s of ["Giá:\t65.000", "Đoạn văn có\tmột tab\nvà dòng nữa", "\ta = 1;\n\tb = 2;", "function f() {\n\treturn 1;\n}", "if (a) {\n\tif (b) {\n\t\tc();", "a\tb", "không có tab\nnào"]) assert.equal(tsvGrid(s), null, JSON.stringify(s));
});

test("A3: bảng một ô → nội dung ô", () => {
  assert.deepEqual(tidyPasted([gridToTable([["xin chào"]])]).map((n) => [n.type, textOf(n)]), [["paragraph", "xin chào"]]);
});

test("A8: hàng tiêu đề khi chắc chắn", () => {
  const head = (g: string[][]) => types(tidyPasted([gridToTable(g)])[0])[0];
  assert.equal(head([["Tên", "Giá"], ["Áo", "65.000"], ["Quần", "70,000 ₫"]]), "tableHeader");
  assert.equal(head([["Sản phẩm", "Tỉ lệ", "Ngày"], ["A", "15%", "05/03/2026"]]), "tableHeader");
  assert.equal(head([["Áo", "65.000"], ["Quần", "70.000"]]), "tableCell");
  assert.equal(head([["Tên", "Màu"], ["Áo", "đỏ"]]), "tableCell");
  assert.equal(head([["Tên", "2025", "2026"], ["A", "1", "2"]]), "tableCell");
  const bold = gridToTable([["Tên", "Màu"], ["Áo", "đỏ"]]);
  for (const c of bold.content![0].content!) c.content![0].content![0].marks = [{ type: "bold" }];
  assert.equal(types(tidyPasted([bold])[0])[0], "tableHeader");
});

const store3x3 = () => new EditorStore({ blocks: [fromRich(tidyPasted([gridToTable([["a", "b", "c"], ["d", "e", "f"], ["g", "h", "i"]])])[0])] });
const grid = (t: BNode) => t.content!.map((r) => r.content!.map((c) => c.content!.map((p) => inlineText(p.inline ?? [])).join("|")));
const cellPara = (s: EditorStore, r: number, c: number) => s.getState().docs.root.blocks[0].content![r].content![c].content![0].id;
const src = (g: string[][]) => fromRich(gridToTable(g));

test("A11: điền từ ô đang đứng, thêm dòng / cột khi thiếu, không lồng bảng; A12: hoàn tác một lần", () => {
  const s = store3x3();
  const before = s.getState().docs.root.blocks;
  assert.equal(pasteTable(s, cellPara(s, 2, 2), src([["1", "2", "3"], ["4", "", "6"]])), true);
  const t = s.getState().docs.root.blocks[0];
  assert.equal(s.getState().docs.root.blocks.length, 1);
  assert.deepEqual(tableSize(t), { rows: 4, cols: 5 });
  assert.deepEqual(grid(t), [["a", "b", "c", "", ""], ["d", "e", "f", "", ""], ["g", "h", "1", "2", "3"], ["", "", "4", "", "6"]]);
  assert.ok(!JSON.stringify(t.content).includes('"type":"table"'));
  s.undo();
  assert.equal(s.getState().docs.root.blocks, before);
});

test("A11: ô đích đang gộp được tách để không mất dữ liệu; hàng tiêu đề giữ nguyên loại ô", () => {
  const head = makeBlock("tableRow", {}, [makeBlock("tableHeader", { colspan: 2 }, [makeBlock("paragraph", {}, "gộp")])]);
  const body = makeBlock("tableRow", {}, ["x", "y"].map((v) => makeBlock("tableCell", {}, [makeBlock("paragraph", {}, v)])));
  const s = new EditorStore({ blocks: [makeBlock("table", {}, [head, body])] });
  pasteTable(s, cellPara(s, 0, 0), src([["1", "2"], ["3", "4"]]));
  const t = s.getState().docs.root.blocks[0];
  assert.deepEqual(grid(t), [["1", "2"], ["3", "4"]]);
  assert.deepEqual(t.content![0].content!.map((c) => c.type), ["tableHeader", "tableHeader"]);
});

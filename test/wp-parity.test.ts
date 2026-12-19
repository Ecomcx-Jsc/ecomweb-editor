import assert from "node:assert/strict";
import { test } from "node:test";
import { blocksFromCode, blocksToCode } from "../src/v2/core/code";
import { markdownToNodes } from "../src/v2/core/markdown";
import { nextEditorRegion } from "../src/v2/ui/editor-shortcuts";
import { fromRich, toRich } from "../src/v2/core/model";

test("mã khối giữ cấu trúc lồng nhau, thuộc tính, định dạng và dữ liệu plugin", () => {
  const source = [{
    type: "group", attrs: { title: "a-->b", lock: { move: true } },
    content: [
      { type: "paragraph", content: [{ type: "text", text: "a < b", marks: [{ type: "bold" }] }] },
      { type: "image", attrs: { src: "/image.png" } },
      { type: "plugin/widget", attrs: { key: 42 } },
      { type: "customHtml", attrs: { html: "<section>Chữ</section>" } },
    ],
  }];
  assert.deepEqual(blocksFromCode(blocksToCode(source.map(fromRich))).map(toRich), source);
});

test("mã bị hỏng giữ nguyên cả chữ và markup trong khối HTML", () => {
  const broken = '<!-- ecx:paragraph {"inline":[]} -->\n<p>Chữ chưa đóng thẻ';
  assert.deepEqual(blocksFromCode(broken).map(toRich), [{ type: "customHtml", attrs: { html: broken } }]);
  assert.deepEqual(blocksFromCode(`${broken}\n\n<!-- ecx:image /-->`).map((b) => b.type), ["customHtml", "image"]);
  const invalid = '<!-- ecx:image {"raw":[null]} /-->';
  assert.deepEqual(blocksFromCode(invalid).map(toRich), [{ type: "customHtml", attrs: { html: invalid } }]);
});

test("Markdown nhận tiêu đề, danh sách, trích dẫn, đoạn mã và định dạng chữ", () => {
  const input = "# Tiêu đề\n\n- **Đậm** và *nghiêng*\n- [Trang](/trang) và `code`\n\n> Trích\n\n```js\n  x < 2\n```";
  const blocks = markdownToNodes(input, true);
  assert.deepEqual(blocks.map((b) => b.type), ["heading", "bulletList", "blockquote", "codeBlock"]);
  assert.equal(blocks[0].attrs?.level, 1);
  const marks = blocks[1].content?.flatMap((item) => item.content?.[0].content?.flatMap((node) => node.marks ?? []) ?? []);
  assert.deepEqual(marks?.map((m) => m.type), ["bold", "italic", "link", "code"]);
  assert.equal(blocks[3].content?.[0].text, "  x < 2");
  assert.deepEqual(markdownToNodes("Tên_có_gạch_dưới\nx < y", true), []);
});

test("chuyển vùng theo vòng và theo chiều ngược", () => {
  assert.equal(nextEditorRegion(-1, 3, false), 0);
  assert.equal(nextEditorRegion(-1, 3, true), 2);
  assert.equal(nextEditorRegion(2, 3, false), 0);
  assert.equal(nextEditorRegion(0, 3, true), 2);
});

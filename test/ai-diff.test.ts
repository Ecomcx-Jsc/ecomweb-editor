import { test } from "node:test";
import assert from "node:assert/strict";
import type { RichNode } from "@ecomcx/ecomweb-content";
import { applyTextProposal, diffWords, stripPlaceholders } from "../src/v2/text/ai-diff";
import { inlineNodes } from "../src/v2/core/markdown";

const link = { type: "link", attrs: { href: "/about", target: "_blank" } };
const bold = { type: "bold" };
const text = (value: string, marks?: RichNode["marks"]): RichNode => ({ type: "text", text: value, ...(marks ? { marks } : {}) });

test("diff giữ từ không đổi và khoảng trắng khi sửa một từ", () => {
  assert.deepEqual(diffWords("Đọc giơi thiệu.", "Đọc giới thiệu."), [
    { before: { from: 4, to: 8 }, after: { from: 4, to: 8 } },
  ]);
  assert.deepEqual(diffWords("a b", "a x b"), [
    { before: { from: 2, to: 2 }, after: { from: 2, to: 4 } },
  ]);
});

test("sửa vùng chọn giữ nguyên link, dấu đậm và chữ ngoài vùng", () => {
  const source = [text("Xem "), text("giơi", [link, bold]), text(" thiệu", [link]), text(" hôm nay", [{ type: "italic" }])];
  const result = applyTextProposal(source, 4, 14, [text("giới thiệu")]);
  assert.deepEqual(result.inline, [text("Xem "), text("giới", [link, bold]), text(" thiệu", [link]), source[3]]);
  assert.deepEqual(result.changes, [{ from: 4, to: 8, added: [text("giới", [link, bold])] }]);
});

test("chữ chèn dùng dấu liền trước, markdown thêm dấu và bỏ URL nguy hiểm", () => {
  assert.deepEqual(applyTextProposal([text("A", [link])], 0, 1, [text("A thêm")]).inline, [text("A thêm", [link])]);
  const result = applyTextProposal([text("A", [link])], 0, 1, inlineNodes("**A** [B](/new) [C](javascript:bad)"));
  assert.deepEqual(result.inline[0], text("A ", [link, bold]));
  assert.ok(inlineNodes("[B](/new)")[0].marks?.some((m) => m.attrs?.href === "/new"));
  assert.equal(inlineNodes("[C](javascript:bad)")[0].marks, undefined);
});

test("sửa trên đoạn chữ: không để [CẦN: …] trong bài (plan 78 mục 10)", () => {
  assert.equal(stripPlaceholders("Gọi [CẦN: số điện thoại] để đặt bàn, mở tới [CẦN KIỂM TRA PHÁP LÝ] 22h."), "Gọi để đặt bàn, mở tới 22h.");
  assert.equal(stripPlaceholders("## Giá\n\n- Trà [CẦN: giá]\n- Cà phê"), "## Giá\n\n- Trà\n- Cà phê");
  assert.equal(stripPlaceholders("Không có gì [đặc biệt]."), "Không có gì [đặc biệt].");
});

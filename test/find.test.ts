import assert from "node:assert/strict";
import { test } from "node:test";
import { countWords, findText } from "../src/v2/core/find";
import { makeBlock } from "../src/v2/core/model";
import { linkBefore } from "../src/v2/text/auto-link";
test("findText: ký tự đặc biệt tìm nguyên văn, thứ tự đọc, chữ rỗng không khớp", () => {
  const list = [makeBlock("group", {}, [makeBlock("paragraph", {}, "giá (1.000đ)")]), makeBlock("paragraph", {}, "1x000")];
  assert.equal(findText(list, "").length, 0);
  assert.deepEqual(findText(list, "1.000").map((h) => [h.from, h.to]), [[5, 10]]);
  assert.equal(findText(list, "(").length, 1);
  assert.equal(findText(list, "a-b/c]").length, 0);
});
test("linkBefore: chỉ địa chỉ chắc chắn; dấu câu cuối không thuộc địa chỉ", () => {
  assert.equal(linkBefore("xem https://a.vn/b?x=1.")?.href, "https://a.vn/b?x=1");
  assert.equal(linkBefore("(www.a.vn)")?.href, "https://www.a.vn");
  assert.equal(linkBefore("https://vi.wikipedia.org/wiki/A_(b)")?.href, "https://vi.wikipedia.org/wiki/A_(b)");
  assert.equal(linkBefore("gửi a.b@c.vn,")?.href, "mailto:a.b@c.vn");
  for (const s of ["a.vn", "https://", "www.", "1.000", "javascript:alert(1)"]) assert.equal(linkBefore(s), null, s);
});
test("countWords", () => { assert.equal(countWords([makeBlock("paragraph", {}, "Một  hai – ba."), makeBlock("group", {}, [makeBlock("heading", {}, "bốn")])]), 4); });

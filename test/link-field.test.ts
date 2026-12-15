import assert from "node:assert/strict";
import { test } from "node:test";
import { pickedOf, searchQueryOf } from "../src/v2/ui/link-field-logic";
test("searchQueryOf: chữ → từ khoá; URL / rỗng → null; bỏ '/' đầu", () => {
  assert.equal(searchQueryOf(" gioi thieu "), "gioi thieu");
  assert.equal(searchQueryOf("/gioi"), "gioi");
  assert.equal(searchQueryOf("https://a.vn"), null);
  assert.equal(searchQueryOf("  "), null);
});
test("pickedOf: thẻ chỉ hiện khi URL còn khớp gợi ý đã chọn (bỏ chọn / sửa tay → null)", () => {
  const hit = { title: "Giới thiệu", url: "/gioi-thieu" };
  assert.equal(pickedOf("/gioi-thieu", hit), hit);
  assert.equal(pickedOf("/khac", hit), null);
  assert.equal(pickedOf("", hit), null);
  assert.equal(pickedOf("/gioi-thieu", null), null);
});

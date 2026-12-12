import assert from "node:assert/strict";
import { test } from "node:test";
import { STYLE_CONTROL_IDS, controlFilter, styleGroups } from "../src/v2/ui/style-supports";

test("tab Kiểu dáng chỉ hiện nhóm khối hỗ trợ: ảnh nền cho khối chứa, khối lõi có bộ riêng, plugin tự khai", () => {
  const container = { name: "group", kind: "container" } as never;
  const text = { name: "paragraph", kind: "text" } as never;
  assert.ok(styleGroups("group", container).has("background"));
  assert.ok(!styleGroups("paragraph", text).has("background"));
  assert.ok(styleGroups("paragraph", text).has("typography"));
  assert.deepEqual([...styleGroups("spacer")], ["spacing", "visibility"]);
  assert.ok(!styleGroups("image").has("typography"));
  const plugin = { name: "acme-card", kind: "atom", supports: { style: ["color", "nonsense", "border"] } } as never;
  assert.deepEqual([...styleGroups("acme-card", plugin)], ["color", "border"]);
  assert.ok(!styleGroups("button").has("color") && styleGroups("button").has("typography")); // màu nút: mục Nút riêng
});

test("nơi dùng ẩn bớt ô của bảng tinh chỉnh: cả trình soạn + từng loại khối, ẩn mục thì ẩn ô trong mục", () => {
  // Không khai → hiện đủ (dự án đang dùng không đổi gì)
  const all = controlFilter();
  assert.ok(STYLE_CONTROL_IDS.every((id) => all(id)));
  assert.equal(new Set(STYLE_CONTROL_IDS).size, STYLE_CONTROL_IDS.length, "mã không trùng");
  const block = { name: "acme", kind: "text", supports: { hideControls: ["zIndex"] } } as never;
  const allow = controlFilter(["overlay", "advanced", "writingMode"], block);
  assert.ok(!allow("overlay") && !allow("writingMode") && !allow("zIndex"));
  assert.ok(!allow("anchor") && !allow("className"), "ẩn mục Nâng cao → ẩn neo / class");
  assert.ok(allow("fontSize") && allow("background") && allow("order"));
  // Khối khác không bị ẩn ô riêng của "acme"
  assert.ok(controlFilter(["overlay"], { name: "p", kind: "text" } as never)("zIndex"));
  assert.ok(!controlFilter(["typography"])("lineHeight"), "ẩn mục Kiểu chữ → ẩn giãn dòng");
});

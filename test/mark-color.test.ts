import assert from "node:assert/strict";
import { test } from "node:test";
import { inlineSchema } from "../src/v2/text/rich-schema";

test("màu chữ / nền chữ trong khung soạn: chuỗi chèn thêm khai báo hoặc tải địa chỉ ngoài không thành style", () => {
  const style = (type: string, color: string) => JSON.stringify(inlineSchema.marks[type].spec.toDOM!(inlineSchema.marks[type].create({ color }), true));
  for (const type of ["highlight", "textStyle"]) {
    for (const bad of ["red;position:fixed;inset:0", "url(https://x.test/a.png)"]) assert.ok(!style(type, bad).includes("style"), bad);
    for (const ok of ["#f26251", "var(--ecx-color-primary, #1a597b)"]) assert.ok(style(type, ok).includes(ok), ok);
  }
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { registerCoreBindingSources, bindingSource } from "../src/v2/core/bindings";

test("EDITOR-2: binding preview dùng sample khi chưa có dữ liệu thật", () => {
  registerCoreBindingSources("vi");
  const site = bindingSource("core/site");
  assert.equal(site?.sample?.({ field: "title" }), "Tên website của bạn");
  assert.equal(site?.sample?.({ field: "tagline" }), "Mô tả ngắn về website");
});

test("EDITOR-3: handler resize không đọc target như Node", () => {
  const source = readFileSync("src/v2/ui/toolbar.tsx", "utf8");
  assert.match(source, /const away = \(\) => setOpen\(false\)/);
});

test("EDITOR-7 và A11Y-5: có nhánh thay khối bằng ký tự và tiêu đề là h1 thật, không còn textarea", () => {
  const canvas = readFileSync("src/v2/canvas/canvas.tsx", "utf8");
  assert.match(canvas, /store\.replace\(ids\[0\], \[next\]/);
  const title = readFileSync("src/v2/ui/doc-title.tsx", "utf8");
  assert.doesNotMatch(title, /<textarea|ecx-doc-title-input/);
  assert.match(title, /<h1 ref=\{ref\} className=\{\["ecx-doc-title", host\.titleClassName\]/);
  assert.match(title, /contentEditable="plaintext-only"/);
});

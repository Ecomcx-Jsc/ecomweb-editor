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

test("EDITOR-7 và A11Y-5: có nhánh thay khối bằng ký tự và không bọc textarea bằng h1", () => {
  const canvas = readFileSync("src/v2/canvas/canvas.tsx", "utf8");
  assert.match(canvas, /store\.replace\(ids\[0\], \[next\]/);
  const title = readFileSync("src/v2/ui/doc-title.tsx", "utf8");
  assert.doesNotMatch(title, /<h1 className="ecx-doc-title">/);
  assert.match(title, /className=\{\["ecx-doc-title", titleClass\]\.filter\(Boolean\)\.join\(" "\)\} role="heading" aria-level=\{1\}>/);
});

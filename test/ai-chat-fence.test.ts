import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";

/** Hàng rào plan 89: trình soạn không biết nơi dùng là ai. Test chạy từ gốc gói (npm test). */
const src = path.resolve("src");
const walk = (dir: string): string[] => readdirSync(dir).flatMap((name) => {
  const file = path.join(dir, name);
  return statSync(file).isDirectory() ? walk(file) : [file];
});
const read = (file: string) => readFileSync(file, "utf8");

test("src không nhắc địa chỉ API, đăng nhập hay router của nơi dùng", () => {
  assert.ok(existsSync(src));
  const bad = walk(src).flatMap((file) => ["/admin/", "/api/admin", "react-router", "authStore"]
    .filter((word) => read(file).includes(word)).map((word) => `${path.relative(src, file)}: ${word}`));
  assert.deepEqual(bad, []);
});

test("src/v2/ai chỉ import trong gói hoặc gói đã khai trong package.json", () => {
  const pkg = JSON.parse(read("package.json")) as { dependencies: object; peerDependencies: object };
  const declared = Object.keys({ ...pkg.dependencies, ...pkg.peerDependencies });
  const bad: string[] = [];
  for (const file of walk(path.join(src, "v2/ai"))) {
    for (const match of read(file).matchAll(/(?:\bfrom\s+|\bimport\s*\(\s*|^\s*import\s+)["']([^"']+)["']/gm)) {
      const spec = match[1];
      const inside = spec.startsWith(".") && path.resolve(path.dirname(file), spec).startsWith(src + path.sep);
      if (!inside && !declared.some((name) => spec === name || spec.startsWith(`${name}/`))) bad.push(`${path.relative(src, file)}: ${spec}`);
    }
  }
  assert.deepEqual(bad, []);
});

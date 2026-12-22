// Sinh ai-contract.json (plan 81 lớp 2): mỗi loại khối × mỗi ô × giá trị mẫu + mọi lệnh. Máy chủ (C#) phải nhận từng dòng.
import { build } from "esbuild";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
mkdirSync(path.join(root, "node_modules", ".cache"), { recursive: true });
const out = mkdtempSync(path.join(root, "node_modules", ".cache", "ai-contract-"));
try {
  const file = path.join(out, "contract.mjs");
  await build({
    stdin: { contents: 'export { contractFile } from "./src/v2/ai/contract";', resolveDir: root, loader: "ts" },
    bundle: true, platform: "node", format: "esm", outfile: file, jsx: "automatic", packages: "external", loader: { ".css": "empty" }, logLevel: "warning",
  });
  const { contractFile } = await import(file);
  writeFileSync(path.join(root, "ai-contract.json"), contractFile());
} finally { rmSync(out, { recursive: true, force: true }); }

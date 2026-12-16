import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
export const THEME_DIR = path.resolve(here, "../../core/ecomweb/storage/extensions/themes/ecomcx-theme");
const FRONTEND = path.resolve(here, "../../core/ecomweb/frontend");

/**
 * CSS thật của theme Tailwind (ecomcx-theme): `css/globals.css` của theme biên dịch bằng Tailwind v4 của core, quét class trong
 * templates/single.tsx — cùng đường biên dịch website dùng (không có plugin typography trong repo → `prose` chỉ có luật của theme).
 */
export async function buildThemeCss(): Promise<string> {
  const req = createRequire(path.join(FRONTEND, "package.json"));
  const { compile } = req("@tailwindcss/node") as { compile(css: string, o: { base: string; onDependency(p: string): void }): Promise<{ build(c: string[]): string }> };
  const source = readFileSync(path.join(THEME_DIR, "css/globals.css"), "utf8").replace(/@plugin\s+"@tailwindcss\/typography";\s*/, "");
  const compiler = await compile(source, { base: FRONTEND, onDependency() {} });
  const tsx = readFileSync(path.join(THEME_DIR, "templates/single.tsx"), "utf8");
  const candidates = [...new Set(tsx.match(/[^\s"'`{}<>()]+/g) ?? [])];
  // styles.css của theme (main1.css, styles-ecomcx.css ghép thẳng; bỏ @import mạng để test chạy offline)
  const plain = ["css/main1.css", "css/styles-ecomcx.css", "styles.css"].map((f) => readFileSync(path.join(THEME_DIR, f), "utf8").replace(/@import[^;]+;/g, "")).join("\n");
  return compiler.build(candidates) + "\n" + plain;
}

/** Ghi CSS vào playground/public để khung soạn nạp như CSS website (cùng nguồn gốc → đọc được để viết lại phạm vi). */
export async function writeThemeCss(name: string): Promise<{ css: string; url: string }> {
  const css = await buildThemeCss();
  const dir = path.resolve(here, "../playground/public");
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, name), css);
  return { css, url: `/${name}` };
}

/** Tailwind v4 mặc định (preflight + utility) biên dịch từ chính các class có trong `html` — dựng CSS cho fixture, không cần theme thật trên đĩa. */
export async function buildTailwindFor(html: string): Promise<string> {
  const req = createRequire(path.join(FRONTEND, "package.json"));
  const { compile } = req("@tailwindcss/node") as { compile(css: string, o: { base: string; onDependency(p: string): void }): Promise<{ build(c: string[]): string }> };
  const compiler = await compile('@import "tailwindcss";', { base: FRONTEND, onDependency() {} });
  const classes = [...html.matchAll(/class="([^"]*)"/g)].flatMap((m) => m[1].split(/\s+/)).filter(Boolean);
  return compiler.build([...new Set(classes)]);
}

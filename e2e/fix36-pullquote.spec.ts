import { expect, test } from "@playwright/test";
import { renderToStaticMarkup } from "react-dom/server";
import { writeFileSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { canvas, open } from "./helpers";
import { loadSiteRenderer } from "./site-render";
import { W13_ALL } from "./fixtures/w13-themes";
import { FULL_DOC, FULL_KEYS } from "./fixtures/w13-content";

/** fix36 — Trích nổi bật (blockquote kiểu pullquote): khung soạn = website (cao/rộng/màu/viền ±1px), sáng + tối + đổi màu thương hiệu. */
const here = path.dirname(fileURLToPath(import.meta.url));
const PUB = path.resolve(here, "../playground/public");
const contentCss = readFileSync(path.resolve(here, "../node_modules/@ecomcx/ecomweb-content/style.css"), "utf8");
const theme = W13_ALL.find((t) => t.name === "cms-default")!;
const BUILDER = path.resolve(here, "../../core/ecomweb/frontend/themes/ecomweb-builder");
const builderEditorCss = readFileSync(path.join(BUILDER, "editor.css"), "utf8");
const q = (cls: string, text: string, extra: Record<string, unknown> = {}, cite?: string) => ({ type: "blockquote", attrs: { className: cls, blockStyle: "pullquote", ...(cite ? { citation: cite } : {}), ...extra }, content: [{ type: "paragraph", content: [{ type: "text", text }] }] });
const P = (t: string) => ({ type: "paragraph", content: [{ type: "text", text: t }] });
const DOC = { type: "doc", content: [P("Mở đầu"), q("w36-a", "Câu trích nổi bật ngắn.", {}, "Nguyễn An"), q("w36-b", "Một câu trích dài hơn để xuống dòng trên màn hình điện thoại và kiểm tra chiều cao khối ổn định."), q("w36-wide", "Trích rộng.", { align: "wide" }, "Bình"), q("w36-left", "Trích nổi bên trái.", { align: "left" }, "Chi"), P("Đoạn chạy quanh khối nổi bên trái, đủ dài để bao quanh phần trích nổi."), q("w36-right", "Trích nổi bên phải.", { align: "right" }), P("Đoạn chạy quanh khối nổi bên phải."), { type: "paragraph", attrs: { className: "w36-last" }, content: [{ type: "text", text: "Kết" }] }] };
const KEYS = ["a", "b", "wide", "left", "right"];
const MEASURE = `([root, keys]) => { const o = {}; for (const k of keys) { const el = root.querySelector('.w36-' + k); if (!el) { o[k] = null; continue; } const r = el.getBoundingClientRect(), cs = getComputedStyle(el), c = el.querySelector('cite'), cr = c ? c.getBoundingClientRect() : null;
  o[k] = { h: +r.height.toFixed(1), w: +r.width.toFixed(1), fs: cs.fontSize, ta: cs.textAlign, color: cs.color, bt: cs.borderTopWidth + ' ' + cs.borderTopColor, bb: cs.borderBottomWidth + ' ' + cs.borderBottomColor, bl: cs.borderLeftWidth, pad: cs.paddingTop, fl: cs.float, citeH: cr ? +cr.height.toFixed(1) : null, citeColor: c ? getComputedStyle(c).color : null }; } return o; }`;

const VARIANTS: Array<[string, string]> = [
  ["sang", ":root{--ecx-color-link:#1d4ed8;--ecx-color-border:#e2e8f0}"],
  ["toi", ":root{--ecx-color-link:#60a5fa;--ecx-color-border:#334155;--ecx-color-background:#0b1220;--ecx-color-text:#e2e8f0;--ecx-color-muted:#94a3b8}"],
  ["thuonghieu", ":root{--ecx-color-link:#dc2626;--ecx-color-border:#e2e8f0}"],
];
for (const VW of [1440, 768, 390]) for (const [vn, TOK] of VARIANTS) test(`fix36: trích nổi bật khung soạn = website (${vn}, ${VW})`, async ({ page, browser }) => {
  test.setTimeout(120_000);
  const renderContent = await loadSiteRenderer(true);
  const raw = renderToStaticMarkup(await renderContent({ version: 1, blocks: [{ id: "m", type: "richtext", data: DOC }] }, { site: { name: "T", url: "https://example.com", locale: "vi" }, resolve: { shortcode: async () => null, block: async () => null } } as never) as never);
  const blockCss = [...raw.matchAll(/<style data-ecx-styles[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join("\n");
  const body = raw.replace(/<style data-ecx-styles[^>]*>[\s\S]*?<\/style>/g, "");
  writeFileSync(path.join(PUB, "_w36-content.css"), contentCss);
  await page.addInitScript((d) => { (window as unknown as { __INJECT_DOC__: unknown }).__INJECT_DOC__ = d; }, DOC);
  const html = theme.page("post", body, "Tiêu đề");
  const frontCss = `${TOK}${theme.css}\n${blockCss}\nbody{text-rendering:geometricPrecision}`;
  const editCss = `${TOK}${builderEditorCss}\n${blockCss}\nbody{text-rendering:geometricPrecision}`;
  writeFileSync(path.join(PUB, `_w36-${vn}-edit.css`), editCss);
  await page.setViewportSize({ width: VW, height: 1000 });
  const qs = new URLSearchParams({ bare: "1", cssUrl: `/_w36-${vn}-edit.css,/_w36-content.css`, title: "1", titleText: "Tiêu đề", contentClass: theme.contentClass ?? "entry-content", titleClass: "editor-title", contentWidth: theme.contentWidth ?? "760px", declared: "1" });
  await page.goto(`/?${qs}`);
  await expect(canvas(page).locator(".ecx-canvas-root .w36-last")).toBeVisible();
  await page.waitForTimeout(600);
  const frameW = await page.locator("iframe[data-ecx-canvas]").evaluate((f) => (f as HTMLIFrameElement).contentDocument!.documentElement.clientWidth);
  const edit = await canvas(page).locator(".ecx-canvas-root").evaluate((root, a) => (0, eval)(a[0] as string)([root, a[1]]), [MEASURE, KEYS] as never) as Record<string, Record<string, unknown> | null>;
  const fp = await browser.newPage({ viewport: { width: frameW, height: 1000 } });
  await fp.setContent(html.replace(/<head>/, `<head><style>${contentCss}</style><style>${frontCss}</style>`));
  await fp.waitForTimeout(300);
  const front = await fp.evaluate(([fn, keys]) => (0, eval)(fn as string)([document.querySelector(".ecx-content"), keys]), [MEASURE, KEYS] as never) as typeof edit;
  await fp.close();
  const diffs: string[] = [];
  for (const k of KEYS) {
    const a = edit[k], b = front[k];
    if (!a || !b) { diffs.push(`${k}: thiếu ở ${a ? "website" : "editor"}`); continue; }
    for (const f of Object.keys(b)) { const x = a[f], y = b[f]; if (!(typeof x === "number" && typeof y === "number" ? Math.abs(x - y) <= 1 : x === y)) diffs.push(`${k}.${f}: editor=${x} website=${y}`); }
  }
  console.log("FIX36 " + JSON.stringify({ edit: edit.a, front: front.a, diffs }));
  expect(diffs).toEqual([]);
  expect(String(front.a!.bt), "viền trên phải theo màu chủ đạo").toContain(vn === "thuonghieu" ? "rgb(220, 38, 38)" : vn === "toi" ? "rgb(96, 165, 250)" : "rgb(29, 78, 216)");
  expect(front.a!.ta).toBe("center");
});

test("fix36: chọn kiểu Trích nổi bật ở bảng thuộc tính → khung soạn đổi; menu độ rộng có Trái / Phải", async ({ page }) => {
  await open(page, "?doc=post");
  await page.evaluate(() => (window as any).__ecx.store.insert("root", null, 0, [{ id: "q1", type: "blockquote", attrs: {}, content: [{ id: "q1p", type: "paragraph", attrs: {}, inline: [{ type: "text", text: "Câu trích" }] }] }], { select: true }));
  await page.evaluate(() => (window as any).__ecx.store.select(["q1"]));
  const insp = page.locator(".ecx-inspector");
  await insp.getByRole("tab", { name: "Kiểu dáng" }).click();
  await expect(insp.getByText("Trích nổi bật").first()).toBeVisible();
  await insp.getByText("Trích nổi bật").first().click();
  await expect(canvas(page).locator("blockquote.ecx-is-pullquote")).toHaveCount(1);
  await page.locator('[data-ecx-width]').first().click();
  await expect(page.getByRole("menuitem", { name: /Nổi bên trái/ })).toBeVisible();
  await page.getByRole("menuitem", { name: /Nổi bên phải/ }).click();
  await expect(canvas(page).locator("blockquote.ecx-align-right")).toHaveCount(1);
});

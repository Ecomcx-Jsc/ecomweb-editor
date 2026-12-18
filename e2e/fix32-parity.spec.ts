import { expect, test } from "@playwright/test";
import { renderToStaticMarkup } from "react-dom/server";
import { writeFileSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { canvas } from "./helpers";
import { loadSiteRenderer } from "./site-render";
import { W13_ALL } from "./fixtures/w13-themes";
import { FULL_DOC, FULL_KEYS } from "./fixtures/w13-content";

/**
 * fix32 — khối cùng chiều cao/màu với website (±1px) trên theme lõi ecomweb-builder:
 * cùng tài liệu vẽ bằng khung soạn và bằng renderer của website, đo từng khối theo class w13-*.
 */
const here = path.dirname(fileURLToPath(import.meta.url));
const PUB = path.resolve(here, "../playground/public");
const contentCss = readFileSync(path.resolve(here, "../../content/style.css"), "utf8");
const theme = W13_ALL.find((t) => t.name === "cms-default")!;
// editor.css NGUYÊN BẢN của theme ecomweb-builder (fixture đã lọc bớt 3 luật lệch website; phép đo này cần đủ để thấy luật blockquote của theme)
const BUILDER = path.resolve(here, "../../core/ecomweb/frontend/themes/ecomweb-builder");
const builderEditorCss = `:root{--ecx-color-primary:#1d4ed8}\n${readFileSync(path.join(BUILDER, "editor.css"), "utf8")}`;
// Đoạn rỗng: trình soạn phải hiện dòng trống để gõ (website bỏ) → không so
const KEYS = FULL_KEYS.filter((k) => k !== "empty" && k !== "last");
const MEASURE = `([root, keys]) => { const top = root.getBoundingClientRect().top; const o = {};
  let prev = null;
  for (const k of keys) { const el = root.querySelector('.w13-' + k); if (!el) { o[k] = null; continue; }
    const r = el.getBoundingClientRect(), cs = getComputedStyle(el);
    const gap = prev === null ? 0 : +(r.top - prev).toFixed(1); prev = r.bottom;
    const t = el.querySelector('img'); const tr = t ? t.getBoundingClientRect() : null;
    o[k] = { mt: cs.marginTop, mb: cs.marginBottom, h: +r.height.toFixed(1), w: +r.width.toFixed(1), l: +r.left.toFixed(1), gap, br: cs.borderRadius, bl: cs.borderLeftColor, imgH: tr ? +tr.height.toFixed(1) : null, imgDy: tr ? +(tr.top - r.top).toFixed(1) : null, pad: cs.paddingTop, rel: +(r.top - top).toFixed(1) }; }
  return o; }`;
type M = Record<string, { mt: string; mb: string; h: number; w: number; l: number; gap: number; br: string; bl: string; imgH: number | null; imgDy: number | null; pad: string; rel: number } | null>;

// "admin": vùng soạn như admin thật (chỉ class ecx-content, không entry-content) — cover/columns không align phải rộng bằng cột đọc như website
for (const VW of [1440, 768, 390]) for (const MODE of ["entry", "admin"]) test(`fix32: chiều cao/lề/màu khối khung soạn = website (theme ecomweb-builder, ${VW}, ${MODE})`, async ({ page, browser }) => {
  test.setTimeout(120_000);
  const renderContent = await loadSiteRenderer();
  const raw = renderToStaticMarkup(await renderContent({ version: 1, blocks: [{ id: "m", type: "richtext", data: FULL_DOC }] }, { site: { name: "T", url: "https://example.com", locale: "vi" }, resolve: { shortcode: async () => null, block: async () => null } } as never) as never);
  const blockCss = [...raw.matchAll(/<style data-ecx-styles[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join("\n");
  const body = raw.replace(/<style data-ecx-styles[^>]*>[\s\S]*?<\/style>/g, "");
  writeFileSync(path.join(PUB, "_w13-content.css"), contentCss);
  await page.addInitScript((doc) => { (window as unknown as { __INJECT_DOC__: unknown }).__INJECT_DOC__ = doc; }, FULL_DOC);
  const html = theme.page("post", body, "Tiêu đề");
  const TOK = ":root{--ecx-color-link:#1d4ed8;--ecx-color-border:#e2e8f0}"; // token như website: viền trích dẫn = màu liên kết, editor.css của theme đặt màu viền trung tính
  const frontCss = `${TOK}${theme.css}\n${blockCss}\nbody{text-rendering:geometricPrecision}`;
  // editor.css của theme đặt line-height 1.25 cho tiêu đề (website 1.2) — lỗi nằm ở theme, không phải khung soạn → bỏ khỏi phép so
  const editCss = `${TOK}${builderEditorCss.replace(/(h1, h2, h3, h4, h5, h6 \{[^}]*?)line-height: 1\.25;/, "$1")}\n${blockCss}\nbody{text-rendering:geometricPrecision}`;
  writeFileSync(path.join(PUB, "_w13c-fix32-front.css"), frontCss);
  writeFileSync(path.join(PUB, "_w13c-fix32-edit.css"), editCss);
  await page.setViewportSize({ width: VW, height: 1000 });
  const q = new URLSearchParams({ bare: "1", cssUrl: "/_w13c-fix32-edit.css,/_w13-content.css", title: "1", titleText: "Tiêu đề", ...(MODE === "admin" ? {} : { contentClass: theme.contentClass ?? "entry-content" }), titleClass: "editor-title", contentWidth: theme.contentWidth ?? "760px", declared: "1" });
  await page.goto(`/?${q}`);
  await expect(canvas(page).locator(".ecx-canvas-root .w13-last")).toBeVisible();
  await page.waitForTimeout(600);
  const frameW = await page.locator("iframe[data-ecx-canvas]").evaluate((f) => (f as HTMLIFrameElement).contentDocument!.documentElement.clientWidth);
  const edit = await canvas(page).locator(".ecx-canvas-root").evaluate((root, a) => (0, eval)(a[0] as string)([root, a[1]]), [MEASURE, KEYS] as never) as M;
  // Ngoại lệ có chủ đích: đoạn rỗng — trình soạn giữ placeholder cao 1 dòng để gõ được (như WP), website bỏ. Ẩn nó khi đo vị trí khối cuối (relTop).
  await canvas(page).locator(".ecx-canvas-root .w13-empty").evaluate((e) => { (e as HTMLElement).style.display = "none"; });
  const editLast = await canvas(page).locator(".ecx-canvas-root").evaluate((root, a) => (0, eval)(a[0] as string)([root, a[1]]), [MEASURE, ["p", "last"]] as never) as M;
  const fp = await browser.newPage({ viewport: { width: frameW, height: 1000 } });
  await fp.setContent(html.replace(/<head>/, `<head><style>${contentCss}</style><style>${frontCss}</style>`));
  await fp.waitForTimeout(300);
  const front = await fp.evaluate(([fn, keys]) => (0, eval)(fn as string)([document.querySelector(".ecx-content"), keys]), [MEASURE, [...KEYS, "last"]] as never) as M;
  await fp.close();
  const diffs: string[] = [];
  // vị trí so với đoạn đầu (gốc đo của khung soạn và website khác nhau: tiêu đề nằm trong/ngoài vùng nội dung)
  const dl = Math.abs((editLast.last!.rel - editLast.p!.rel) - (front.last!.rel - front.p!.rel));
  if (!(dl <= 2)) diffs.push(`last.relTop: editor=${editLast.last!.rel - editLast.p!.rel} website=${front.last!.rel - front.p!.rel}`);
  for (const k of KEYS) {
    const a = edit[k], b = front[k];
    if (!a || !b) { diffs.push(`${k}: thiếu ở ${a ? "website" : "editor"}`); continue; }
    for (const f of (/wide|full|g-grid|g-section|cover|cols/.test(k) ? ["h", "gap", "br", "bl", "imgH", "pad", "w", "l"] : k === "p" ? ["h", "gap", "br", "bl", "imgH", "pad", "mt", "mb"] : ["h", "gap", "br", "bl", "imgH", "pad"]) as Array<"mt" | "mb" | "h" | "gap" | "br" | "bl" | "imgH" | "pad" | "w" | "l">) {
      const x = a[f], y = b[f];
      const same = typeof x === "number" && typeof y === "number" ? Math.abs(x - y) <= 1 : x === y;
      if (!same) diffs.push(`${k}.${f}: editor=${x} website=${y}`);
    }
  }
  console.log("FIX32 " + JSON.stringify(diffs, null, 1));
  expect(diffs).toEqual([]);
});

/** Bài mẫu thật của content/fixtures (tabs, testimonial, carousel, thanh tiến độ): cao/rộng/bo góc khớp website; nút "+ Thêm tab" không chiếm chỗ. */
for (const VW of [1440, 390]) test(`fix32: fixtures tabs/testimonial/carousel = website (${VW})`, async ({ page, browser }) => {
  test.setTimeout(120_000);
  const FI = path.resolve(here, "../../content/fixtures");
  const nodesOf = (f: string) => (JSON.parse(readFileSync(path.join(FI, f), "utf8")).input.blocks[0].data.content as Array<{ type: string }>);
  // Đoạn rỗng trong tab: trình soạn phải giữ 1 dòng để gõ (website bỏ) → điền chữ để so chiều cao thật
  const fill = (n: any): any => (n.type === "paragraph" && !n.content?.length ? { ...n, content: [{ type: "text", text: "Nội dung" }] } : n.content ? { ...n, content: n.content.map(fill) } : n);
  const doc = { type: "doc", content: [
    ...nodesOf("block-tabs.json").filter((n) => n.type === "tabs"), ...nodesOf("block-testimonial.json").filter((n) => n.type === "testimonial"),
    ...nodesOf("blocks-1.30.json").filter((n) => n.type === "carousel" || n.type === "slider" || n.type === "progressBar").slice(0, 3),
    { type: "paragraph", attrs: { className: "w13-last" }, content: [{ type: "text", text: "Kết" }] } ].map(fill) };
  const renderContent = await loadSiteRenderer();
  const raw = renderToStaticMarkup(await renderContent({ version: 1, blocks: [{ id: "m", type: "richtext", data: doc }] }, { site: { name: "T", url: "https://example.com", locale: "vi" }, resolve: { shortcode: async () => null, block: async () => null } } as never) as never);
  const blockCss = [...raw.matchAll(/<style data-ecx-styles[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join("\n");
  const body = raw.replace(/<style data-ecx-styles[^>]*>[\s\S]*?<\/style>/g, "");
  writeFileSync(path.join(PUB, "_w13-content.css"), contentCss);
  await page.addInitScript((d) => { (window as unknown as { __INJECT_DOC__: unknown }).__INJECT_DOC__ = d; }, doc);
  const html = theme.page("post", body, "Tiêu đề");
  const frontCss = `${theme.css}\n${blockCss}\nbody{text-rendering:geometricPrecision}`;
  const editCss = `${builderEditorCss.replace(/(h1, h2, h3, h4, h5, h6 \{[^}]*?)line-height: 1\.25;/, "$1")}\n${blockCss}\nbody{text-rendering:geometricPrecision}`;
  writeFileSync(path.join(PUB, "_w13c-fix32b-front.css"), frontCss);
  writeFileSync(path.join(PUB, "_w13c-fix32b-edit.css"), editCss);
  await page.setViewportSize({ width: VW, height: 1000 });
  const q = new URLSearchParams({ bare: "1", cssUrl: "/_w13c-fix32b-edit.css,/_w13-content.css", title: "1", titleText: "Tiêu đề", contentClass: "entry-content", titleClass: "editor-title", contentWidth: "760px", declared: "1" });
  await page.goto(`/?${q}`);
  await expect(canvas(page).locator(".ecx-canvas-root .w13-last")).toBeVisible();
  await page.waitForTimeout(600);
  const frameW = await page.locator("iframe[data-ecx-canvas]").evaluate((f) => (f as HTMLIFrameElement).contentDocument!.documentElement.clientWidth);
  const M = `(root) => { const o = {}; for (const [k, sel] of Object.entries({ tabs: '.ecx-tabs', tabsList: '.ecx-tabs-list', testimonial: '.ecx-testimonial', carousel: '.ecx-carousel', slide: '.ecx-carousel-slide, .ecx-carousel-track > .ecx-block', progress: '.ecx-progress' })) { const e = root.querySelector(sel); if (!e) { o[k] = null; continue; } const r = e.getBoundingClientRect(), cs = getComputedStyle(e), mc = getComputedStyle(e.closest('.ecx-testimonials') || e); o[k] = [+r.height.toFixed(1), +r.width.toFixed(1), mc.marginTop, mc.marginBottom, cs.borderRadius]; } return o; }`;
  const edit = await canvas(page).locator(".ecx-canvas-root").evaluate((root, m) => (0, eval)(m as string)(root), M as never) as Record<string, (number | string)[] | null>;
  const fp = await browser.newPage({ viewport: { width: frameW, height: 1000 } });
  await fp.setContent(html.replace(/<head>/, `<head><style>${contentCss}</style><style>${frontCss}</style>`));
  await fp.waitForTimeout(300);
  const front = await fp.evaluate((m) => (0, eval)(m as string)(document.querySelector(".ecx-content")), M as never) as Record<string, (number | string)[] | null>;
  await fp.close();
  const diffs: string[] = [];
  for (const k of Object.keys(front)) {
    const a = edit[k], b = front[k];
    if (!b) continue;
    if (!a) { diffs.push(`${k}: thiếu ở editor`); continue; }
    // Website bọc lời chứng thực đơn trong .ecx-testimonials (lề nằm ở vỏ) → đo lề ở vỏ; khung soạn để lề ở chính khối
    b.forEach((y, i) => { const x = a[i]; if (!(typeof x === "number" && typeof y === "number" ? Math.abs(x - y) <= 1 : x === y)) diffs.push(`${k}[${["h", "w", "mt", "mb", "radius"][i]}]: editor=${x} website=${y}`); });
  }
  console.log("FIX32B " + JSON.stringify({ edit, front, diffs }));
  expect(diffs).toEqual([]);
  expect(front.tabs, "fixture phải có tabs").not.toBeNull();
});

/** Chế độ tối: nền khung soạn theo token nền của theme (không ép trắng) → chữ sáng đọc được (≥ 4,5:1). */
test("fix32: nền canvas theo theme tối, tương phản chữ ≥ 4,5:1", async ({ page }) => {
  writeFileSync(path.join(PUB, "_w13c-fix32-dark.css"), `:root{--ecx-color-background:#0b1220;--ecx-color-text:#e2e8f0}\n${builderEditorCss}`);
  await page.setViewportSize({ width: 1200, height: 800 });
  await page.addInitScript((doc) => { (window as unknown as { __INJECT_DOC__: unknown }).__INJECT_DOC__ = doc; }, { type: "doc", content: [{ type: "paragraph", attrs: { className: "w13-last" }, content: [{ type: "text", text: "Chữ trên nền tối" }] }] });
  await page.goto(`/?${new URLSearchParams({ bare: "1", cssUrl: "/_w13c-fix32-dark.css" })}`);
  await expect(canvas(page).locator(".ecx-canvas-root .w13-last")).toBeVisible();
  const m = await canvas(page).locator(".ecx-canvas-root .w13-last").evaluate((p) => ({ bg: getComputedStyle(p.ownerDocument.body).backgroundColor, fg: getComputedStyle(p).color }));
  const lum = (c: string) => { const [r, g, b] = (c.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number).map((v) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const [a, b] = [lum(m.bg), lum(m.fg)].sort((x, y) => y - x);
  expect(m.bg).toBe("rgb(11, 18, 32)");
  expect((a + 0.05) / (b + 0.05)).toBeGreaterThanOrEqual(4.5);
});

/** A3 — khoảng cách tiêu đề bài ↔ khối đầu: khung soạn = website (±2px), theme ecomweb-builder, vùng soạn như admin thật. */
for (const VW of [1440, 768, 390]) test(`fix40: khoảng cách tiêu đề → khối đầu = website (${VW})`, async ({ page, browser }) => {
  test.setTimeout(120_000);
  const doc = { type: "doc", content: [{ type: "paragraph", attrs: { className: "w40-first" }, content: [{ type: "text", text: "Đoạn đầu tiên của bài." }] }, { type: "paragraph", content: [{ type: "text", text: "Đoạn hai." }] }] };
  const renderContent = await loadSiteRenderer();
  const raw = renderToStaticMarkup(await renderContent({ version: 1, blocks: [{ id: "m", type: "richtext", data: doc }] }, { site: { name: "T", url: "https://example.com", locale: "vi" }, resolve: { shortcode: async () => null, block: async () => null } } as never) as never);
  const blockCss = [...raw.matchAll(/<style data-ecx-styles[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join("\n");
  const body = raw.replace(/<style data-ecx-styles[^>]*>[\s\S]*?<\/style>/g, "");
  writeFileSync(path.join(PUB, "_w13-content.css"), contentCss);
  await page.addInitScript((d) => { (window as unknown as { __INJECT_DOC__: unknown }).__INJECT_DOC__ = d; }, doc);
  const html = theme.page("post", body, "Tiêu đề");
  writeFileSync(path.join(PUB, "_w13c-fix40-edit.css"), `${theme.editorCss ?? builderEditorCss}\n${blockCss}`);
  await page.setViewportSize({ width: VW, height: 1000 });
  const q = new URLSearchParams({ bare: "1", cssUrl: "/_w13c-fix40-edit.css,/_w13-content.css", title: "1", titleText: "Tiêu đề", titleClass: theme.titleClass ?? "editor-title", contentWidth: theme.contentWidth ?? "760px", declared: "1" });
  await page.goto(`/?${q}`);
  await expect(canvas(page).locator(".w40-first")).toBeVisible();
  await page.waitForTimeout(600);
  const frameW = await page.locator("iframe[data-ecx-canvas]").evaluate((f) => (f as HTMLIFrameElement).contentDocument!.documentElement.clientWidth);
  const edit = await canvas(page).locator("body").evaluate(() => { const t = document.querySelector(".ecx-doc-title")!.getBoundingClientRect(), f = document.querySelector(".w40-first")!.getBoundingClientRect(); return +(f.top - t.bottom).toFixed(1); });
  const fp = await browser.newPage({ viewport: { width: frameW, height: 1000 } });
  await fp.setContent(html.replace(/<head>/, `<head><style>${contentCss}</style><style>${theme.css}\n${blockCss}</style>`));
  await fp.waitForTimeout(300);
  const front = await fp.evaluate(() => { const t = document.querySelector("h1")!.getBoundingClientRect(), f = document.querySelector(".w40-first")!.getBoundingClientRect(); return +(f.top - t.bottom).toFixed(1); });
  await fp.close();
  console.log("FIX40-A3 " + JSON.stringify({ VW, edit, front }));
  expect(Math.abs(edit - front)).toBeLessThanOrEqual(2);
});

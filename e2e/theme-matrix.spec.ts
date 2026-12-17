import { expect, test } from "@playwright/test";
import { renderToStaticMarkup } from "react-dom/server";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { editorColumn } from "../../core/ecomweb/admin/src/lib/content-width.ts";
import { canvas } from "./helpers";
import { loadSiteRenderer } from "./site-render";
import { buildTailwindFor } from "./theme-css";
import { COMMON_DOC, THEMES } from "./fixtures/themes";

/**
 * Ma trận parity: mỗi theme × mẫu trang (bài / toàn bề rộng) × khổ màn hình. Trang website dựng từ chính renderer của theme-sdk + chuỗi tổ tiên của
 * theme; khung soạn mở với editor.css + class do theme khai (theme.json › editor). So vị trí / bề rộng (±1px) và computed style từng khối.
 */
const here = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(here, "../test-results");
const contentCss = readFileSync(path.resolve(here, "../../content/style.css"), "utf8");
const TITLE = "Tiêu đề bài thử nghiệm";
const VIEWPORTS = [1440, 1920, 1280, 768, 390];
const PROPS = ["font-family", "font-size", "font-weight", "line-height", "color", "margin-top", "margin-bottom", "margin-left", "padding-top", "padding-left", "background-color", "border-top-width", "border-top-color", "border-left-width", "display"];
const TARGETS: Array<[string, string]> = [["open", ".t-open"], ["h2", "h2"], ["wide", ".t-wide"], ["card1", ".t-wide > .card:first-child"], ["card3", ".t-wide > .card:last-child"], ["row", ".t-row"], ["cell1", ".t-cell"], ["img", "img"], ["list", "ul"], ["li", "ul li"], ["quote", "blockquote"], ["last", ".t-last"]];

const MEASURE = `([root, title, targets, props]) => {
  const top0 = root.querySelector(".t-open").getBoundingClientRect().top;
  const read = (el, rel) => { if (!el) return null; const r = el.getBoundingClientRect(), cs = getComputedStyle(el); const o = { left: Math.round(r.left * 10) / 10, width: Math.round(r.width * 10) / 10, dy: Math.round((r.top - top0) * 10) / 10, height: Math.round(r.height * 10) / 10 }; for (const p of props) o[p] = cs.getPropertyValue(p); return o; };
  const out = { title: read(title) };
  for (const [name, sel] of targets) out[name] = read(root.querySelector(sel));
  out.root = (() => { const r = root.getBoundingClientRect(); return { left: r.left, width: r.width }; })();
  return out;
}`;
type M = Record<string, Record<string, number | string> | null>;

for (const theme of THEMES) {
  test(`parity ${theme.name}`, async ({ page, browser }) => {
    test.setTimeout(240_000);
    mkdirSync(path.join(OUT, "parity"), { recursive: true });
    mkdirSync(path.join(OUT, "parity-matrix.d"), { recursive: true });
    const renderContent = await loadSiteRenderer();
    const raw = renderToStaticMarkup(await renderContent({ version: 1, blocks: [{ id: "m", type: "richtext", data: COMMON_DOC }] }, { site: { name: "T", url: "https://example.com", locale: "vi" }, resolve: { shortcode: async () => null, block: async () => null } } as never) as never);
    // Kiểu của khối nằm trong <style data-ecx-styles> đứng đầu nội dung; trên trang thật nó thuộc <head> (không làm lệch :first-child)
    const blockCss = [...raw.matchAll(/<style data-ecx-styles[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join("\n");
    const body = raw.replace(/<style data-ecx-styles[^>]*>[\s\S]*?<\/style>/g, "");
    writeFileSync(path.resolve(here, "../playground/public/_theme-content.css"), contentCss);
    await page.addInitScript((doc) => { (window as unknown as { __INJECT_DOC__: unknown }).__INJECT_DOC__ = doc; }, COMMON_DOC);
    const cells: Array<{ theme: string; template: string; viewport: number; pass: boolean; knownGap?: string; diffs: string[]; image: string }> = [];

    for (const kind of ["post", "wide"] as const) {
      const html = theme.page(kind, body, TITLE);
      const css = (theme.tailwind ? await buildTailwindFor(html) : "") + "\n" + theme.css + "\n" + blockCss + "\nbody{text-rendering:geometricPrecision}"; // khung soạn thu nhỏ bằng transform: bỏ hinting để chữ ngắt dòng như trang thật
      const file = `_fx-${theme.name}-${kind}.css`;
      // editor.css = CSS website (case a) trừ khi theme tự viết riêng (editorCss)
      writeFileSync(path.resolve(here, "../playground/public", file), theme.editorCss ? (theme.tailwind ? await buildTailwindFor(html) : "") + "\n" + theme.editorCss + "\n" + blockCss : css);
      const column = editorColumn(kind, { editingWidth: theme.contentWidth });
      for (const vw of VIEWPORTS) {
        await page.setViewportSize({ width: vw, height: 1100 });
        const q = new URLSearchParams({ title: "x", titleText: TITLE, cssUrl: `/${file},/_theme-content.css`, bare: "1", ...(theme.contentClass ? { contentClass: theme.contentClass } : {}), ...(theme.titleClass ? { titleClass: theme.titleClass } : {}), ...(column ? { contentWidth: column } : { fluid: "1" }) });
        await page.goto(`/?${q}`);
        await expect(canvas(page).locator(".ecx-canvas-root .t-last")).toBeVisible();
        await page.waitForTimeout(700);
        const frameW = await page.locator("iframe[data-ecx-canvas]").evaluate((f) => (f as HTMLIFrameElement).contentDocument!.documentElement.clientWidth);
        const edit = await canvas(page).locator(".ecx-canvas-root").evaluate((root, a) => (0, eval)(a[0] as string)([root, root.ownerDocument.querySelector(".ecx-doc-title"), a[1], a[2]]), [MEASURE, TARGETS, PROPS] as never) as M;
        const tag = `${theme.name}-${kind}-${vw}`;
        await page.locator("iframe[data-ecx-canvas]").screenshot({ path: path.join(OUT, "parity", `${tag}-editor.png`) });

        const fp = await browser.newPage({ viewport: { width: frameW, height: 1100 } });
        await fp.setContent(html.replace("</head>", `<style>${css}\n${contentCss}</style></head>`));
        await fp.waitForTimeout(400);
        const front = await fp.evaluate(([fn, targets, props]) => (0, eval)(fn as string)([document.querySelector(".entry-content"), document.querySelector("h1"), targets, props]), [MEASURE, TARGETS, PROPS] as never) as M;
        await fp.screenshot({ path: path.join(OUT, "parity", `${tag}-frontend.png`) });
        await fp.close();

        const diffs: string[] = [];
        for (const name of ["title", ...TARGETS.map((t) => t[0])]) {
          const a = edit[name], b = front[name];
          if (!a || !b) { diffs.push(`${name}: thiếu (${a ? "frontend" : "editor"})`); continue; }
          for (const k of name === "title" ? ["left", "width", "font-family", "font-size", "font-weight", "line-height", "color", "margin-top"] : ["left", "width", "height", "dy", ...PROPS]) {
            const x = a[k], y = b[k];
            // ảnh: lề ngoài do figure (khung soạn) hoặc chính <img> (website) giữ — vị trí (dy) đã phản ánh
            if (name === "img" && /^margin-(top|bottom)$/.test(k)) continue;
            const same = typeof x === "number" ? Math.abs(x - (y as number)) <= (k === "dy" ? 2 : 1) : x === y;
            if (!same) diffs.push(`${name}.${k}: editor=${x} frontend=${y}`);
          }
        }
        const sbs = await browser.newPage({ viewport: { width: frameW * 2 + 20, height: 1100 } });
        const b64 = (f: string) => readFileSync(path.join(OUT, "parity", f)).toString("base64");
        await sbs.setContent(`<body style="margin:0;display:flex;gap:20px;background:#888"><img width="${frameW}" src="data:image/png;base64,${b64(`${tag}-editor.png`)}"><img width="${frameW}" src="data:image/png;base64,${b64(`${tag}-frontend.png`)}"></body>`);
        await sbs.screenshot({ path: path.join(OUT, "parity", `${tag}.png`) });
        await sbs.close();
        const gap = theme.knownGaps?.find((g) => g.viewport === vw && diffs.length > 0);
        cells.push({ theme: theme.name, template: kind, viewport: vw, pass: diffs.length === 0, ...(gap ? { knownGap: gap.reason } : {}), diffs, image: `parity/${tag}.png` });
      }
    }
    writeFileSync(path.join(OUT, "parity-matrix.d", `${theme.name}.json`), JSON.stringify(cells, null, 1));
    const all = readdirSync(path.join(OUT, "parity-matrix.d")).flatMap((f) => JSON.parse(readFileSync(path.join(OUT, "parity-matrix.d", f), "utf8")));
    writeFileSync(path.join(OUT, "parity-matrix.json"), JSON.stringify(all, null, 1));
    const bad = cells.filter((c) => !c.pass && !c.knownGap);
    expect(bad.map((c) => `${theme.name} ${c.template}@${c.viewport}: ${c.diffs.slice(0, 6).join("; ")}`), "ô rớt").toEqual([]);
  });
}

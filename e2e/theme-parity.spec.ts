import { expect, test, type Page } from "@playwright/test";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { pageShell } from "../../core/ecomweb/frontend/core/page-shell.mjs";
import { canvas } from "./helpers";
import { loadSiteRenderer } from "./site-render";
import { buildTailwindFor, writeThemeCss } from "./theme-css";

/**
 * Khung soạn ↔ trang bài thật của theme Tailwind (ecomcx-theme): cùng một bài mẫu, so getComputedStyle từng phần tử + bề rộng cột chữ.
 * Class của khung nội dung và h1 lấy bằng chính pageShell() mà website dùng (/api/editor-styles) từ HTML trang bài — không khai tay.
 */
const here = path.dirname(fileURLToPath(import.meta.url));
const contentCss = path.resolve(here, "../../content/style.css");
const ORIGIN = "http://localhost:5199";
const COL = 1062; // = bề rộng cột chữ của theme khai ở theme.json › editing.contentWidth (cột `.prose` trong single.tsx: container max-w-4xl − padding)
const TITLE = "Mô hình lẩu băng chuyền và giải pháp thiết bị lạnh";
const T = (text: string, marks?: unknown[]) => ({ type: "text", text, ...(marks ? { marks } : {}) });
const P = (...c: unknown[]) => ({ type: "paragraph", content: c });
const LI = (s: string) => ({ type: "listItem", content: [P(T(s))] });
const IMG = "http://localhost:5199/sample.svg";
const DOC = { type: "doc", content: [
  P(T("Đoạn mở đầu của bài viết có "), T("liên kết", [{ type: "link", attrs: { href: "https://example.com" } }]), T(" và chữ "), T("đậm", [{ type: "bold" }]), T(" để thử kiểu chữ.")),
  { type: "heading", attrs: { level: 2 }, content: [T("Tiêu đề cấp hai")] },
  P(T("Đoạn thứ hai dài hơn một chút để kiểm giãn dòng: Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor incididunt ut labore et dolore magna aliqua. Ut enim ad minim veniam, quis nostrud exercitation.")),
  { type: "bulletList", content: [LI("Mục thứ nhất"), LI("Mục thứ hai")] },
  { type: "orderedList", content: [LI("Bước một"), LI("Bước hai")] },
  { type: "blockquote", content: [P(T("Một câu trích dẫn đáng nhớ."))] },
  { type: "image", attrs: { src: IMG, alt: "Ảnh mẫu" } },
  { type: "buttons", content: [{ type: "button", attrs: { text: "Liên hệ ngay", url: "https://example.com/lien-he" } }] },
] };

const PROPS = ["font-family", "font-size", "font-weight", "line-height", "letter-spacing", "color", "margin-top", "margin-bottom", "text-transform"];
// Phần tử so: [tên, selector trong nội dung bài]
const TARGETS: Array<[string, string]> = [["p", "p"], ["h2", "h2"], ["a", "p a"], ["ul li", "ul li"], ["ol li", "ol li"], ["blockquote", "blockquote"], ["img", "img"], ["button", ".ecx-button"]];

const MEASURE = `([root, targets, props, title]) => {
  const read = (el) => { if (!el) return null; const cs = getComputedStyle(el); const o = {}; for (const p of props) o[p] = cs.getPropertyValue(p); o.width = Math.round(el.getBoundingClientRect().width * 10) / 10; return o; };
  const out = { h1: read(title) };
  for (const [name, sel] of targets) out[name] = read(root.querySelector(sel));
  out.column = read(root.querySelector('p'));
  return out;
}`;

async function frontendHtml(): Promise<{ html: string; shell: ReturnType<typeof pageShell> }> {
  const renderContent = await loadSiteRenderer();
  const body = renderToStaticMarkup(await renderContent({ version: 1, blocks: [{ id: "main", type: "richtext", data: DOC }] }, { site: { name: "T", url: "https://example.com", locale: "vi" }, resolve: { shortcode: async () => null, block: async () => null } } as never) as never);
  // Cấu trúc đúng như themes/ecomcx-theme/templates/single.tsx (PostContent bọc `ecx-content` + className của theme)
  const html = `<!doctype html><html lang="vi"><head><link rel="stylesheet" href="/_theme-parity.css"><link rel="stylesheet" href="/_theme-content.css"></head><body class="ecomcx-theme-body">
<div class="ecomcx-theme-wrapper"><div class="ecomcx-main-content flex-1 flex flex-col"><article class="single-post-page py-10 bg-slate-50/50"><div class="container mx-auto px-4 max-w-4xl mt-6"><div class="bg-white rounded-3xl p-6 sm:p-12 shadow-sm border border-slate-100">
<header class="mb-8 border-b pb-6 border-slate-100"><h1 class="text-2xl sm:text-4xl font-extrabold text-[#18587B] leading-tight mb-4">${TITLE}</h1></header>
<div class="prose max-w-none text-gray-800 leading-relaxed text-base sm:text-lg ecx-content">${body}</div></div></div></article></div></div></body></html>`;
  return { html, shell: pageShell(html) };
}

test.describe("khung soạn ↔ trang bài thật của theme Tailwind", () => {
  test("getComputedStyle khớp từng phần tử + bề rộng cột chữ", async ({ page, browser }, info) => {
    test.setTimeout(90_000);
    const { url, css: themeCss } = await writeThemeCss("_theme-parity.css");
    writeFileSync(path.resolve(here, "../playground/public/_theme-content.css"), readFileSync(contentCss));
    const { html, shell } = await frontendHtml();
    // 1) nguồn duy nhất: class lấy từ trang bài thật
    expect(shell.titleClass).toContain("text-4xl");
    expect(shell.postClass).toContain("prose");

    await page.addInitScript((doc) => { (window as unknown as { __INJECT_DOC__: unknown }).__INJECT_DOC__ = doc; }, DOC);
    // A: khung soạn — class lấy từ trang thật (shell); bề rộng cột = theme khai editing.contentWidth (lần đầu chưa khai để đo khổ iframe)
    const openEditor = async (contentWidth?: number) => {
      const q = new URLSearchParams({ title: "x", titleText: TITLE, cssUrl: `${url},/_theme-content.css`, contentClass: shell.postClass, titleClass: shell.titleClass, bare: "1", bodyClass: "ecomcx-theme-body", ...(contentWidth ? { contentWidth: `${contentWidth}px` } : {}) });
      await page.goto(`/?${q}`);
      await expect(canvas(page).locator(".ecx-canvas-root")).toBeVisible();
      await page.waitForTimeout(1200);
    };
    await openEditor();
    const viewport = await page.locator("iframe[data-ecx-canvas]").evaluate((f) => Math.round(f.getBoundingClientRect().width));

    // B: trang frontend cùng khổ với iframe (media query như nhau)
    const fp = await browser.newPage({ viewport: { width: viewport, height: 1000 } });
    await fp.goto(`${ORIGIN}/`);
    await fp.setContent(html.replace(/<link[^>]*>/g, "").replace("</head>", `<style>${themeCss}\n${readFileSync(contentCss, "utf8")}</style></head>`));
    await fp.waitForTimeout(500);
    const front = await fp.evaluate(([fn, targets, props]) => (0, eval)(fn as string)([document.querySelector(".ecx-content"), targets, props, document.querySelector("h1")]), [MEASURE, TARGETS, PROPS] as never) as Record<string, Record<string, unknown> | null>;
    await fp.screenshot({ path: info.outputPath("frontend.png"), clip: { x: 0, y: 0, width: viewport, height: 1000 } });
    await fp.close();

    await openEditor((front.column as { width: number }).width);
    const edit = await canvas(page).locator(".ecx-canvas-root").evaluate((root, [fn, targets, props]) => (0, eval)(fn as string)([root, targets, props, root.ownerDocument.querySelector(".ecx-doc-title")]), [MEASURE, TARGETS, PROPS] as never) as Record<string, Record<string, unknown> | null>;
    await page.locator("iframe[data-ecx-canvas]").screenshot({ path: info.outputPath("editor.png") });
    // Ảnh hai bên cạnh nhau (editor | frontend) cho báo cáo
    const sbs = await browser.newPage({ viewport: { width: viewport * 2 + 20, height: 1000 } });
    const b64 = (f: string) => readFileSync(info.outputPath(f)).toString("base64");
    await sbs.setContent(`<body style="margin:0;display:flex;gap:20px;background:#888"><img width="${viewport}" src="data:image/png;base64,${b64("editor.png")}"><img width="${viewport}" src="data:image/png;base64,${b64("frontend.png")}"></body>`);
    await sbs.screenshot({ path: path.resolve(here, "../test-results/theme-parity-side-by-side.png") });
    await sbs.close();

    const diffs: string[] = [];
    for (const name of ["h1", ...TARGETS.map((t) => t[0]), "column"]) {
      const a = edit[name], b = front[name];
      if (!a || !b) { diffs.push(`${name}: thiếu (${a ? "A" : "B"})`); continue; }
      for (const k of [...PROPS, "width"]) {
        const x = a[k], y = b[k];
        if (name === "img" && /^margin-/.test(k)) continue; // lề ảnh do <figure> của khung soạn giữ (cùng luật `> *` / flow như <img> trần); vị trí khớp được kiểm ở theme-matrix
        const same = k === "width" ? Math.abs((x as number) - (y as number)) <= 1 : x === y;
        if (!same) diffs.push(`${name}.${k}: editor=${x} frontend=${y}`);
      }
    }
    await info.attach("diffs", { body: diffs.join("\n") || "none" });
    expect(diffs, diffs.join("\n")).toEqual([]);
  });

  test("ảnh căn rộng / toàn bề rộng: cùng bề rộng ở khung soạn và trang thật; cột chữ theo contentWidth, rộng theo wideWidth", async ({ page, browser }) => {
    const { url, css: themeCss } = await writeThemeCss("_theme-parity.css");
    writeFileSync(path.resolve(here, "../playground/public/_theme-content.css"), readFileSync(contentCss));
    const doc = { type: "doc", content: [P(T("Đoạn trước.")), { type: "image", attrs: { src: IMG, alt: "r", align: "wide" } }, { type: "image", attrs: { src: IMG, alt: "f", align: "full" } }, P(T("Đoạn sau."))] };
    await page.addInitScript((d) => { (window as unknown as { __INJECT_DOC__: unknown }).__INJECT_DOC__ = d; }, doc);
    const q = new URLSearchParams({ cssUrl: `${url},/_theme-content.css`, bare: "1", contentWidth: "700px" });
    await page.goto(`/?${q}`);
    const c = canvas(page);
    await expect(c.locator(".ecx-canvas-root")).toBeVisible();
    await page.waitForTimeout(800);
    const w = (sel: string) => c.locator(sel).first().evaluate((el) => Math.round(el.getBoundingClientRect().width));
    const vw = await page.locator("iframe[data-ecx-canvas]").evaluate((f) => Math.round(f.getBoundingClientRect().width));
    const [text, wide, full] = [await w(".ecx-canvas-root p"), await w(".ecx-align-wide"), await w(".ecx-align-full")];
    expect(text).toBe(700);
    expect(wide).toBe(Math.min(1200, vw));
    expect(full).toBeGreaterThanOrEqual(vw - 20);
    // trang thật: cùng CSS nội dung, nút nội dung rộng 700px
    const body = renderToStaticMarkup(await (await loadSiteRenderer())({ version: 1, blocks: [{ id: "m", type: "richtext", data: doc }] }, { site: { name: "T", url: "https://example.com", locale: "vi" }, resolve: { shortcode: async () => null, block: async () => null } } as never) as never);
    const fp = await browser.newPage({ viewport: { width: vw, height: 900 } });
    await fp.setContent(`<style>${themeCss}\n${readFileSync(contentCss, "utf8")}</style><body><div class="ecx-content" style="width:700px;margin:0 auto">${body}</div></body>`);
    const fw = (sel: string) => fp.locator(sel).first().evaluate((el) => Math.round(el.getBoundingClientRect().width));
    expect([await fw("p"), await fw(".ecx-align-wide"), await fw(".ecx-align-full")]).toEqual([text, wide, full]);
    await fp.close();
  });
  // Cây THẬT của theme vinuni: chữ ở khối bao tổ tiên, cột 820px do theme khai (editing.contentWidth), bố cục grid/max-w-7xl không được lấy
  test("vinuni: cột 820px căn giữa + chữ di truyền khớp trang thật", async ({ page, browser }, info) => {
    test.setTimeout(120_000);
    const renderContent = await loadSiteRenderer();
    const body = renderToStaticMarkup(await renderContent({ version: 1, blocks: [{ id: "main", type: "richtext", data: DOC }] }, { site: { name: "T", url: "https://example.com", locale: "vi" }, resolve: { shortcode: async () => null, block: async () => null } } as never) as never);
    const html = `<!doctype html><html lang="vi"><head></head><body><article class="article-page bg-white"><div class="mx-auto max-w-7xl px-5 py-9 sm:px-8 sm:py-12 lg:px-12 lg:py-15"><div class="grid items-start gap-11 lg:grid-cols-[minmax(0,1fr)_minmax(300px,320px)]"><div class="min-w-0 max-w-[820px]"><section class="space-y-4"><h1 class="text-4xl font-bold leading-tight text-slate-900">${TITLE}</h1></section><div class="space-y-10 text-[17px] leading-[1.68] text-slate-700 sm:text-lg"><section class="space-y-4"><div class="entry-content ecx-content">${body}</div></section></div></div></div></div></article></body></html>`;
    const tw = await buildTailwindFor(html);
    writeFileSync(path.resolve(here, "../playground/public/_vinuni.css"), tw);
    writeFileSync(path.resolve(here, "../playground/public/_theme-content.css"), readFileSync(contentCss));
    const shell = pageShell(html);
    const cls = [shell.postClass, shell.inheritClass].filter(Boolean).join(" ");
    expect(shell.inheritClass.split(" ").sort()).toEqual(["leading-[1.68]", "sm:text-lg", "text-[17px]", "text-slate-700"]);
    for (const bad of ["grid", "max-w-7xl", "px-5", "max-w-[820px]"]) expect(cls.split(" ")).not.toContain(bad);

    await page.addInitScript((doc) => { (window as unknown as { __INJECT_DOC__: unknown }).__INJECT_DOC__ = doc; }, DOC);
    const open = async (vw: number, contentWidth?: string) => {
      await page.setViewportSize({ width: vw, height: 1000 });
      const q = new URLSearchParams({ title: "x", titleText: TITLE, cssUrl: "/_vinuni.css,/_theme-content.css", contentClass: cls, titleClass: shell.titleClass, bare: "1", ...(contentWidth ? { contentWidth } : {}) });
      await page.goto(`/?${q}`);
      await expect(canvas(page).locator(".ecx-canvas-root")).toBeVisible();
      await page.waitForTimeout(800);
    };
    const geo = () => page.locator("iframe[data-ecx-canvas]").evaluate((f) => {
      const d = (f as HTMLIFrameElement).contentDocument!, r = (e: Element | null) => e!.getBoundingClientRect();
      const p = d.querySelector(".ecx-canvas-root p"), h = d.querySelector(".ecx-doc-title") ?? d.querySelector("h1");
      return { vw: Math.round(r(d.documentElement).width), w: Math.round(r(p).width * 10) / 10, left: Math.round(r(p).left * 10) / 10, hLeft: Math.round(r(h).left * 10) / 10 };
    });
    // contentWidth = 820px khi theme khai; cột căn giữa ở 1920/1600/1280, h1 thẳng hàng với cột
    for (const vw of [1920, 1600, 1280]) {
      await open(vw, "820px");
      const g = await geo();
      expect(g.w, `w@${vw}`).toBe(820);
      expect(Math.abs(g.left - (g.vw - 820) / 2), `center@${vw}`).toBeLessThanOrEqual(1);
      expect(Math.abs(g.hLeft - g.left), `h1@${vw}`).toBeLessThanOrEqual(1);
    }
    // Cột hẹp: 100% có padding
    await open(500, "820px");
    const n = await geo();
    expect(n.w).toBeLessThan(n.vw);
    expect(n.left).toBeGreaterThan(8);

    // computed style khớp trang thật (khổ iframe = khổ trang thật → media query như nhau)
    await open(1600, "820px");
    const viewport = (await geo()).vw;
    const fp = await browser.newPage({ viewport: { width: viewport, height: 1000 } });
    await fp.setContent(html.replace("</head>", `<style>${tw}\n${readFileSync(contentCss, "utf8")}</style></head>`));
    await fp.waitForTimeout(400);
    const front = await fp.evaluate(([fn, targets, props]) => (0, eval)(fn as string)([document.querySelector(".ecx-content"), targets, props, document.querySelector("h1")]), [MEASURE, TARGETS, PROPS] as never) as Record<string, Record<string, unknown> | null>;
    await fp.screenshot({ path: info.outputPath("frontend.png"), clip: { x: 0, y: 0, width: viewport, height: 1000 } });
    await fp.close();
    const edit = await canvas(page).locator(".ecx-canvas-root").evaluate((root, [fn, targets, props]) => (0, eval)(fn as string)([root, targets, props, root.ownerDocument.querySelector(".ecx-doc-title")]), [MEASURE, TARGETS, PROPS] as never) as Record<string, Record<string, unknown> | null>;
    await page.locator("iframe[data-ecx-canvas]").screenshot({ path: info.outputPath("editor.png") });
    const sbs = await browser.newPage({ viewport: { width: viewport * 2 + 20, height: 1000 } });
    const b64 = (f: string) => readFileSync(info.outputPath(f)).toString("base64");
    await sbs.setContent(`<body style="margin:0;display:flex;gap:20px;background:#888"><img width="${viewport}" src="data:image/png;base64,${b64("editor.png")}"><img width="${viewport}" src="data:image/png;base64,${b64("frontend.png")}"></body>`);
    await sbs.screenshot({ path: path.resolve(here, "../test-results/vinuni-parity-side-by-side.png") });
    await sbs.close();

    const num = (v: unknown) => parseFloat(String(v));
    const diffs: string[] = [];
    for (const name of ["h1", "p", "h2", "a", "ul li", "img"]) {
      const a = edit[name], b = front[name];
      if (!a || !b) { diffs.push(`${name}: thiếu (${a ? "frontend" : "editor"})`); continue; }
      for (const k of PROPS) {
        const x = a[k], y = b[k];
        if (name === "img" && /^margin-/.test(k)) continue;
        const same = x === y || (/^-?[\d.]+(px)?$/.test(String(x)) && /^-?[\d.]+(px)?$/.test(String(y)) && Math.abs(num(x) - num(y)) <= 1);
        if (!same) diffs.push(`${name}.${k}: editor=${x} frontend=${y}`);
      }
    }
    expect((edit.p as { width: number }).width).toBe(820);
    expect(diffs, diffs.join("\n")).toEqual([]);
  });

  test("vinuni: không khai contentWidth thì cột mặc định 760px (không tràn 100%) — host admin truyền 760px", async () => {
    const { resolveContentWidth } = await import("../../core/ecomweb/admin/src/lib/content-width.ts");
    expect(resolveContentWidth(undefined, undefined)).toBe("760px");
    expect(resolveContentWidth(undefined, "820px")).toBe("820px");
  });
});

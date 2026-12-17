import { expect, test } from "@playwright/test";
import { renderToStaticMarkup } from "react-dom/server";
import { mkdirSync, writeFileSync, existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { canvas } from "./helpers";
import { loadSiteRenderer } from "./site-render";
import { W13_ALL, isWide, hidesTitle, type W13Kind } from "./fixtures/w13-themes";
import { FULL_DOC, FULL_KEYS } from "./fixtures/w13-content";

/**
 * Đợt 13 — nội dung đầy đủ (mọi khối lõi + bố cục + lồng 3 cấp + ảnh trái/phải/rộng/toàn + widget + khối rỗng):
 * so từng khối giữa khung soạn và trang frontend thật (theme-sdk BlockTemplate) — vị trí/bề rộng (±1px),
 * computed style của khối + con đầu tiên của từng loại (p/li/a/img/td/pre/code/button/blockquote/h2/h3/figcaption/svg),
 * và cấu trúc con trực tiếp (bắt wrapper thừa của trình soạn).
 */
const here = path.dirname(fileURLToPath(import.meta.url));
const CORE = process.env.W13_CORE ?? "/Volumes/SSD-1/Code/ecomweb/core/ecomweb/.worktrees/t_e2fdaf41";
const OUT = process.env.W13_OUT ?? path.join(CORE, "tests/hermes/w13");
const SHOTS = process.env.W13_SHOTS ?? path.join(CORE, "tests/reports/w13-shots");
const PUB = path.resolve(here, "../playground/public");
const contentCss = readFileSync(path.resolve(here, "../../content/style.css"), "utf8");
const TITLE = "Tiêu đề bài nội dung đầy đủ";
const THEMES = (process.env.W13_CONTENT_THEMES?.split(",") ?? ["pseudo-selectors", "declared-width", "tailwind-ancestors", "no-editor-css"]);
const KINDS: W13Kind[] = (process.env.W13_CONTENT_KINDS?.split(",") as W13Kind[]) ?? ["post", "full-width"];
const VIEWPORTS = (process.env.W13_CONTENT_VIEWPORTS ?? "1440,768,390").split(",").map(Number);

const PROPS = ["font-family", "font-size", "font-weight", "line-height", "letter-spacing", "color", "text-align", "margin-top", "margin-bottom", "padding-top", "padding-left",
  "background-color", "border-top-width", "border-left-width", "display", "gap", "max-width", "aspect-ratio", "height"];
const DESC = ["p", "li", "a", "img", "td", "th", "pre", "code", "button", "blockquote", "h2", "h3", "figcaption", "svg"];

const MEASURE = `([root, keys, props, desc]) => {
  const rootTop = root.getBoundingClientRect().top;
  const propsOf = (el) => { const r = el.getBoundingClientRect(), cs = getComputedStyle(el); const o = { left: +r.left.toFixed(1), width: +r.width.toFixed(1), height: +r.height.toFixed(1), dy: +(r.top - rootTop).toFixed(1) }; for (const p of props) o[p] = cs.getPropertyValue(p); return o; };
  const isUi = (c) => /(^|\\s)(ecx-appender|ecx-grab|ecx-toolbar)(\\s|$)/.test(String(c.className || '')) || /^ecx-ph/.test(String(c.className || '')) || c.getAttribute('data-ecx-ui') !== null;
  const shape = (el) => Array.from(el.children).filter((c) => !isUi(c)).map((c) => c.tagName.toLowerCase() + (typeof c.className === 'string' && c.className.trim() ? '.' + c.className.trim().split(/\\s+/).filter((x) => !/^(ecx-block|ProseMirror|ecx-rich)$/.test(x)).sort().join('.') : '')).join(' | ');
  const out = {};
  for (const k of keys) {
    const el = root.querySelector('.w13-' + k);
    if (!el) { out[k] = null; continue; }
    const target = k.startsWith('img') && !el.matches('img') ? (el.querySelector('img') || el) : el;
    const o = { self: propsOf(target), shape: shape(el), kids: {} };
    for (const s of desc) { const d = s === 'button' ? (el.querySelector('.ecx-tab-button') || el.querySelector('button:not(.ecx-add-item):not([data-ecx-ui])')) : el.querySelector(s); o.kids[s] = d ? propsOf(d) : null; }
    out[k] = o;
  }
  const de = root.ownerDocument.documentElement;
  out.__doc = { scrollW: de.scrollWidth, clientW: de.clientWidth, overflowX: de.scrollWidth > de.clientWidth };
  return out;
}`;
type B = { self: Record<string, number | string>; shape: string; kids: Record<string, Record<string, number | string> | null> };
type M = Record<string, B | null> & { __doc?: { scrollW: number; clientW: number; overflowX: boolean } };

function compareBlocks(edit: M, front: M, keys: string[]) {
  const diffs: string[] = []; const shapeDiffs: string[] = [];
  for (const k of keys) {
    const a = edit[k], b = front[k];
    if (!a || !b) { diffs.push(`${k}: thiếu ở ${a ? "frontend" : "editor"}`); continue; }
    for (const key of Object.keys(a.self)) {
      const x = a.self[key], y = b.self[key];
      if (y === undefined) continue;
      const same = typeof x === "number" && typeof y === "number" ? Math.abs(x - y) <= 1 : x === y;
      if (!same) diffs.push(`${k}.self.${key}: editor=${x} frontend=${y}`);
    }
    for (const s of DESC) {
      const da = a.kids[s], db = b.kids[s];
      if (!da && !db) continue;
      if (!da || !db) { diffs.push(`${k}>${s}: chỉ có ở ${da ? "editor" : "frontend"}`); continue; }
      for (const key of Object.keys(da)) {
        const x = da[key], y = db[key];
        if (y === undefined) continue;
        const same = typeof x === "number" && typeof y === "number" ? Math.abs(x - y) <= 1 : x === y;
        if (!same) diffs.push(`${k}>${s}.${key}: editor=${x} frontend=${y}`);
      }
    }
    if (a.shape !== b.shape) shapeDiffs.push(`${k}: editor[${a.shape}] ≠ frontend[${b.shape}]`);
  }
  if (edit.__doc && front.__doc && edit.__doc.overflowX !== front.__doc.overflowX) diffs.push(`overflow-x: editor=${edit.__doc.overflowX} frontend=${front.__doc.overflowX}`);
  return { diffs, shapeDiffs };
}

for (const theme of W13_ALL.filter((t) => THEMES.includes(t.name))) {
  test(`w13 content ${theme.name}`, async ({ page, browser }) => {
    test.setTimeout(20 * 60_000);
    mkdirSync(path.join(OUT, "content.d"), { recursive: true });
    mkdirSync(SHOTS, { recursive: true });
    const file = path.join(OUT, "content.d", `${theme.name}.json`);
    const renderContent = await loadSiteRenderer();
    const raw = renderToStaticMarkup(await renderContent({ version: 1, blocks: [{ id: "m", type: "richtext", data: FULL_DOC }] }, { site: { name: "T", url: "https://example.com", locale: "vi" }, resolve: { shortcode: async () => null, block: async () => null } } as never) as never);
    const blockCss = [...raw.matchAll(/<style data-ecx-styles[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join("\n");
    const body = raw.replace(/<style data-ecx-styles[^>]*>[\s\S]*?<\/style>/g, "");
    writeFileSync(path.join(PUB, "_w13-content.css"), contentCss);
    await page.addInitScript((doc) => { (window as unknown as { __INJECT_DOC__: unknown }).__INJECT_DOC__ = doc; }, FULL_DOC);
    const { buildTailwindFor } = await import("./theme-css");
    const cells: Array<{ theme: string; kind: string; vw: number; frameW: number; pass: boolean; diffs: string[]; shapeDiffs: string[]; image?: string }> = [];
    const fp = await browser.newPage({ viewport: { width: 1440, height: 1000 } });

    for (const kind of KINDS) {
      const html = theme.page(kind, body, TITLE);
      const tw = theme.tailwind ? await buildTailwindFor(html) : "";
      const frontCss = `${tw}\n${theme.css}\n${blockCss}\nbody{text-rendering:geometricPrecision}`;
      const editCss = theme.group === "B" ? `${blockCss}` : `${tw}\n${theme.editorCss ?? theme.css}\n${blockCss}\nbody{text-rendering:geometricPrecision}`;
      const frontFile = `_w13c-${theme.name}-${kind}.css`, editFile = `_w13c-${theme.name}-${kind}-edit.css`;
      writeFileSync(path.join(PUB, frontFile), frontCss);
      writeFileSync(path.join(PUB, editFile), editCss);
      const column = isWide(kind) && !theme.noWide ? undefined : (theme.contentWidth ?? "760px");
      const showTitle = !hidesTitle(theme, kind);
      for (const vw of VIEWPORTS) {
        await page.setViewportSize({ width: vw, height: 1000 });
        const q = new URLSearchParams({ bare: "1", cssUrl: `/${editFile},/_w13-content.css`, ...(showTitle ? { title: "1", titleText: TITLE } : {}), ...(theme.contentClass ? { contentClass: theme.contentClass } : {}), ...(theme.titleClass && showTitle ? { titleClass: theme.titleClass } : {}), ...(column ? { contentWidth: column, ...(theme.declaredCol ? { declared: "1" } : {}) } : { fluid: "1" }) });
        await page.goto(`/?${q}`);
        await expect(canvas(page).locator(".ecx-canvas-root .w13-last")).toBeVisible();
        await page.waitForTimeout(600);
        const frameW = await page.locator("iframe[data-ecx-canvas]").evaluate((f) => (f as HTMLIFrameElement).contentDocument!.documentElement.clientWidth);
        const edit = await canvas(page).locator(".ecx-canvas-root").evaluate((root, a) => (0, eval)(a[0] as string)([root, a[1], a[2], a[3]]), [MEASURE, FULL_KEYS, PROPS, DESC] as never) as M;
        await fp.setViewportSize({ width: frameW, height: 1000 });
        await fp.setContent(html.replace(/<head>/, `<head><style>${contentCss}</style><style>${frontCss}</style>`));
        await fp.waitForTimeout(300);
        const front = await fp.evaluate(([fn, keys, props, desc]) => (0, eval)(fn as string)([document.querySelector(".ecx-content"), keys, props, desc]), [MEASURE, FULL_KEYS, PROPS, DESC] as never) as M;
        const { diffs, shapeDiffs } = compareBlocks(edit, front, FULL_KEYS);
        const cell = { theme: theme.name, kind, vw, frameW, pass: diffs.length === 0, diffs, shapeDiffs };
        if (diffs.length && cells.filter((c) => c.theme === theme.name && c.kind === kind && !c.pass).length === 0) {
          // ảnh cho ô rớt đầu tiên của mỗi (theme, mẫu): editor | frontend cạnh nhau (toàn trang)
          const tag = `content-fail-${theme.name}-${kind}-${vw}`;
          const eShot = path.join(SHOTS, `${tag}-editor.png`), fShot = path.join(SHOTS, `${tag}-frontend.png`), sShot = path.join(SHOTS, `${tag}.png`);
          await page.locator("iframe[data-ecx-canvas]").screenshot({ path: eShot });
          await fp.screenshot({ path: fShot, fullPage: false });
          const sbs = await browser.newPage({ viewport: { width: frameW * 2 + 20, height: 1000 } });
          const b64 = (f: string) => readFileSync(f).toString("base64");
          await sbs.setContent(`<body style="margin:0;display:flex;gap:20px;background:#888"><img width="${frameW}" src="data:image/png;base64,${b64(eShot)}"><img width="${frameW}" src="data:image/png;base64,${b64(fShot)}"></body>`);
          await sbs.screenshot({ path: sShot });
          await sbs.close();
          cells.push({ ...cell, image: `w13-shots/${tag}.png` });
        } else cells.push(cell);
      }
    }
    await fp.close();
    writeFileSync(file, JSON.stringify(cells, null, 1));
  });
}

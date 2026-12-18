/**
 * Bộ theme cho Đợt 13 (w13): mở rộng bộ theme của theme-matrix (giữ nguyên 6 theme cũ) tới đủ các kiểu dựng theme
 * trong đề (≥12 theme) + 6 theme thật của kho theme (/Volumes/SSD-1/Code/ecomweb/themes).
 *
 * Phân loại:
 *  - group "A": theme KHAI CSS editor (theme.json › editorStyles / token / editing) → editor phải khớp website ±1px.
 *  - group "B": theme KHÔNG khai gì → editor dùng nền mặc định của trình soạn (không Times, có cột đọc) → không đòi khớp website.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { THEMES, type ThemeFixture } from "./themes";

const here = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(here, "../../.."); // /Volumes/SSD-1/Code/ecomweb

export type W13Kind = "post" | "page" | "full-width" | "canvas" | "landing" | "cpt";
export const W13_KINDS: W13Kind[] = ["post", "page", "full-width", "canvas", "landing", "cpt"];
export const WIDE_KINDS: W13Kind[] = ["full-width", "canvas", "landing"];
export const NO_TITLE_KINDS: W13Kind[] = ["canvas", "landing"];
export const isWide = (k: W13Kind) => WIDE_KINDS.includes(k);
/** Mẫu không có tiêu đề trên trang thật (canvas / landing) → khung soạn không mở header tiêu đề. */
export const hidesTitle = (t: W13Theme, k: W13Kind) => (t.hidesTitle ?? NO_TITLE_KINDS).includes(k);

export interface W13Theme {
  name: string;
  /** Theme không có mẫu rộng thật (mẫu "full-width" vẫn là cột bài). */
  noWide?: boolean;
  /** Theme coi contentWidth là cột chữ THẬT của website (không gutter của trình soạn); mô phỏng đệm cột (nếu có) bằng .ecx-canvas-col trong editor.css. */
  declaredCol?: boolean;
  group: "A" | "B";
  /** Ghi chú nguồn: file:line / theme thật */
  source?: string;
  /** CSS website của theme (không gồm Tailwind — tailwind: true thì biên dịch thêm từ class trong HTML). */
  css: string;
  /** editor.css theme khai; undefined + group A = editor nạp đúng CSS website (cùng một file); group B = không nạp CSS nào. */
  editorCss?: string;
  tailwind?: boolean;
  contentClass?: string;
  titleClass?: string;
  contentWidth?: string;
  hidesTitle?: W13Kind[];
  page(kind: W13Kind, body: string, title: string): string;
  notes?: string;
}

const doc = (bodyClass: string | undefined, inner: string, htmlAttrs = "") =>
  `<!doctype html><html lang="vi"${htmlAttrs}><head></head><body${bodyClass ? ` class="${bodyClass}"` : ""}>${inner}</body></html>`;
const HEADER = `<header class="site-header"><a class="logo" href="/">Logo</a><nav><a href="/a">Một</a> <a href="/b">Hai</a></nav></header>`;
const FOOTER = `<footer class="site-footer"><p>© 2026</p></footer>`;
const titleOn = (k: W13Kind, s: string) => (NO_TITLE_KINDS.includes(k) ? "" : s);
const isColumn = (k: W13Kind) => k === "post" || k === "page" || k === "cpt";
/** Cột đọc của trang thật cho mẫu bài/trang/CPT (theme khai editing.contentWidth); mẫu toàn bề rộng/canvas/landing thì không bọc. */
const col = (k: W13Kind, inner: string) => (isColumn(k) ? `<div class="w13-col">${inner}</div>` : inner);
const COL_CSS = ".w13-col{max-width:760px;margin-inline:auto}";

/* ───────────────────────── (1) 6 theme cũ của theme-matrix ───────────────────────── */

const fromFixture = (f: ThemeFixture, group: "A" | "B"): W13Theme => ({
  name: f.name, group, source: `e2e/fixtures/themes.ts · ${f.name}`,
  css: f.css, editorCss: group === "B" ? "" : (f.editorCss ?? f.css), tailwind: f.tailwind,
  contentClass: f.contentClass, titleClass: f.titleClass, contentWidth: f.contentWidth,
  notes: f.knownGaps?.length ? `knownGap cũ: ${f.knownGaps.map((g) => `${g.viewport}: ${g.reason}`).join("; ")}` : undefined,
  page: (kind, body, title) => f.page(kind === "post" || kind === "page" || kind === "cpt" ? "post" : "wide", body, title),
});
/** Theme không khai (plain = không editorCss, không contentWidth) → group B. */
export const W13_FROM_MATRIX: W13Theme[] = THEMES.map((f) => fromFixture(f, f.name === "no-editor-css" ? "B" : "A"));

/* ───────────────────────── (2) theme khối is-layout-constrained (contentSize 500/840/1000) ───────────────────────── */

const blockTheme = (name: string, contentSize: number, wideSize: number): W13Theme => ({
  name, group: "A",
  source: `theme khối kiểu WP: contentSize ${contentSize} / wideSize ${wideSize}`,
  contentClass: "entry-content is-layout-constrained",
  contentWidth: `${contentSize}px`,
  css: `body{margin:0;font:18px/1.7 Georgia,serif;color:#222;background:#fbfbfb}
h1{font-size:36px;margin:0 auto 24px;max-width:${contentSize}px}
.site-header{display:flex;justify-content:space-between;padding:14px 24px;background:#eee}
.is-layout-constrained>*{max-width:${contentSize}px;margin-inline:auto}
.is-layout-constrained>.ecx-align-wide{max-width:${wideSize}px}
.is-layout-constrained>.ecx-align-full{max-width:none;margin-inline:0}
.is-layout-constrained>*+*{margin-block-start:1.2em}
.card{padding:12px;border:1px solid #bbb}
@media (max-width:782px){.is-layout-constrained>*{max-width:min(${contentSize}px,100%)}}`,
  page: (kind, body, title) => doc(undefined, `${HEADER}<main class="wp-site-blocks">${titleOn(kind, `<h1>${title}</h1>`)}<div class="entry-content is-layout-constrained ecx-content">${body}</div></main>${FOOTER}`),
});

/* ───────────────────────── (3) :first-child / :last-child / :nth-child / > p / + mạnh ───────────────────────── */

const pseudos: W13Theme = {
  name: "pseudo-selectors", group: "A", declaredCol: true,
  source: "theme dùng mạnh :first-child/:last-child/:nth-child/> p/+",
  contentClass: "entry-content", titleClass: "entry-title",
  css: `body{margin:0;font:16px/1.6 "Helvetica Neue",Arial,sans-serif;color:#1c1c1c}
h1.entry-title{font-size:32px;margin:20px 0 8px;letter-spacing:-.01em}
.entry-content{--ecx-flow:1.2em}
.entry-content>*+*{margin-top:1.2em}
.entry-content>*:first-child{border-top:3px solid #d00;padding-top:10px}
.entry-content>*:last-child{border-bottom:3px solid #00d;padding-bottom:10px}
.entry-content>*:nth-child(2n){background:#f7f7fb}
.entry-content>*:nth-child(3n+1){padding-left:10px}
.entry-content>p+p{text-indent:1.5em}
.entry-content>h2+p{font-style:italic;color:#444}
.entry-content>ul>li:last-child{color:#a00}
.entry-content>ul>li:first-child{font-weight:600}
.entry-content>blockquote+p{letter-spacing:.02em}
.entry-content>:not(.card){outline:0}
.card{padding:10px;border:1px solid #ddd}
.card:last-child{background:#0a7;color:#fff}
${COL_CSS}`,
  page: (kind, body, title) => doc(undefined, `${HEADER}${col(kind, `<main class="site-main"><article class="entry">${titleOn(kind, `<h1 class="entry-title">${title}</h1>`)}<div class="entry-content ecx-content">${body}</div></article></main>`)}${FOOTER}`),
};

/* ───────────────────────── (4) @media nhiều mốc ───────────────────────── */

const mediaMany: W13Theme = {
  name: "media-many", group: "A",
  source: "theme @media ở 480/600/768/900/1024/1200/1440/1600",
  contentClass: "entry-content", titleClass: "entry-title",
  css: `body{margin:0;font:15px/1.55 system-ui,sans-serif;color:#222}
h1.entry-title{font-size:26px;margin:16px 0 10px}
.entry-content{font-size:15px}
.entry-content p{margin:0 0 1em}
@media (min-width:480px){.entry-content{font-size:16px}}
@media (min-width:600px){.entry-content{font-size:17px}.entry-content h2{font-size:24px}}
@media (min-width:768px){.entry-content{font-size:18px;max-width:660px;margin-inline:auto}.entry-content h2{font-size:28px;color:#14532d}}
@media (min-width:900px){.entry-content{max-width:700px;line-height:1.7}}
@media (min-width:1024px){.entry-content{font-size:19px}h1.entry-title{font-size:34px}}
@media (min-width:1200px){.entry-content{max-width:760px}.entry-content blockquote{padding-left:20px}}
@media (min-width:1440px){.entry-content{font-size:20px}h1.entry-title{font-size:38px}}
@media (min-width:1600px){.entry-content{max-width:800px}}
@media (max-width:599px){.entry-content{padding-inline:12px}.card{padding:8px}}
.card{padding:12px;border:1px solid #ccc}
${COL_CSS}`,
  page: (kind, body, title) => doc(undefined, `${HEADER}${col(kind, `<main class="site-main"><article class="entry">${titleOn(kind, `<h1 class="entry-title">${title}</h1>`)}<div class="entry-content ecx-content">${body}</div></article></main>`)}${FOOTER}`),
};

/* ───────────────────────── (5) @layer / @supports / CSS lồng ───────────────────────── */

const modernCss: W13Theme = {
  name: "modern-css", group: "A",
  source: "theme @layer + @supports + nesting",
  contentClass: "entry-content", titleClass: "entry-title",
  css: `@layer base, components;
@layer base{body{margin:0;font:17px/1.65 system-ui,sans-serif;color:#23272f}}
@layer base{h1.entry-title{font-size:34px;line-height:1.2;margin:18px 0 10px}}
@layer components{
  .entry-content{& > p{margin:0 0 1.15em}& h2{letter-spacing:-.01em;font-size:26px;margin:1.4em 0 .7em}
    & blockquote{border-left:3px solid #94a3b8;padding-left:14px;color:#475569}
    & .card{padding:14px;border-radius:10px;background:#f1f5f9}}
  .entry-content > * + *{margin-top:1.15em}
}
@supports (display:grid){
  .entry-content{display:grid;row-gap:0}
  .entry-content > *{margin-top:0}
}
.entry-content > h2 + p{color:#0f766e}
${COL_CSS}`,
  page: (kind, body, title) => doc(undefined, `${HEADER}${col(kind, `<main class="site-main"><article class="entry">${titleOn(kind, `<h1 class="entry-title">${title}</h1>`)}<div class="entry-content ecx-content">${body}</div></article></main>`)}${FOOTER}`),
};

/* ───────────────────────── (6) @font-face ngoài ───────────────────────── */

const webfont: W13Theme = {
  name: "webfont-face", group: "A",
  source: "theme @font-face ngoài (font tải qua mạng/đĩa)",
  contentClass: "entry-content", titleClass: "entry-title",
  css: `@font-face{font-family:"W13 Sans";src:url("/_w13-font.woff2") format("woff2");font-weight:400 700;font-display:swap}
@font-face{font-family:"W13 Head";src:local("W13 Head"),url("/_w13-head.woff2") format("woff2");font-display:swap}
body{margin:0;font:17px/1.65 "W13 Sans",Georgia,serif;color:#1f2937}
h1.entry-title{font-family:"W13 Head","W13 Sans",Georgia,serif;font-size:34px;margin:16px 0 10px}
.entry-content h2{font-family:"W13 Head","W13 Sans",Georgia,serif;font-size:27px}
.entry-content p{margin:0 0 1.1em}
.card{padding:12px;border:1px solid #d1d5db}
${COL_CSS}`,
  page: (kind, body, title) => doc(undefined, `${HEADER}${col(kind, `<main class="site-main"><article class="entry">${titleOn(kind, `<h1 class="entry-title">${title}</h1>`)}<div class="entry-content ecx-content">${body}</div></article></main>`)}${FOOTER}`),
};

/* ───────────────────────── (7) RTL ───────────────────────── */

const rtl: W13Theme = {
  name: "rtl", group: "A",
  source: "theme RTL (html dir=rtl + thuộc tính logic)",
  contentClass: "entry-content", titleClass: "entry-title",
  css: `body{margin:0;font:17px/1.7 Tahoma,"Segoe UI",sans-serif;color:#1f2937;direction:rtl;text-align:right}
h1.entry-title{font-size:32px;margin:16px 0 10px;text-align:right}
.entry-content{text-align:right}
.entry-content p{margin:0 0 1.1em}
.entry-content ul{padding-inline-start:1.5rem;padding-inline-end:0}
.entry-content blockquote{margin-inline:0;border-inline-start:4px solid #94a3b8;border-inline-end:0;padding-inline-start:14px}
.card{padding:12px;border:1px solid #cbd5e1}
${COL_CSS}`,
  page: (kind, body, title) => doc(undefined, `${HEADER}${col(kind, `<main class="site-main"><article class="entry">${titleOn(kind, `<h1 class="entry-title">${title}</h1>`)}<div class="entry-content ecx-content">${body}</div></article></main>`)}${FOOTER}`, ` dir="rtl"`),
};

/* ───────────────────────── (8) dark ───────────────────────── */

const dark: W13Theme = {
  name: "dark", group: "A",
  source: "theme nền tối, chữ sáng",
  contentClass: "entry-content", titleClass: "entry-title",
  css: `html{color-scheme:dark}
body{margin:0;background:#0b1120;color:#e2e8f0;font:17px/1.7 system-ui,sans-serif}
.site-header{background:#111827;color:#e2e8f0}
h1.entry-title{color:#f8fafc;font-size:34px;margin:18px 0 12px}
.entry-content{color:#cbd5e1}
.entry-content p{margin:0 0 1.1em}
.entry-content h2{color:#f1f5f9;font-size:27px}
.entry-content a{color:#7dd3fc}
.entry-content blockquote{background:#111827;border-left:3px solid #334155;padding:10px 14px;color:#94a3b8}
.entry-content code{background:#1e293b;color:#e2e8f0}
.card{padding:12px;background:#111827;border:1px solid #1f2937;color:#cbd5e1}
${COL_CSS}`,
  page: (kind, body, title) => doc(undefined, `${HEADER}${col(kind, `<main class="site-main"><article class="entry">${titleOn(kind, `<h1 class="entry-title">${title}</h1>`)}<div class="entry-content ecx-content">${body}</div></article></main>`)}${FOOTER}`),
};

/* ───────────────────────── (9) theme lõi của CMS (core/ecomweb/frontend/themes/ecomweb-builder) ───────────────────────── */

const defaultDir = path.join(REPO, "core/ecomweb/frontend/themes/ecomweb-builder");
const defaultCss = readFileSync(path.join(defaultDir, "styles.css"), "utf8");
const defaultEditorCss = readFileSync(path.join(defaultDir, "editor.css"), "utf8");
const defaultTheme: W13Theme = {
  name: "cms-default", group: "A", noWide: true, declaredCol: true,
  source: "core/ecomweb/frontend/themes/ecomweb-builder (theme.json: editorStyles editor.css, editor.contentWidth 760px; nhóm .ecx-is-reading)",
  // editor.css của theme có 3 luật riêng khác website (đã báo theme, không thuộc khung soạn): tiêu đề h1–h6 line-height 1.25 (website 1.2), blockquote 4px nghiêng (website 3px thường), .editor-title 44px (website không có h1 này)
  // → bỏ ba luật đó khỏi phép so để phần còn lại (khối, lề, màu) so được; luật .editor-title dùng chung cho cả hai phía
  css: ":root{--ecx-color-primary:#1d4ed8}\n" + defaultCss + "\n" + defaultEditorCss.split("\n").filter((l) => /^\.editor-title/.test(l)).join("\n"),
  editorCss: ":root{--ecx-color-primary:#1d4ed8}\n" + defaultEditorCss, // admin thật chỉ nạp editorStyles (editor.css) + token
  ...(() => { const e = (JSON.parse(readFileSync(path.join(defaultDir, "theme.json"), "utf8")) as { editor?: { contentWidth?: string; contentClass?: string; titleClass?: string } }).editor ?? {}; return { contentWidth: e.contentWidth, contentClass: e.contentClass, titleClass: e.titleClass }; })(),
  page: (kind, body, title) => doc(undefined,
    `<div class="ecx-content"><main class="ecx-template"><div class="ecx-group ecx-is-reading"><article class="entry type-${kind === "cpt" ? "post" : kind}">` +
    `${titleOn(kind, `<h1 class="entry-title editor-title">${title}</h1>`)}` +
    `<div class="entry-content ecx-content">${body}</div></article></div></main></div>`), // website thật: nhóm đọc nằm TRONG .ecx-content gốc
};

/* ───────────────────────── (10) theme thật trong /Volumes/SSD-1/Code/ecomweb/themes ───────────────────────── */

interface RealDef { dir: string; name: string; contentWidth?: string; contentClass?: string; titleClass?: string; wrapper: (kind: W13Kind, body: string, title: string) => string }
const THEMES_DIR = path.join(REPO, "themes");
const readTheme = (dir: string, f: string) => readFileSync(path.join(THEMES_DIR, dir, f), "utf8");

const realDefs: RealDef[] = [
  {
    dir: "ecomcx-theme", name: "real-ecomcx-theme", contentWidth: "1062px", contentClass: "prose", titleClass: "editor-title",
    // templates/single.tsx:22-32 (infoNews h1 + PostContent className="content prose max-w-none") · templates/page.tsx:23
    wrapper: (kind, body, title) => `<main id="pNewsDetail"><section class="newsWrap"><div class="container"><div class="infoNews">${titleOn(kind, `<h1>${title}</h1>`)}</div><div class="content prose max-w-none ecx-content">${body}</div></div></section></main>`,
  },
  {
    dir: "ecomcx-news", name: "real-ecomcx-news", contentWidth: "760px", titleClass: "editor-title",
    // templates/single.tsx:147-148 <div class="nd-entry-content"><PostContent post={post} /></div>
    wrapper: (kind, body, title) => `<article class="nd-single nd-single--standard"><div class="nd-container"><header class="nd-single-header">${titleOn(kind, `<h1 class="nd-single-title">${title}</h1>`)}</header><div class="nd-single-layout"><div class="nd-single-content-wrap"><div class="nd-entry-content"><div class="entry-content ecx-content">${body}</div></div></div><aside class="nd-single-sidebar-wrap"></aside></div></div></article>`,
  },
  {
    dir: "ecomcx-cosmetics", name: "real-ecomcx-cosmetics", contentWidth: "820px", titleClass: "editor-title",
    // templates/single.tsx:194-196 <div style={{fontSize:"15px",lineHeight:"1.8"}}><PostContent content={post.content} /></div>
    wrapper: (kind, body, title) => `<div class="cosmetsy-wrapper"><div class="cosmetsy-container"><div style="max-width:800px;margin:0 auto">${titleOn(kind, `<h1 class="cosmetsy-serif" style="font-size:40px;font-weight:700;color:var(--color-dark);margin:0 0 20px 0;line-height:1.25">${title}</h1>`)}<div style="font-size:13px;color:var(--color-muted);margin-bottom:32px;padding-bottom:16px;border-bottom:1px solid var(--color-border-light)">Đăng ngày: 18/10/2026</div><div style="font-size:16px;line-height:1.8;color:var(--color-text)"><div class="entry-content ecx-content">${body}</div></div></div></div></div>`,
  },
  {
    dir: "ecomcx-kidzone", name: "real-kidzone", contentWidth: "820px", contentClass: "view-prose", titleClass: "editor-title",
    // templates/single.tsx:5-8 <article class="view-root view-wrap"><h1 class="view-title">…<PostContent post={post} className="view-prose" />
    wrapper: (kind, body, title) => `<article class="view-root view-wrap">${titleOn(kind, `<h1 class="view-title">${title}</h1>`)}<div class="view-prose ecx-content">${body}</div></article>`,
  },
  {
    dir: "kidstore", name: "real-kidstore", contentWidth: "820px", contentClass: "view-prose", titleClass: "editor-title",
    wrapper: (kind, body, title) => `<article class="view-root view-wrap">${titleOn(kind, `<h1 class="view-title">${title}</h1>`)}<div class="view-prose ecx-content">${body}</div></article>`,
  },
  {
    dir: "blank-builder", name: "real-blank-builder", contentWidth: "960px", titleClass: "editor-title",
    wrapper: (kind, body, title) => `<main class="blank-main"><div class="container">${titleOn(kind, `<h1 class="page-title">${title}</h1>`)}<div class="entry-content ecx-content">${body}</div></div></main>`,
  },
];

export const W13_REAL: W13Theme[] = realDefs.map((d) => {
  const tj = JSON.parse(readFileSync(path.join(THEMES_DIR, d.dir, "theme.json"), "utf8")) as { pageTemplates?: Record<string, string>; editor?: { contentWidth?: string; contentClass?: string; titleClass?: string }; editorStyles?: string[] };
  // CSS website = đúng các file layout.tsx nạp (theo thứ tự), bỏ @import mạng; styles.css có @import "tailwindcss" → biên dịch Tailwind từ class trong HTML trang
  const layoutSrc = readTheme(d.dir, "layout.tsx");
  const imports = [...layoutSrc.matchAll(/import\s+"(\.\/[^"]+\.css)"/g)].map((m) => m[1]);
  const files = imports.length ? imports : ["./styles.css"];
  let tailwind = false;
  const css = files.map((f) => {
    const s = readTheme(d.dir, f.replace(/^\.\//, ""));
    if (/@import\s+"tailwindcss"/.test(s)) { tailwind = true; return s.replace(/@import[^;]+;/g, "").replace(/@theme\s*\{[^}]*\}/g, ""); }
    return s.replace(/@import\s+url\([^)]*\)[^;]*;/g, "");
  }).join("\n");
  const editorCss = [...(tj.editorStyles ?? []), "editor.css"].map((f) => readTheme(d.dir, f)).join("\n");
  return {
    name: d.name, group: "A", source: `themes/${d.dir} (theme.json editorStyles=${JSON.stringify(tj.editorStyles)}, editor=${JSON.stringify(tj.editor ?? {})}; CSS website: ${files.join("+")}${tailwind ? " + Tailwind" : ""})`,
    css, editorCss, tailwind, declaredCol: true,
    // admin chỉ mở khung rộng (fluid) khi mẫu trang tên full-width / canvas / landing — theme không khai mẫu đó thì không bao giờ rộng
    noWide: !Object.keys(tj.pageTemplates ?? {}).some((k) => /^(full-width|canvas|landing)$/.test(k)),
    contentWidth: tj.editor?.contentWidth ?? d.contentWidth, contentClass: tj.editor?.contentClass ?? d.contentClass, titleClass: tj.editor?.titleClass ?? d.titleClass,
    page: (kind, body, title) => doc(undefined, `${HEADER}${d.wrapper(kind, body, title)}${FOOTER}`),
  };
});

/* ───────────────────────── (11) theme KHÔNG khai gì (nhóm B) — so với WP (Tailwind 28.6%, cổ điển 39%) ───────────────────────── */

/** Theme kiểu Tailwind nhưng KHÔNG khai editorStyles/editing → khung soạn dùng nền mặc định (không Times, cột 760). */
const nodeclTailwind: W13Theme = {
  name: "nodecl-tailwind", group: "B",
  source: "theme Tailwind, theme.json KHÔNG khai editorStyles/token/editor",
  tailwind: true, editorCss: "", css: "",
  page: (kind, body, title) => doc(undefined, `<article class="bg-white"><div class="mx-auto max-w-7xl px-4 py-9"><div class="max-w-[820px] mx-auto">${titleOn(kind, `<h1 class="text-4xl font-bold leading-tight text-slate-900">${title}</h1>`)}<div class="space-y-10 text-[17px] leading-[1.68] text-slate-700">${col(kind, `<div class="entry-content ecx-content">${body}</div>`)}</div></div></div></article>`),
};

/** Theme cổ điển (CSS thuần cho .entry-content) nhưng KHÔNG khai gì trong theme.json. */
const nodeclClassic: W13Theme = {
  name: "nodecl-classic", group: "B",
  source: "theme cổ điển CSS thuần, theme.json KHÔNG khai gì",
  editorCss: "",
  css: `body{margin:0;font:16px/1.65 Georgia,"Times New Roman",serif;color:#222}
h1.entry-title{font:700 32px/1.25 Georgia,serif;margin:20px 0 10px}
.entry-content p{margin:0 0 1em}
.entry-content h2{font-size:25px;line-height:1.3;margin:1.6em 0 .7em;color:#14532d}
.entry-content blockquote{border-left:4px solid #b91c1c;padding-left:14px;color:#555}
.entry-content img{max-width:100%;height:auto}
.card{padding:10px;border:1px solid #ddd}`,
  page: (kind, body, title) => doc(undefined, `${HEADER}${col(kind, `<main class="site-main"><article class="entry">${titleOn(kind, `<h1 class="entry-title">${title}</h1>`)}<div class="entry-content ecx-content">${body}</div></article></main>`)}${FOOTER}`),
};

const FIXTURES_RAW: W13Theme[] = [
  ...W13_FROM_MATRIX,
  blockTheme("block-500", 500, 800),
  blockTheme("block-840", 840, 1100),
  blockTheme("block-1000", 1000, 1280),
  pseudos, mediaMany, modernCss, webfont, rtl, dark, defaultTheme,
  nodeclTailwind, nodeclClassic,
];
/** Website không đệm cột (chỉ .w13-col max-width) → contentWidth là cột chữ thật (declaredCol). */
export const W13_FIXTURES: W13Theme[] = FIXTURES_RAW.map((t) => ({ ...t, declaredCol: t.declaredCol ?? (t.css.includes("w13-col{max-width:760px;margin-inline:auto}") ? true : undefined) }));
export const W13_ALL: W13Theme[] = [...W13_FIXTURES, ...W13_REAL];

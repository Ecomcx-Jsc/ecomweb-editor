/**
 * Bộ theme thử cho ma trận parity: mỗi theme = CSS + chuỗi tổ tiên / class của website quanh nội dung.
 * Không theme nào là "site thật": chỉ là các kiểu dựng theme phổ biến mà khung soạn phải khớp.
 */
export interface ThemeFixture {
  name: string;
  /** CSS thô (không có Tailwind); `tailwind: true` → biên dịch thêm Tailwind từ class trong HTML. */
  css: string;
  tailwind?: boolean;
  /** Bề rộng cột theme khai (theme.json editing.contentWidth) — undefined = không khai. */
  contentWidth?: string;
  /** Giá trị theme khai ở theme.json › editor (contentClass / titleClass) — tác giả điền, khung soạn không dò trang thật. */
  contentClass?: string;
  titleClass?: string;
  /** editor.css của theme; không có = dùng đúng CSS website (case a). */
  editorCss?: string;
  /** HTML trang: `kind` post = mẫu bài (cột đọc); wide = mẫu toàn bề rộng / landing (không cột). */
  page(kind: "post" | "wide", body: string, title: string): string;
  /** Ô chưa đạt 100% và lý do (không làm đỏ test, vẫn ghi vào ma trận). */
  knownGaps?: Array<{ viewport: number; reason: string }>;
}

const html = (bodyClass: string | undefined, inner: string) => `<!doctype html><html lang="vi"><head></head><body${bodyClass ? ` class="${bodyClass}"` : ""}>${inner}</body></html>`;
const HEADER = `<header class="site-header"><a class="logo" href="/">Logo</a><nav><a href="/a">Một</a> <a href="/b">Hai</a></nav></header>`;

/** (a) lưới breakout trên .entry-content + :first-child / :last-child + header flex */
const breakout: ThemeFixture = {
  name: "breakout-grid",
  contentClass: "entry-content",
  titleClass: "entry-title",
  css: `body{margin:0;font:16px/1.6 Georgia,serif;color:#222}
.site-header{display:flex;justify-content:space-between;align-items:center;padding:16px 24px;background:#eee}
.site-header nav a{margin-left:12px}
h1{font:700 34px/1.2 Georgia,serif;margin:24px 0}
.entry-content{display:grid;grid-template-columns:1fr min(640px,100%) 1fr}
.entry-content>*{grid-column:2;margin-block:0 16px}
.entry-content>.ecx-align-wide,.entry-content>.ecx-align-full{grid-column:1/-1;max-width:none;margin-inline:0}
.entry-content>:first-child{border-top:3px solid #d00;margin-top:0}
.entry-content>p:first-child{margin-top:0}
.card:last-child{background:#0a7;color:#fff}
.card{padding:12px;border:1px solid #ccc}
.entry-content h2{font-size:26px;margin-top:32px}
.entry-content blockquote{border-left:4px solid #888;margin-left:0;padding-left:16px}`,
  page: (kind, body, title) => html(undefined, `${HEADER}<main class="site-main"><article><h1 class="entry-title">${title}</h1><div class="entry-content ecx-content">${body}</div></article></main>`),
};

/** (b) kiểu Tailwind: chữ ở tổ tiên (text-[17px]), cột do max-w của tổ tiên */
const tailwind: ThemeFixture = {
  name: "tailwind-ancestors",
  tailwind: true,
  contentClass: "entry-content text-[17px] leading-[1.68] text-slate-700 sm:text-lg",
  titleClass: "text-4xl font-bold leading-tight text-slate-900",
  contentWidth: "820px",
  css: `.entry-content .ecx-align-wide{max-width:1100px}`,
  page: (kind, body, title) => html(undefined, kind === "post"
    ? `<article class="bg-white"><div class="mx-auto max-w-7xl px-4 py-9"><div class="min-w-0 max-w-[820px] mx-auto"><section class="space-y-4"><h1 class="text-4xl font-bold leading-tight text-slate-900">${title}</h1></section><div class="space-y-10 text-[17px] leading-[1.68] text-slate-700 sm:text-lg"><section class="space-y-4"><div class="entry-content ecx-content">${body}</div></section></div></div></div></article>`
    : `<article class="bg-white"><div class="w-full py-9"><section><h1 class="text-4xl font-bold leading-tight text-slate-900">${title}</h1></section><div class="text-[17px] leading-[1.68] text-slate-700"><div class="entry-content ecx-content">${body}</div></div></div></article>`),
};

/** (c) theme không khai CSS editor, chỉ có style tối thiểu; cột 760px do chính website (mặc định của khung soạn) */
const plain: ThemeFixture = {
  name: "no-editor-css",
  contentClass: "entry-content",
  css: `body{margin:0;font:18px/1.7 system-ui,sans-serif;color:#111}.container{max-width:760px;margin:0 auto;padding:0 1rem}.full{width:100%}h1{font-size:2.2rem}`,
  page: (kind, body, title) => html(undefined, `<div class="${kind === "post" ? "container" : "full"}"><h1>${title}</h1><div class="entry-content ecx-content">${body}</div></div>`),
};

/** (d) theme khai editing.contentWidth (cột 900px) */
const declared: ThemeFixture = {
  name: "declared-width",
  contentClass: "entry-content",
  contentWidth: "900px",
  css: `:root{--ecx-content-width:900px}
body{margin:0;font:17px/1.65 "Helvetica Neue",Arial,sans-serif;color:#1d2433}.col{max-width:900px;margin:0 auto;padding:0 1rem}.fullw{width:100%}h1{font-size:40px;line-height:1.15}.entry-content p{margin:0 0 1.1em}.entry-content>p:first-child{font-size:20px}`,
  page: (kind, body, title) => html(undefined, `<main class="${kind === "post" ? "col" : "fullw"}"><h1>${title}</h1><div class="entry-content ecx-content">${body}</div></main>`),
};

/** (e) body{display:grid} phá khung: khung soạn bỏ luật bố cục của body, nên website phải khớp dù body là lưới */
const bodyGrid: ThemeFixture = {
  name: "body-grid",
  contentClass: "entry-content",
  // editor.css bỏ luật lưới của body (khung soạn có body riêng): cột do contentWidth
  editorCss: `body{margin:0;font:16px/1.6 Verdana,sans-serif;color:#333}h1{font-size:30px}`,
  css: `body{margin:0;font:16px/1.6 Verdana,sans-serif;color:#333}body.layout-grid{display:grid;place-items:start center}.wrap{width:min(calc(100% - 2rem),760px);padding:0 1rem}.wrap-wide{width:100%}h1{font-size:30px}`,
  page: (kind, body, title) => html("layout-grid", `<div class="${kind === "post" ? "wrap" : "wrap-wide"}"><h1>${title}</h1><div class="entry-content ecx-content">${body}</div></div>`),
};

/** (f) theme kiểu khối: is-layout-constrained, contentSize 640 / wideSize 960 */
const blockTheme: ThemeFixture = {
  name: "block-theme",
  contentClass: "entry-content is-layout-constrained",
  knownGaps: [{ viewport: 390, reason: "<img> trần rộng 400px tràn khung 390 vì luật `> * { max-width: 640px }` của theme thắng max-width:100% của nội dung; ở khung soạn luật đó rơi vào <figure>, <img> bên trong vẫn bị max-width:100% chặn" }],
  css: `body{margin:0;font:18px/1.7 Georgia,serif;color:#222}h1{font-size:36px;margin:0 auto 24px;max-width:640px}
.is-layout-constrained>*{max-width:640px;margin-inline:auto}
.is-layout-constrained>.ecx-align-wide{max-width:960px}
.is-layout-constrained>.ecx-align-full{max-width:none;margin-inline:0}
.is-layout-constrained>*+*{margin-block-start:1.2em}
.card{padding:12px;border:1px solid #bbb}`,
  page: (kind, body, title) => html(undefined, `<main class="wp-site-blocks"><h1>${title}</h1><div class="entry-content is-layout-constrained ecx-content">${body}</div></main>`),
};

export const THEMES: ThemeFixture[] = [breakout, tailwind, plain, declared, bodyGrid, blockTheme];

const T = (text: string) => ({ type: "text", text });
const P = (cls: string, text: string) => ({ type: "paragraph", attrs: { className: cls }, content: [T(text)] });
const LI = (s: string) => ({ type: "listItem", content: [{ type: "paragraph", content: [T(s)] }] });
const card = (n: number) => ({ type: "group", attrs: { className: "card" }, content: [{ type: "paragraph", content: [T(`Thẻ số ${n}: nội dung thẻ.`)] }] });
export const IMG = `http://localhost:${process.env.PG_PORT ?? 5199}/sample.svg`;

/** Nội dung chung: mở đầu, H2, nhóm wide 3 thẻ (grid), nhóm row 2 ô (flex), ảnh, danh sách, trích dẫn, đoạn kết. */
export const COMMON_DOC = { type: "doc", content: [
  P("t-open", "Đoạn mở đầu của bài viết, đủ dài để xuống dòng khi cột hẹp lại một chút nữa cho chắc."),
  { type: "heading", attrs: { level: 2, className: "t-h2" }, content: [T("Tiêu đề cấp hai")] },
  { type: "group", attrs: { align: "wide", className: "t-wide", style: { layout: { type: "grid", columns: { base: 3, tablet: 3, mobile: 1 } }, gap: { base: "md" } } }, content: [card(1), card(2), card(3)] },
  { type: "group", attrs: { className: "t-row", style: { layout: { type: "flex", direction: { base: "row" } }, gap: { base: "md" } } }, content: [
    { type: "group", attrs: { className: "t-cell" }, content: [{ type: "paragraph", content: [T("Ô trái")] }] },
    { type: "group", attrs: { className: "t-cell" }, content: [{ type: "paragraph", content: [T("Ô phải")] }] } ] },
  { type: "image", attrs: { src: IMG, alt: "Ảnh mẫu" } },
  { type: "bulletList", attrs: { className: "t-list" }, content: [LI("Mục thứ nhất"), LI("Mục thứ hai")] },
  { type: "blockquote", attrs: { className: "t-quote" }, content: [{ type: "paragraph", content: [T("Một câu trích dẫn đáng nhớ.")] }] },
  P("t-last", "Đoạn kết của bài viết."),
] };

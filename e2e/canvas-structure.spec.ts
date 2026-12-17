import { expect, test } from "@playwright/test";
import { canvas, open } from "./helpers";

/** Cây DOM của khung soạn lặp chuỗi tổ tiên của website: class nội dung chỉ ở phần tử nội dung, header rộng hết khung, UI không là con của khối. */
const GRID = ".entry-content{display:grid;grid-template-columns:1fr 640px 1fr}.entry-content>*{grid-column:2}.ecx-template-header,header{display:flex}";

test("hiện template: gốc mang class template, chỉ khối Nội dung bài mang class nội dung; header rộng hết khung (lưới của theme không co header)", async ({ page }) => {
  const q = new URLSearchParams({ frame: "1", bare: "1", templateClass: "ecx-template ecx-template-single", contentClass: "entry-content prose", css: GRID });
  const c = await open(page, `?${q}`);
  const root = c.locator(".ecx-canvas-root");
  await expect(root).toHaveClass(/ecx-template-single/);
  await expect(root).not.toHaveClass(/entry-content/);
  const content = c.locator(".ecx-post-content");
  await expect(content).toHaveClass(/entry-content/);
  const m = await c.locator("body").evaluate((b) => {
    const r = b.querySelector(".ecx-canvas-root")!.getBoundingClientRect(), h = b.querySelector("header")!.getBoundingClientRect();
    return { root: r.width, header: h.width, body: b.clientWidth };
  });
  expect(Math.abs(m.header - m.root)).toBeLessThanOrEqual(1);
  expect(m.root).toBeGreaterThanOrEqual(m.body - 1);
});

test("nút + cuối nhóm không là con của nhóm: con cuối là khối cuối thật; tiêu đề không là con đầu của vùng nội dung", async ({ page }) => {
  const doc = { type: "doc", content: [{ type: "group", attrs: { className: "g" }, content: [{ type: "paragraph", content: [{ type: "text", text: "Một" }] }, { type: "paragraph", content: [{ type: "text", text: "Hai" }] }] }] };
  await page.addInitScript((d) => { (window as unknown as { __INJECT_DOC__: unknown }).__INJECT_DOC__ = d; }, doc);
  await page.setViewportSize({ width: 1440, height: 900 });
  const q = new URLSearchParams({ title: "x", titleText: "Tiêu đề", bare: "1", contentClass: "entry-content" });
  await page.goto(`/?${q}`);
  const c = canvas(page);
  const g = c.locator(".g");
  await expect(g).toBeVisible();
  const b = (await g.boundingBox())!;
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await expect(c.locator(".ecx-tail-overlay")).toBeVisible(); // nút hiện khi rê chuột…
  const s = await g.evaluate((el) => ({ kids: el.children.length, last: el.lastElementChild!.tagName, ui: el.querySelectorAll("button, [data-ecx-ui]").length }));
  expect(s).toEqual({ kids: 2, last: "P", ui: 0 }); // …nhưng không nằm trong cây của nhóm
  const t = await c.locator("body").evaluate((body) => {
    const content = body.querySelector(".ecx-canvas-root")!, title = body.querySelector(".ecx-doc-title-wrap")!;
    return { inside: content.contains(title), first: content.firstElementChild!.getAttribute("data-type"), before: !!(title.compareDocumentPosition(content) & Node.DOCUMENT_POSITION_FOLLOWING) };
  });
  expect(t).toEqual({ inside: false, first: "group", before: true });
});

test("theme không có CSS riêng (chỉ CSS nền của nội dung): cột đọc mặc định, chữ không sát mép, khung hẹp vẫn có lề", async ({ page }) => {
  for (const vw of [1440, 390]) {
    await page.setViewportSize({ width: vw, height: 900 });
    const c = await open(page, "?doc=post&bare=1");
    const m = await c.locator(".ecx-canvas-root > p").first().evaluate((p) => { const r = p.getBoundingClientRect(); return { left: r.left, width: r.width, vw: p.ownerDocument.documentElement.clientWidth }; });
    expect(m.left).toBeGreaterThanOrEqual(16);
    expect(m.width).toBeLessThanOrEqual(820);
    if (vw === 390) expect(m.width).toBe(m.vw - 32);
  }
});

test("theme không khai CSS: nền mặc định — font hệ thống, giãn dòng 1.65, màu chữ theo token (không Times 16px)", async ({ page }) => {
  const c = await open(page, "?doc=post&bare=1");
  const s = await c.locator(".ecx-canvas-root > p").first().evaluate((p) => { const cs = getComputedStyle(p); return { font: cs.fontFamily, lh: parseFloat(cs.lineHeight) / parseFloat(cs.fontSize), color: cs.color }; });
  expect(s.font).not.toMatch(/times/i);
  expect(s.font).toMatch(/system-ui|sans-serif/);
  expect(s.lh).toBeCloseTo(1.65, 2);
  expect(s.color).toBe("rgb(15, 30, 41)");
});

test("editor.css độc (ẩn mọi thứ, đổi body, nhắm toàn trang) không phá giao diện quản trị ngoài iframe", async ({ page }) => {
  await page.goto(`/?bare=1&css=${encodeURIComponent("html,body,*{display:none!important}body{position:fixed;inset:0;background:red}")}`);
  await expect(page.locator("iframe[data-ecx-canvas]")).toBeVisible();
  expect(await page.evaluate(() => getComputedStyle(document.body).display)).not.toBe("none");
});

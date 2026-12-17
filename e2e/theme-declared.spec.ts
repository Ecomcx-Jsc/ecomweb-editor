import { expect, test, type Page } from "@playwright/test";
import { canvas } from "./helpers";

/**
 * Khung soạn giống website (đợt 13 / fix18): theme khai bề rộng cột chữ (contentWidthDeclared) thì
 * - gutter 1rem của trình soạn không trừ vào cột (E3);
 * - theme đặt display:grid cho chính phần tử nội dung vẫn giữ cột (E5);
 * - @import từ nguồn ngoài bị chặn (E16); ảnh trần lấy lề / max-width theo luật theme (E4, E7).
 */
const DOC = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Xin chào" }] }, { type: "image", attrs: { src: "/sample.svg", alt: "x", className: "w13-img" } }, { type: "paragraph", content: [{ type: "text", text: "Hết" }] }] };

async function load(page: Page, css: string, query: string) {
  await page.route("**/_decl-test.css", (r) => r.fulfill({ contentType: "text/css", body: css }));
  await page.addInitScript((d) => { (window as unknown as { __INJECT_DOC__: unknown }).__INJECT_DOC__ = d; }, DOC);
  await page.goto(`/?bare=1&cssUrl=/_decl-test.css&contentClass=entry-content&${query}`);
  await expect(canvas(page).locator(".ecx-canvas-root")).toBeVisible();
  await page.waitForTimeout(400);
}
const rootWidth = (page: Page) => canvas(page).locator(".ecx-canvas-root").evaluate((r) => Math.round(r.getBoundingClientRect().width));

test("E3: cột theme khai không trừ gutter ở khung hẹp; chưa khai thì có gutter 1rem", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 900 });
  const phone = async () => { await page.getByRole("button", { name: "Điện thoại", exact: true }).first().click(); await page.waitForTimeout(400); };
  await load(page, "body{margin:0}", "contentWidth=760px&declared=1");
  await phone();
  expect(await rootWidth(page)).toBe(390);
  await load(page, "body{margin:0}", "contentWidth=760px");
  await phone();
  expect(await rootWidth(page)).toBe(358);
});

test("E5: display:grid trên phần tử nội dung vẫn giữ cột đã khai", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await load(page, "body{margin:0}.entry-content{display:grid;row-gap:0}", "contentWidth=760px&declared=1");
  expect(await rootWidth(page)).toBe(760);
});

test("E4/E7: ảnh trần lấy lề và max-width theo luật theme", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await load(page, "body{margin:0}.entry-content>*+*{margin-top:30px}.entry-content>*{max-width:500px}.entry-content figure{margin:5em 0}", "contentWidth=760px&declared=1");
  const img = canvas(page).locator(".ecx-canvas-root figure[data-type=image] > img");
  const m = await img.evaluate((e) => { const c = getComputedStyle(e), f = getComputedStyle(e.parentElement!); return { mt: c.marginTop, mw: c.maxWidth, fmt: f.marginTop }; });
  expect(m).toEqual({ mt: "30px", mw: "500px", fmt: "0px" });
});

import { expect, test } from "@playwright/test";
import { canvas, clickEnd, open, state, texts } from "./helpers";

/** Khung Máy tính vẽ ở bề rộng cửa sổ rồi thu (transform): mọi thao tác chuột phải trúng đúng chỗ. */
test.describe("khung bị thu (cửa sổ 1280)", () => {
  test.beforeEach(async ({ page }) => { await page.setViewportSize({ width: 1280, height: 800 }); });

  const scaleOf = (page: import("@playwright/test").Page) => page.locator("iframe[data-ecx-canvas]").evaluate((f) => f.getBoundingClientRect().width / (f as HTMLElement).offsetWidth);

  test("khung có thu, không thanh cuộn ngang", async ({ page }) => {
    await open(page, "?doc=post");
    expect(await scaleOf(page)).toBeLessThan(0.99);
    const o = await page.evaluate(() => { const w = document.querySelector(".ecx-canvas-wrap") as HTMLElement; return { sw: document.documentElement.scrollWidth, ww: innerWidth, ox: getComputedStyle(w).overflowX }; });
    expect(o.sw).toBeLessThanOrEqual(o.ww + 1);
    expect(o.ox).toBe("hidden");
  });

  test("đặt con trỏ + chọn chữ kéo chuột + gõ", async ({ page }) => {
    const c = await open(page, "?doc=post");
    const el = c.locator("[data-ecx-rich]", { hasText: "Nội dung bài viết." }).first();
    const b = (await el.boundingBox())!;
    await page.mouse.click(b.x + 12, b.y + b.height / 2);
    await expect(el).toBeFocused();
    await page.waitForTimeout(500); // tránh bị tính là nhấp đúp
    await page.mouse.move(b.x + 6, b.y + b.height / 2);
    await page.mouse.down();
    await page.mouse.move(b.x + Math.min(b.width - 6, 120), b.y + b.height / 2, { steps: 6 });
    await page.mouse.up();
    await expect.poll(() => el.evaluate((e) => e.ownerDocument.getSelection()!.toString().length)).toBeGreaterThan(2);
    const r = await el.evaluate((e) => { const rg = e.ownerDocument.getSelection()!.getRangeAt(0).getBoundingClientRect(); const x = e.getBoundingClientRect(); return rg.left >= x.left - 1 && rg.right <= x.right + 1; });
    expect(r).toBe(true);
  });

  test("thanh công cụ khối nổi đúng chỗ khối, menu / và nút + mở gần con trỏ", async ({ page }) => {
    const c = await open(page, "?doc=post");
    const el = c.locator("[data-ecx-rich]", { hasText: /\S{4,}/ }).first();
    await el.click();
    const bar = page.locator(".ecx-block-toolbar, [data-ecx-block-toolbar]").first();
    if (await bar.count()) {
      const bb = (await bar.boundingBox())!, eb = (await el.boundingBox())!;
      expect(Math.abs(bb.x - eb.x)).toBeLessThan(eb.width);
      expect(bb.y).toBeLessThan(eb.y + eb.height + 80);
      expect(bb.y).toBeGreaterThan(eb.y - 120);
    }
    await clickEnd(c, "Đoạn thứ hai.");
    await page.keyboard.press("Enter");
    await page.keyboard.type("/");
    const menu = page.locator(".ecx-inserter-popover");
    await expect(menu).toBeVisible();
    const mb = (await menu.boundingBox())!, eb = (await c.locator("[data-ecx-rich]", { hasText: "/" }).last().boundingBox())!;
    expect(Math.abs(mb.y - (eb.y + eb.height))).toBeLessThan(300);
    expect(mb.x + mb.width).toBeLessThanOrEqual(1281);
    await page.keyboard.press("Escape");
  });

  test("kéo thả khối đổi thứ tự bằng chuột", async ({ page }) => {
    const c = await open(page, "?doc=post");
    const before = await texts(page);
    const blocks = c.locator(".ecx-canvas-root > .ecx-block, .ecx-canvas-root .ecx-block[data-ecx-block]");
    const n = await blocks.count();
    expect(n).toBeGreaterThan(2);
    const a = blocks.nth(0), z = blocks.nth(Math.min(2, n - 1));
    await a.hover();
    const handle = page.locator("[data-ecx-drag-handle], .ecx-drag-handle").first();
    if (!(await handle.count())) test.skip(true, "không có tay nắm kéo");
    const hb = (await handle.boundingBox())!, zb = (await z.boundingBox())!;
    await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2);
    await page.mouse.down();
    await page.mouse.move(zb.x + zb.width / 2, zb.y + zb.height - 4, { steps: 12 });
    await page.mouse.up();
    expect(await texts(page)).not.toEqual(before);
  });

  test("resize ảnh bằng tay nắm", async ({ page }) => {
    const c = await open(page, "?doc=post");
    const img = c.locator(".ecx-canvas-root figure img, .ecx-canvas-root .ecx-image img").first();
    if (!(await img.count())) test.skip(true, "tài liệu mẫu không có ảnh");
    await img.click();
    const h = c.locator(".ecx-image-handle").first();
    await expect(h).toBeVisible();
    const w0 = (await img.evaluate((e) => (e as HTMLElement).offsetWidth));
    const hb = (await h.boundingBox())!;
    await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2);
    await page.mouse.down();
    await page.mouse.move(hb.x + hb.width / 2 - 60, hb.y + hb.height / 2, { steps: 5 });
    await page.mouse.up();
    const w1 = await img.evaluate((e) => (e as HTMLElement).offsetWidth);
    expect(w1).toBeLessThan(w0);
  });

  test("cuộn khung + nút Vừa khung hiện khi thu quá nhỏ", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await open(page, "?doc=post");
    await page.addStyleTag({ content: ".ecx-canvas-wrap{max-width:600px}" }); // chỗ trống hẹp → tỉ lệ < MIN_FIT
    const fit = page.locator(".ecx-canvas-fit");
    await expect(fit).toBeVisible();
    await expect.poll(() => scaleOf(page)).toBeLessThan(0.6);
    await fit.click();
    await expect.poll(() => scaleOf(page)).toBeGreaterThan(0.99);
    const cw = await page.locator("iframe[data-ecx-canvas]").evaluate((f) => (f as HTMLIFrameElement).contentWindow!.innerWidth);
    expect(cw).toBeLessThan(700);
    await fit.click();
    await expect.poll(() => scaleOf(page)).toBeLessThan(0.6);
    void state;
  });
});

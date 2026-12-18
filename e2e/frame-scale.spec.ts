import { expect, test } from "@playwright/test";
import { canvas, clickEnd, open, state, texts } from "./helpers";

/** Khung Máy tính vẽ ở bề rộng cửa sổ rồi thu (transform): mọi thao tác chuột phải trúng đúng chỗ. */
test.describe("khung bị thu (chế độ Đúng như website, cửa sổ 1280)", () => {
  test.beforeEach(async ({ page }) => { await page.setViewportSize({ width: 1280, height: 800 }); await page.addInitScript(() => localStorage.setItem("ecx-editor-prefs", JSON.stringify({ exactView: true }))); });

  const scaleOf = (page: import("@playwright/test").Page) => page.locator("iframe[data-ecx-canvas]").evaluate((f) => f.getBoundingClientRect().width / (f as HTMLElement).offsetWidth);

  test("khung có thu, không thanh cuộn ngang", async ({ page }) => {
    await open(page, "?doc=post");
    await expect.poll(() => scaleOf(page)).toBeLessThan(0.99); // transform thu chỉ có sau khi đo bề rộng cửa sổ
    const o = await page.evaluate(() => { const w = document.querySelector(".ecx-canvas-wrap") as HTMLElement; return { sw: document.documentElement.scrollWidth, ww: innerWidth, ox: getComputedStyle(w).overflowX }; });
    expect(o.sw).toBeLessThanOrEqual(o.ww + 1);
    expect(o.ox).toBe("hidden");
  });

  test("đặt con trỏ + chọn chữ kéo chuột + gõ", async ({ page }) => {
    const c = await open(page, "?doc=post");
    const el = c.locator("[data-ecx-rich]", { hasText: "Nội dung bài viết." }).first();
    // Playwright không nhân tỉ lệ thu của khung khi tính boundingBox phần tử trong iframe → tự quy đổi sang toạ độ trang
    const rectOf = () => el.evaluate((e) => { const f = e.ownerDocument.defaultView!.frameElement as HTMLElement, fr = f.getBoundingClientRect(), sc = fr.width / f.offsetWidth, r = e.getBoundingClientRect(); return { x: fr.left + r.left * sc, y: fr.top + r.top * sc, width: r.width * sc, height: r.height * sc }; });
    let b = await rectOf();
    await page.mouse.click(b.x + 12, b.y + b.height / 2);
    await expect(el).toBeFocused();
    await page.waitForTimeout(500); // tránh bị tính là nhấp đúp
    b = await rectOf(); // chọn khối mở bảng phải → khung đổi bề rộng, tỉ lệ thu đổi: đo lại trước khi kéo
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
});

test.describe("công tắc Đúng như website", () => {
  test("mặc định chữ đúng cỡ thật; bật → vẽ ở bề rộng cửa sổ + nhãn tỉ lệ; tắt → trở lại", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    const c = await open(page, "?doc=post");
    const frame = page.locator("iframe[data-ecx-canvas]");
    const scale = () => frame.evaluate((f) => f.getBoundingClientRect().width / (f as HTMLElement).offsetWidth);
    const inner = () => frame.evaluate((f) => (f as HTMLIFrameElement).contentWindow!.innerWidth);
    const p = c.locator("[data-ecx-rich]", { hasText: "Nội dung bài viết." }).first();
    await p.evaluate((e) => { (e as HTMLElement).style.fontSize = "17px"; (e as HTMLElement).style.display = "block"; });
    const px = () => p.evaluate((e) => { const r = document.createRange(); r.setStart(e, 0); r.setEnd(e, 0); const f = frameEl(e); return f; function frameEl(n: Element) { const fr = n.ownerDocument.defaultView!.frameElement as HTMLElement; return parseFloat(getComputedStyle(n).fontSize) * (fr.getBoundingClientRect().width / fr.offsetWidth); } });
    expect(await scale()).toBeGreaterThan(0.999);
    expect(await px()).toBeCloseTo(17, 1);
    const sw = page.locator("[data-ecx-exact-view]");
    await expect(sw).toHaveCount(0);
    await page.getByRole("button", { name: "Tuỳ chọn", exact: true }).click();
    await page.getByRole("menuitemcheckbox", { name: /Xem theo màn hình thật/ }).click();
    await expect.poll(inner).toBe(1280);
    await expect(sw).toContainText("%");
    await expect.poll(px).toBeLessThan(16.5);
    await sw.click();
    await expect.poll(scale).toBeGreaterThan(0.999);
    expect(await inner()).toBeLessThan(1280);
    await expect(sw).toHaveCount(0);
  });
});

test.describe("công tắc Xem theo màn hình thật ở menu ⋮", () => {
  test.beforeEach(async ({ page }) => { await page.setViewportSize({ width: 1280, height: 800 }); });
  const scaleOf = (page: import("@playwright/test").Page) => page.locator("iframe[data-ecx-canvas]").evaluate((f) => f.getBoundingClientRect().width / (f as HTMLElement).offsetWidth);

  test("mặc định tắt, không có nút riêng; bật trong menu → có nhãn Thu nhỏ N%, bấm nhãn là tắt", async ({ page }) => {
    await open(page, "?doc=post");
    expect(await page.locator("[data-ecx-exact-view]").count()).toBe(0);
    expect(await scaleOf(page)).toBeGreaterThan(0.99);
    await page.getByRole("button", { name: "Tuỳ chọn", exact: true }).click();
    const item = page.getByRole("menuitemcheckbox", { name: /Xem theo màn hình thật/ });
    await expect(item).toHaveAttribute("aria-checked", "false");
    await item.click();
    const label = page.locator("[data-ecx-exact-view]");
    await expect(label).toHaveText(/Thu nhỏ \d+%/);
    await expect.poll(() => scaleOf(page)).toBeLessThan(0.99);
    await label.click();
    await expect(label).toHaveCount(0);
    await expect.poll(() => scaleOf(page)).toBeGreaterThan(0.99);
    await page.getByRole("button", { name: "Tuỳ chọn", exact: true }).click();
    await expect(page.getByRole("menuitemcheckbox", { name: /Xem theo màn hình thật/ })).toHaveAttribute("aria-checked", "false");
  });
});

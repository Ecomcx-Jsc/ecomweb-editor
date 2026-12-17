import { expect, test } from "@playwright/test";

// Rê chuột qua MỌI khối trong bảng chèn → thẻ xem trước có hình thật (khối mẫu có dữ liệu), không lỗi console, thẻ nằm trong màn hình.
test("bảng chèn: rê qua mọi khối đều có xem trước thật", async ({ page }) => {
  test.setTimeout(240_000);
  const errs: string[] = [];
  page.on("console", (m) => { if (m.type() === "error" || /xem trước khối lỗi/.test(m.text())) errs.push(m.text()); });
  page.on("pageerror", (e) => errs.push(String(e)));
  await page.goto("/?doc=post");
  await page.locator(".ecx-topbar").getByRole("button", { name: "Thêm khối" }).click();
  const tiles = page.locator(".ecx-inserter-panel .ecx-block-grid .ecx-block-tile");
  await expect(tiles.first()).toBeVisible();
  const keys = await tiles.evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.key!));
  expect(keys.length).toBeGreaterThan(30);
  const bad: string[] = [];
  for (const key of keys) {
    const tile = page.locator(`.ecx-inserter-panel .ecx-block-grid .ecx-block-tile[data-key="${key}"]`).first();
    await tile.scrollIntoViewIfNeeded();
    await tile.hover();
    const live = page.locator(".ecx-block-preview .ecx-block-preview-live");
    const frame = live.locator("iframe.ecx-canvas-frame");
    try {
      await expect(frame).toBeVisible({ timeout: 4000 });
      const box = await page.locator(".ecx-block-preview").boundingBox();
      const vp = page.viewportSize()!;
      if (!box || box.x < 0 || box.y < 0 || box.x + box.width > vp.width || box.y + box.height > vp.height) throw new Error("thẻ tràn màn hình");
      await expect.poll(async () => frame.contentFrame().locator("body *").count(), { timeout: 4000 }).toBeGreaterThan(0);
      await expect.poll(async () => (await frame.contentFrame().locator("body").evaluate((b) => b.scrollHeight)), { timeout: 4000 }).toBeGreaterThan(8);
    } catch (e) { bad.push(`${key}: ${(e as Error).message.split("\n")[0]}`); }
  }
  expect(bad, bad.join("\n")).toEqual([]);
  expect(errs).toEqual([]);
});

test("thẻ xem trước: role=tooltip, không bắt chuột", async ({ page }) => {
  await page.goto("/?doc=post");
  await page.locator(".ecx-topbar").getByRole("button", { name: "Thêm khối" }).click();
  await page.locator('.ecx-inserter-panel .ecx-block-tile[data-key="table"]').first().hover();
  const tip = page.locator(".ecx-block-preview");
  await expect(tip).toHaveAttribute("role", "tooltip");
  await expect(tip).toHaveCSS("pointer-events", "none");
  await expect(tip.locator(".ecx-block-preview-live iframe")).toBeVisible();
  await expect(page.locator('.ecx-block-tile[data-key="table"]').first()).toHaveAttribute("aria-describedby", "ecx-block-preview-tip");
});

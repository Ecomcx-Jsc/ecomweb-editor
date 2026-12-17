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
      await expect(live.locator(".ecx-bp-page[data-ready]")).toHaveCount(1, { timeout: 4000 });
      await page.waitForTimeout(120);
      const m = await page.evaluate(() => {
        const q = (s: string) => document.querySelector(s) as HTMLElement;
        const st = q(".ecx-block-preview-live").getBoundingClientRect(), pg = q(".ecx-bp-page").getBoundingClientRect(), card = q(".ecx-block-preview").getBoundingClientRect();
        const col = (q(".ecx-bp-page iframe") as HTMLIFrameElement).contentDocument!.querySelector(".ecx-canvas-col")!;
        return { st: [st.top, st.bottom, st.left, st.right, st.height], pg: [pg.top, pg.bottom, pg.left, pg.right], card: [card.left, card.top, card.right, card.bottom], colH: col.getBoundingClientRect().height, vw: innerWidth, vh: innerHeight, frames: document.querySelectorAll(".ecx-block-preview iframe").length };
      });
      if (m.card[0] < 0 || m.card[1] < 0 || m.card[2] > m.vw || m.card[3] > m.vh) throw new Error("thẻ tràn màn hình");
      if (!(m.colH > 8)) throw new Error(`nội dung cao ${m.colH}px`);
      if (m.st[4] < 80 || m.st[4] > 240) throw new Error(`vùng xem trước cao ${m.st[4]}px, ngoài 80–240`);
      if (m.pg[0] < m.st[0] - 1 || m.pg[1] > m.st[1] + 1 || m.pg[2] < m.st[2] - 1 || m.pg[3] > m.st[3] + 1) throw new Error("nội dung nằm ngoài khung (bị cắt)");
      if (m.frames !== 1) throw new Error(`có ${m.frames} khung xem trước (phải dùng lại một khung)`);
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

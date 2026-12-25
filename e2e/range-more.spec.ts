import { expect, test } from "@playwright/test";
import { open, state } from "./helpers";
import { at, drag, picked, shiftClick } from "./range-helpers";

/** Ca B: AI, bấm đúp / bấm ba, bài dài, điện thoại, nền tối. */
const P1 = "Nội dung bài viết.", P2 = "Đoạn thứ hai.", H = "Tiêu đề bài";

test("B12 bấm đúp chọn từ, bấm ba chọn đoạn (như cũ); Shift+bấm kéo dài sang khối khác", async ({ page }) => {
  const c = await open(page, "?doc=post");
  const p = await at(c, P1, 14);
  // Nhịp bấm của người: hai lần bấm cách nhau 1-4ms thì Firefox đôi khi bỏ lần chọn từ
  await page.mouse.dblclick(p.x, p.y, { delay: 40 });
  await expect.poll(() => picked(page)).toEqual([[1, P1.indexOf("viết")], [1, P1.indexOf("viết") + 4]]);
  await page.mouse.click(p.x, p.y, { clickCount: 3 });
  await expect.poll(() => picked(page)).toEqual([[1, 0], [1, P1.length]]);
  await shiftClick(page, await at(c, P2, 4));
  await expect.poll(() => picked(page)).toEqual([[1, 0], [2, 4]]);
});

test("B14 bài 300 khối: kéo qua nhiều khối, mỗi nhịp chuột xử lý nhanh", async ({ page }) => {
  const c = await open(page, "?doc=big&blocks=300");
  const first = (await c.locator("[data-ecx-rich]").nth(0).boundingBox())!;
  const far = (await c.locator("[data-ecx-rich]").nth(8).boundingBox())!;
  await page.mouse.move(first.x + 5, first.y + first.height / 2);
  await page.mouse.down();
  const took: number[] = [];
  for (let i = 1; i <= 30; i++) {
    const t = Date.now();
    await page.mouse.move(first.x + 40, first.y + ((far.y - first.y) * i) / 30);
    await c.locator("body").evaluate(() => new Promise((r) => requestAnimationFrame(() => r(0))));
    took.push(Date.now() - t);
  }
  await page.mouse.up();
  const sorted = [...took].sort((a, b) => a - b);
  console.log(`B14: nhịp kéo trung vị ${sorted[15]}ms, chậm nhất ${sorted[29]}ms`);
  expect(sorted[15]).toBeLessThan(120);
  expect((await state(page)).range).not.toBeNull();
});

test("B18 nền tối: vùng chọn nhìn thấy (tô chữ) trên mọi trình duyệt", async ({ page, browserName }) => {
  const c = await open(page, "?doc=post&css=body{background:%23111;color:%23eee}");
  await drag(page, await at(c, H, 6), await at(c, P2, 4));
  const shown = () => c.locator("body").evaluate((body) => {
    const win = body.ownerDocument.defaultView as any;
    return { highlight: win.CSS.highlights?.get("ecx-range")?.size ?? 0, overlay: body.ownerDocument.querySelectorAll(".ecx-range-rect").length, blocks: body.querySelectorAll(".ecx-block.is-in-range").length };
  });
  const got = await shown();
  // Có Highlight API thì tô đúng chữ; không có thì vẽ lớp tô theo từng dòng chữ — không tô cả khối
  expect(got.highlight + got.overlay).toBeGreaterThanOrEqual(3);
  expect(got.blocks).toBe(0);
  await page.screenshot({ path: `test-results/range-dark-${browserName}.png` });
  await page.keyboard.press("Escape");
  await expect.poll(async () => (await shown()).overlay).toBe(0);
});

test("B1/B18 ảnh chụp sáng: thanh công cụ và vùng tô", async ({ page, browserName }) => {
  const c = await open(page, "?doc=post");
  await drag(page, await at(c, H, 6), await at(c, P2, 4));
  await page.mouse.move(30, 500);
  await page.screenshot({ path: `test-results/range-light-${browserName}.png` });
});

test("B13 tiếng Anh: tên thanh công cụ đúng ngôn ngữ", async ({ page }) => {
  const c = await open(page, "?doc=post&lang=en");
  await drag(page, await at(c, H, 6), await at(c, P2, 4));
  await expect(page.getByRole("toolbar", { name: "Selected text formatting" })).toBeVisible();
});

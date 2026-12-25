import { expect, test, type Page } from "@playwright/test";
import { canvas, open, texts } from "./helpers";
import { at, picked, rich } from "./range-helpers";

/** Màn cảm ứng (phone-chrome, tablet-chrome): chọn chữ qua nhiều đoạn bằng nút "Chọn tiếp đoạn dưới" và hai tay nắm. Khối chữ của ?doc=post: 0 tiêu đề, 1 và 2 đoạn văn. */
const H = "Tiêu đề bài", P1 = "Nội dung bài viết.", P2 = "Đoạn thứ hai.";
const next = (page: Page) => page.getByRole("button", { name: "Chọn tiếp đoạn dưới" });
const handles = (page: Page) => canvas(page).locator(".ecx-range-handle");

/** Chọn vài chữ trong tiêu đề như người dùng nhấn giữ: vị trí 5 tới 7. */
async function pickWord(page: Page) {
  const c = await open(page, "?doc=post");
  await rich(c, H).tap();
  await page.keyboard.press("Home");
  for (let i = 0; i < 5; i++) await page.keyboard.press("ArrowRight");
  for (let i = 0; i < 2; i++) await page.keyboard.press("Shift+ArrowRight");
  await expect.poll(() => picked(page)).toEqual([[0, 5], [0, 7]]);
  return c;
}

/** Kéo một ngón từ chấm của tay nắm tới chỗ chữ (ngón tay ở dưới dòng chữ đúng bằng lúc bắt đầu nắm). */
async function pull(page: Page, which: "start" | "end", to: { x: number; y: number }, steps = 10) {
  const h = canvas(page).locator(which === "start" ? ".ecx-range-handle.is-start" : ".ecx-range-handle:not(.is-start)");
  const b = (await h.boundingBox())!;
  const from = { x: b.x + b.width / 2, y: b.y + 10 };
  const line = await h.evaluate((el) => parseFloat(getComputedStyle(el.ownerDocument.querySelector("p")!).lineHeight) || 24);
  const goal = { x: to.x, y: to.y + 10 + line / 2 };
  const cdp = await page.context().newCDPSession(page);
  const send = (type: string, p?: { x: number; y: number }) => cdp.send("Input.dispatchTouchEvent", { type: type as "touchStart", touchPoints: p ? [p] : [] });
  await send("touchStart", from);
  for (let i = 1; i <= steps; i++) await send("touchMove", { x: from.x + ((goal.x - from.x) * i) / steps, y: from.y + ((goal.y - from.y) * i) / steps });
  await send("touchEnd");
}

test("nút chọn tiếp: từ vài chữ trong một đoạn sang hết đoạn dưới, bấm nữa thì thêm đoạn kế", async ({ page }) => {
  await pickWord(page);
  await next(page).tap();
  expect(await picked(page)).toEqual([[0, 5], [1, P1.length]]);
  await expect(handles(page)).toHaveCount(2);
  await next(page).tap();
  expect(await picked(page)).toEqual([[0, 5], [2, P2.length]]);
});

test("kéo tay nắm cuối về giữa đoạn, kéo tay nắm đầu lên đầu tiêu đề: đầu kia đứng yên", async ({ page }) => {
  const c = await pickWord(page);
  await next(page).tap();
  await next(page).tap();
  await pull(page, "end", await at(c, P1, 8));
  let p = (await picked(page))!;
  expect(p[0]).toEqual([0, 5]);
  expect(p[1][0]).toBe(1);
  expect(Math.abs(p[1][1] - 8)).toBeLessThanOrEqual(1);
  const end = p[1];
  await pull(page, "start", await at(c, H, 1));
  p = (await picked(page))!;
  expect(p[1]).toEqual(end);
  expect(p[0][0]).toBe(0);
  expect(p[0][1]).toBeLessThanOrEqual(2);
  await expect(handles(page)).toHaveCount(2);
});

test("kéo tay nắm đầu vượt qua tay nắm cuối: hai đầu đổi chỗ, không mất vùng chọn", async ({ page }) => {
  const c = await pickWord(page);
  await next(page).tap();
  await pull(page, "end", await at(c, P1, 8));
  const [, end] = (await picked(page))!;
  await pull(page, "start", await at(c, P2, 5));
  const p = (await picked(page))!;
  expect(p[0]).toEqual(end);
  expect(p[1][0]).toBe(2);
});

test("kéo về lại trong một đoạn: vùng chọn thu về đoạn đó", async ({ page }) => {
  const c = await pickWord(page);
  await next(page).tap();
  await pull(page, "end", await at(c, H, 9));
  const p = (await picked(page))!;
  expect(p[0]).toEqual([0, 5]);
  expect(p[1][0]).toBe(0);
  await expect(handles(page)).toHaveCount(0);
});

test("định dạng sau khi chọn bằng tay nắm ăn vào đúng các đoạn, trang không tràn ngang", async ({ page }) => {
  await pickWord(page);
  await next(page).tap();
  await page.locator(".ecx-toolbar[data-range]").getByRole("button", { name: /^Đậm/ }).tap();
  const bold = await page.evaluate(() => (window as any).__ecx.store.getState().docs.root.blocks.map((b: any) => (b.inline ?? []).filter((n: any) => n.marks?.some((m: any) => m.type === "bold")).map((n: any) => n.text).join("")));
  expect(bold.slice(0, 3)).toEqual([H.slice(5), P1, ""]);
  expect(await texts(page)).toEqual([`heading:${H}`, `paragraph:${P1}`, `paragraph:${P2}`]);
  const over = await canvas(page).locator("html").evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(over).toBeLessThanOrEqual(0);
});

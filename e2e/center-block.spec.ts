import { expect, test } from "@playwright/test";
import { clickEnd, open, state } from "./helpers";

test("khối hẹp: bấm Căn giữa khối là nằm giữa cột chữ, bấm lại thì trả về", async ({ page }) => {
  const c = await open(page, "?doc=post");
  await clickEnd(c, "Đoạn thứ hai.");
  const block = c.locator("p", { hasText: "Đoạn thứ hai." });
  await block.evaluate((p) => { p.style.maxWidth = "300px"; });
  const insp = page.locator(".ecx-right");
  await insp.getByRole("tab", { name: "Nâng cao" }).click();
  await insp.getByRole("button", { name: /^Khoảng cách ngoài (Trái|trái)/ }).click();
  const chip = insp.getByRole("button", { name: "Căn giữa khối" });
  await chip.click();
  await expect(chip).toHaveAttribute("aria-pressed", "true");
  const gap = () => block.evaluate((p) => { const a = p.getBoundingClientRect(), b = p.parentElement!.getBoundingClientRect(); return Math.round(a.left - b.left) - Math.round(b.right - a.right); });
  await expect.poll(async () => Math.abs(await gap())).toBeLessThan(3);
  await page.screenshot({ path: process.env.SHOT ?? test.info().outputPath("center.png") });
  expect((await state(page)).docs.root.blocks[2].attrs.style.margin.base).toEqual({ left: "auto", right: "auto" });
  await chip.click();
  expect((await state(page)).docs.root.blocks[2].attrs.style?.margin).toBeUndefined();
});

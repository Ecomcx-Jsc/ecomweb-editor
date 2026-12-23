import { expect, test } from "@playwright/test";
import { clickEnd, open } from "./helpers";

test("dán Markdown thuần vào khung soạn tạo khối và chữ có định dạng", async ({ page, browserName }) => {
  test.skip(browserName === "firefox", "Firefox không cho đọc dữ liệu của sự kiện dán do script tạo");
  const canvas = await open(page, "?doc=post");
  const rich = await clickEnd(canvas, "Đoạn thứ hai.");
  await rich.evaluate((el) => {
    const data = new DataTransfer();
    data.setData("text/plain", "## Đề mục\n\n- **Đậm** và *nghiêng*\n- [Trang](/trang) và `mã`\n\n> Lời trích\n\n```\n  x < y\n```");
    el.dispatchEvent(new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: data }));
  });
  await expect(canvas.locator("[data-type=heading]", { hasText: "Đề mục" })).toBeVisible();
  await expect(canvas.locator("ul strong", { hasText: "Đậm" })).toBeVisible();
  await expect(canvas.locator("ul em", { hasText: "nghiêng" })).toBeVisible();
  await expect(canvas.getByRole("link", { name: "Trang", exact: true })).toHaveAttribute("href", "/trang");
  await expect(canvas.locator("ul code", { hasText: "mã" })).toBeVisible();
  await expect(canvas.locator("blockquote", { hasText: "Lời trích" })).toBeVisible();
  await expect(canvas.locator("pre", { hasText: "x < y" }).first()).toBeVisible();
});

test("Ctrl+` và Ctrl+Shift+` chuyển vùng hai chiều, kể cả khi đang gõ trong iframe", async ({ page }) => {
  const canvas = await open(page, "?doc=post");
  const region = (name: string) => page.locator(`[data-ecx-region="${name}"]`);
  await page.getByRole("button", { name: "Cây khối", exact: true }).click();
  await region("toolbar").focus();
  for (const name of ["list", "canvas", "settings", "save", "toolbar"]) {
    await page.keyboard.press("Control+Backquote");
    await expect(region(name)).toBeFocused();
  }
  await clickEnd(canvas, "Đoạn thứ hai.");
  await page.keyboard.press("Control+Shift+Backquote");
  await expect(region("list")).toBeFocused();
  await page.keyboard.press("Control+Shift+Backquote");
  await expect(region("toolbar")).toBeFocused();
});

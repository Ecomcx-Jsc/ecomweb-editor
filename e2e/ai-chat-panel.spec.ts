import { createRequire } from "node:module";
import { expect, test, type Page } from "@playwright/test";
import { open, texts } from "./helpers";

const axe = createRequire(import.meta.url).resolve("axe-core/axe.min.js");
const QUERY = "?doc=post&aiChat=1";
const panel = (page: Page) => page.locator("aside.ecx-chat");
const box = (page: Page) => panel(page).getByRole("textbox", { name: "Tin nhắn cho AI" });
const sent = (page: Page) => page.evaluate(() => (window as any).__chat.requests as Array<{ message: string; history: unknown[] }>);

async function ask(page: Page, message: string) {
  await box(page).fill(message);
  await box(page).press("Enter");
}

test("gửi → chữ trạng thái → khối đổi thật → hoàn tác trả đúng", async ({ page }) => {
  await open(page, QUERY);
  const before = await texts(page);
  await ask(page, "viết lại đoạn mở đầu");
  await expect(panel(page).locator("[data-ai-status]")).toContainText("Đang đọc thông tin liên quan");
  await expect(panel(page)).toContainText("Đã sửa đoạn mở đầu (lần 1).");
  expect(await texts(page)).toContain("paragraph:AI viết lại lần 1.");
  await panel(page).locator("[data-ai-undo]").click();
  await expect.poll(() => texts(page)).toEqual(before);
  await expect(panel(page).locator("[data-ai-undo]")).toHaveCount(0);
});

test("trả lời lại không gửi kèm tin vừa bị quay lại", async ({ page }) => {
  await open(page, QUERY);
  await ask(page, "viết lại đoạn mở đầu");
  await panel(page).locator("[data-ai-regenerate]").click();
  await expect(panel(page)).toContainText("Đã sửa đoạn mở đầu (lần 2).");
  const requests = await sent(page);
  expect(requests).toHaveLength(2);
  expect(requests[1].history).toEqual([]);
  await expect(panel(page)).not.toContainText("(lần 1)");
});

test("tải lại giữa chừng có nút gửi lại", async ({ page }) => {
  page.on("dialog", (dialog) => void dialog.accept());
  await open(page, QUERY);
  await ask(page, "việc chậm");
  await expect(panel(page).locator("[data-ai-stop]")).toBeVisible();
  await page.reload();
  await expect(panel(page).locator("[data-ai-resend]")).toBeVisible();
  await expect(panel(page).locator("[data-ai-failed]")).toContainText("trang vừa tải lại");
});

test("Dừng huỷ lượt đang chạy, bài giữ nguyên", async ({ page }) => {
  await open(page, QUERY);
  const before = await texts(page);
  await ask(page, "việc chậm");
  await panel(page).locator("[data-ai-stop]").click();
  await expect(panel(page).locator("[data-ai-failed]")).toContainText("Đã dừng câu trả lời.");
  await expect(panel(page).locator("[data-ai-send]")).toBeVisible();
  expect(await texts(page)).toEqual(before);
});

test("Enter khi đang gõ dấu không gửi; Shift+Enter xuống dòng; Esc đóng", async ({ page }) => {
  await open(page, QUERY);
  await box(page).fill("vieet");
  await box(page).evaluate((el) => el.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true, isComposing: true })));
  expect(await sent(page)).toHaveLength(0);
  await box(page).press("End");
  await box(page).press("Shift+Enter");
  await expect(box(page)).toHaveValue("vieet\n");
  expect(await sent(page)).toHaveLength(0);
  await box(page).press("Escape");
  await expect(panel(page)).toHaveCount(0);
});

test("không có cổng nối thì không hiện gì", async ({ page }) => {
  await open(page, "?doc=post&aiChat=noport");
  await expect(page.getByRole("button", { name: "Trợ lý AI" })).toBeVisible();
  await expect(panel(page)).toHaveCount(0);
});

test("axe không lỗi (có tin, có thanh duyệt đang mở)", async ({ page }) => {
  await open(page, QUERY);
  await ask(page, "viết lại đoạn mở đầu");
  await panel(page).locator("[data-ai-review-toggle]").click();
  await expect(panel(page).locator("[data-ai-review-group]").first()).toBeVisible();
  await page.addScriptTag({ path: axe });
  const violations = await page.evaluate(async () => (await (window as any).axe.run("aside.ecx-chat")).violations.map((v: any) => `${v.id}: ${v.nodes.map((n: any) => n.target.join(" ")).join(", ")}`));
  expect(violations).toEqual([]);
});

test("375px không tràn ngang", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 700 });
  await open(page, QUERY);
  await ask(page, `viết lại ${"rấtdài".repeat(30)}`);
  await expect(panel(page)).toContainText("Đã sửa đoạn mở đầu");
  const overflow = await panel(page).evaluate((el) => [el, ...el.querySelectorAll("*")].filter((node) => {
    const rect = node.getBoundingClientRect();
    return rect.width > 1 && (rect.right > 375.5 || rect.left < -0.5);
  }).map((node) => node.className.toString()));
  expect(overflow).toEqual([]);
});

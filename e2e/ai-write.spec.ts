// Hộp "Viết bằng AI": chữ markdown nhẹ của AI thành tiêu đề / danh sách / chữ đậm thật; lỗi hiện câu hướng dẫn; có gợi ý nhanh và tuỳ chọn.
import { expect, test } from "@playwright/test";
import { canvas, open, showToolbar, state } from "./helpers";

async function openAi(page: import("@playwright/test").Page) {
  await open(page, "?doc=empty&ai=1");
  await page.getByRole("button", { name: /Thêm khối/ }).first().click();
  await page.locator('.ecx-inserter-popover [data-key="ai-write"], .ecx-inserter-panel [data-key="ai-write"]').first().click();
  await expect(canvas(page).locator("[data-ecx-ai-write]")).toBeVisible();
  return canvas(page);
}

test("Viết bằng AI: markdown thành khối thật, xem trước không còn ## / **, chèn ra tiêu đề + danh sách", async ({ page }) => {
  const frame = await openAi(page);
  const before = (await state(page)).docs.root.blocks.length;
  await frame.locator("[data-ai-write-prompt]").fill("demo-md giới thiệu cửa hàng");
  await frame.locator("[data-ai-write-run]").click();
  const res = frame.locator("[data-ecx-ai-result]");
  await expect(res.locator("h2")).toHaveText("Vì sao chọn chúng tôi");
  await expect(res.locator("strong")).toHaveText("nhanh");
  await expect(res.locator("ul li")).toHaveCount(2);
  await expect(res.locator("ol li")).toHaveCount(2);
  await expect(res).not.toContainText("##"); await expect(res).not.toContainText("**");
  // Đề xuất chỉ nằm ở lớp xem trước: tài liệu chưa đổi cho tới khi bấm Chèn
  expect((await state(page)).docs.root.blocks).toHaveLength(before);
  await frame.locator("[data-ai-write-insert]").click();
  const types = await page.evaluate(() => (window as any).__ecx.store.getState().docs.root.blocks.map((b: any) => b.type));
  expect(types).toEqual(expect.arrayContaining(["heading", "paragraph", "bulletList", "orderedList"]));
});

test("Viết bằng AI: AI chưa bật → câu hướng dẫn vào Cài đặt › AI; gợi ý nhanh điền yêu cầu", async ({ page }) => {
  const frame = await openAi(page);
  await frame.locator(".ecx-ai-chips button").first().click();
  await expect(frame.locator("[data-ai-write-prompt]")).not.toHaveValue("");
  await frame.locator("[data-ai-write-prompt]").fill("demo-fail");
  await frame.locator("[data-ai-write-run]").click();
  await expect(frame.locator(".ecx-ai-error")).toContainText("Cài đặt › AI");
  await expect(frame.locator("[data-ai-write-insert]")).toHaveCount(0);
});


test("Sửa vùng chọn: diff trên câu, giữ link và một lần hoàn tác", async ({ page }) => {
  const frame = await open(page, "?doc=post&ai=1&aiLink=1");
  const paragraph = frame.locator('[data-type="paragraph"]').first();
  const before = (await state(page)).docs.root.blocks;
  const link = paragraph.locator('a[href="/about"]');
  await link.evaluate((element) => {
    (element.closest("[contenteditable]") as HTMLElement).focus();
    const range = element.ownerDocument.createRange();
    range.selectNodeContents(element);
    const selection = element.ownerDocument.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
  });
  await showToolbar(page);
  await page.locator(".ecx-toolbar").getByRole("button", { name: "AI", exact: true }).click();
  await page.getByRole("menuitem", { name: "Sửa chính tả, ngữ pháp" }).click();
  await expect(paragraph.locator(".ecx-ai-diff-remove")).toHaveText("giơi");
  await expect(paragraph.locator(".ecx-ai-diff-add")).toHaveText("giới");
  expect((await state(page)).docs.root.blocks).toEqual(before);
  await frame.getByRole("button", { name: "Chấp nhận", exact: true }).click();
  await expect(paragraph.locator('a[href="/about"] strong')).toHaveText("giới thiệu");
  await expect(paragraph).toHaveText("Xem giới thiệu hôm nay.");
  await page.evaluate(() => (window as any).__ecx.store.undo());
  expect((await state(page)).docs.root.blocks).toEqual(before);
  expect(await page.evaluate(() => (window as any).__ecx.store.canUndo)).toBe(false);
});

test("Dừng huỷ request và bỏ đề xuất không tạo lịch sử", async ({ page }) => {
  const frame = await open(page, "?doc=empty&ai=slow");
  await page.getByRole("button", { name: /Thêm khối/ }).first().click();
  await page.locator('.ecx-inserter-popover [data-key="ai-write"], .ecx-inserter-panel [data-key="ai-write"]').first().click();
  await frame.locator("[data-ai-write-prompt]").fill("Viết một đoạn");
  await frame.locator("[data-ai-write-run]").click();
  await frame.getByRole("button", { name: "Dừng", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("data-ai-aborted", "true");
  await frame.getByRole("button", { name: "Bỏ đề xuất", exact: true }).click();
  await expect(frame.locator("[data-ecx-ai-write]")).toHaveCount(0);
  expect(await page.evaluate(() => ({ dirty: (window as any).__ecx.store.isDirty(), undo: (window as any).__ecx.store.canUndo }))).toEqual({ dirty: false, undo: false });
});

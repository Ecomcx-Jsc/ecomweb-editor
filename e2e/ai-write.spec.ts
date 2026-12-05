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
  // Bản xem trước nằm ngay trong bài (không trong hộp AI), đúng chỗ sẽ chèn
  const res = frame.locator(".ecx-canvas-root [data-ecx-ai-ghost]");
  await expect(res.locator("h2")).toHaveText("Vì sao chọn chúng tôi");
  await expect(frame.locator(".ecx-ai-inline [data-ecx-ai-ghost]")).toHaveCount(0);
  await expect(res.locator("strong")).toHaveText("nhanh");
  await expect(res.locator("ul li")).toHaveCount(2);
  await expect(res.locator("ol li")).toHaveCount(2);
  await expect(res).not.toContainText("##"); await expect(res).not.toContainText("**");
  // Đề xuất chỉ nằm ở lớp xem trước: tài liệu chưa đổi cho tới khi bấm Chèn
  expect((await state(page)).docs.root.blocks).toHaveLength(before);
  await frame.locator("[data-ai-write-insert]").click();
  await expect(frame.locator("[data-ecx-ai-ghost]")).toHaveCount(0);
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

test("Đoạn trống: nút AI mở hộp viết mới, kết quả thay đúng đoạn trống đó", async ({ page }) => {
  const frame = await open(page, "?doc=empty&ai=1");
  const paragraph = frame.locator('[data-type="paragraph"]').first();
  await paragraph.click();
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  const before = (await state(page)).docs.root.blocks;
  const emptyIndex = before.findIndex((b: any) => b.type === "paragraph" && !(b.inline ?? []).length);
  expect(emptyIndex).toBeGreaterThan(-1);
  await showToolbar(page);
  await page.locator(".ecx-toolbar [data-ai-write-here]").click();
  await expect(frame.locator("[data-ecx-ai-write]")).toBeVisible();
  await expect(frame.locator(".ecx-ai-error")).toHaveCount(0);
  await frame.locator("[data-ai-write-prompt]").fill("demo-md giới thiệu cửa hàng");
  await frame.locator("[data-ai-write-run]").click();
  // Bản AI thay đúng chỗ đoạn trống ngay trong bài (đoạn trống tạm ẩn), tài liệu chưa đổi
  const ghost = frame.locator("[data-ecx-ai-ghost]");
  await expect(ghost.locator("h2")).toHaveText("Vì sao chọn chúng tôi");
  const order = await frame.locator(".ecx-canvas-root [data-ecx-block], .ecx-canvas-root [data-ecx-ai-ghost]").evaluateAll((els) => els.filter((el) => !el.parentElement?.closest("[data-ecx-block]")).map((el) => el.getAttribute("data-ecx-block") ?? "ghost"));
  expect(order.indexOf("ghost")).toBe(emptyIndex);
  expect(order).not.toContain(before[emptyIndex].id);
  expect((await state(page)).docs.root.blocks).toEqual(before);
  await frame.locator("[data-ai-write-insert]").click();
  const after = (await state(page)).docs.root.blocks;
  expect(after[emptyIndex].type).toBe("heading");
  expect(after.slice(0, emptyIndex)).toEqual(before.slice(0, emptyIndex));
  expect(after.some((b: any) => b.type === "paragraph" && !(b.inline ?? []).length)).toBe(false);
});

test("Stream: chữ hiện dần ngay trong bài, Dừng giữa chừng giữ phần đã viết và chèn được", async ({ page }) => {
  const frame = await open(page, "?doc=empty&ai=stream");
  await page.getByRole("button", { name: /Thêm khối/ }).first().click();
  await page.locator('.ecx-inserter-popover [data-key="ai-write"], .ecx-inserter-panel [data-key="ai-write"]').first().click();
  const before = (await state(page)).docs.root.blocks;
  await frame.locator("[data-ai-write-prompt]").fill("demo-md giới thiệu cửa hàng");
  await frame.locator("[data-ai-write-run]").click();
  const ghost = frame.locator(".ecx-canvas-root [data-ecx-ai-ghost]");
  // Mẩu đầu đã hiện trong bài khi AI còn đang viết (chưa có danh sách), có con trỏ đang viết
  await expect(ghost.locator("h2")).toContainText("Vì sao");
  await expect(ghost).toHaveAttribute("data-writing", "");
  await expect(frame.locator("[data-ai-write-insert]")).toHaveCount(0);
  await frame.getByRole("button", { name: "Dừng", exact: true }).click();
  await expect(ghost).not.toHaveAttribute("data-writing", "");
  const kept = await ghost.textContent();
  await page.waitForTimeout(600);
  expect(await ghost.textContent()).toBe(kept); // dừng thật: không còn chữ về thêm
  await expect(ghost.locator("ol")).toHaveCount(0);
  expect((await state(page)).docs.root.blocks).toEqual(before);
  await frame.locator("[data-ai-write-insert]").click();
  const types = await page.evaluate(() => (window as any).__ecx.store.getState().docs.root.blocks.map((b: any) => b.type));
  expect(types).toContain("heading");
  expect(types).not.toContain("orderedList");
});

test("Stream sửa chữ: diff hiện dần trong đoạn, chỉ chấp nhận được khi xong", async ({ page }) => {
  const frame = await open(page, "?doc=post&ai=stream");
  const paragraph = frame.locator('[data-type="paragraph"]').first();
  await paragraph.click();
  await showToolbar(page);
  await page.locator(".ecx-toolbar").getByRole("button", { name: "AI", exact: true }).click();
  await page.getByRole("menuitem", { name: "Viết lại" }).click();
  await expect(paragraph.locator(".ecx-ai-diff-add").first()).toBeVisible();
  await expect(frame.getByRole("button", { name: "Chấp nhận", exact: true })).toHaveCount(0);
  await expect(frame.getByRole("button", { name: "Chấp nhận", exact: true })).toBeVisible();
  await expect(paragraph.locator(".ecx-ai-diff-add")).toHaveText(["NỘI", "DUNG", "BÀI", "VIẾT"]);
  await frame.getByRole("button", { name: "Chấp nhận", exact: true }).click();
  await expect(paragraph).toHaveText("NỘI DUNG BÀI VIẾT.");
});

import { expect, test } from "@playwright/test";
import { canvas, clickEnd, mod, open, state, texts } from "./helpers";

const POP = "[data-ecx-link-popover]";

test.describe("fix40 — kéo khối bằng tay nắm + Cmd/Ctrl+K", () => {
  test("tay nắm có nhãn 'Kéo để di chuyển'; kéo khối 1 xuống sau khối 3 → đúng thứ tự; có vạch chỉ chỗ thả", async ({ page }) => {
    const c = await open(page, "?doc=post");
    await clickEnd(c, "Tiêu đề bài");
    const handle = page.locator(".ecx-toolbar .ecx-drag-handle");
    await expect(handle).toHaveAttribute("aria-label", /Kéo để di chuyển|Drag to move/);
    const h = (await handle.boundingBox())!;
    const last = (await c.locator("p", { hasText: "Đoạn thứ hai." }).boundingBox())!;
    await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2);
    await page.mouse.down();
    await page.mouse.move(h.x + 30, h.y + 30, { steps: 4 });
    await page.mouse.move(last.x + 30, last.y + last.height - 2, { steps: 10 });
    await expect(page.locator(".ecx-drop-line")).toBeVisible();
    await page.mouse.up();
    expect(await texts(page)).toEqual(["paragraph:Nội dung bài viết.", "paragraph:Đoạn thứ hai.", "heading:Tiêu đề bài"]);
  });

  test("Esc huỷ kéo: thứ tự giữ nguyên, vạch thả biến mất", async ({ page }) => {
    const c = await open(page, "?doc=post");
    await clickEnd(c, "Tiêu đề bài");
    const h = (await page.locator(".ecx-toolbar .ecx-drag-handle").boundingBox())!;
    const last = (await c.locator("p", { hasText: "Đoạn thứ hai." }).boundingBox())!;
    await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2);
    await page.mouse.down();
    await page.mouse.move(h.x + 30, h.y + 30, { steps: 4 });
    await page.mouse.move(last.x + 30, last.y + last.height - 2, { steps: 10 });
    await expect(page.locator(".ecx-drop-line")).toBeVisible();
    await page.keyboard.press("Escape");
    await page.mouse.up();
    await expect(page.locator(".ecx-drop-line")).toHaveCount(0);
    expect(await texts(page)).toEqual(["heading:Tiêu đề bài", "paragraph:Nội dung bài viết.", "paragraph:Đoạn thứ hai."]);
  });

  test("kéo bằng tay nắm sang cột trong khối Cột", async ({ page }) => {
    const c = await open(page);
    await clickEnd(c, "Đây là đoạn văn đầu tiên.");
    const h = (await page.locator(".ecx-toolbar .ecx-drag-handle").boundingBox())!;
    const col = (await c.locator("p", { hasText: "Cột phải" }).boundingBox())!;
    await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2);
    await page.mouse.down();
    await page.mouse.move(h.x + 40, h.y + 40, { steps: 4 });
    await page.mouse.move(col.x + 10, col.y + col.height - 2, { steps: 10 });
    await page.mouse.up();
    const st = await state(page);
    const columns = st.docs.root.blocks.find((b: { type: string }) => b.type === "columns");
    expect(columns.content[1].content.map((b: { inline: Array<{ text: string }> }) => b.inline[0].text)).toEqual(["Cột phải", "Đây là đoạn văn đầu tiên."]);
  });

  test("Cmd/Ctrl+K trên chữ đang chọn: hộp liên kết ngay dưới chữ, Enter áp link", async ({ page }) => {
    const c = await open(page, "?doc=post");
    await clickEnd(c, "Đoạn thứ hai.");
    for (let i = 0; i < 3; i++) await page.keyboard.press("Shift+ArrowLeft"); // chọn "ai."
    await expect.poll(() => c.locator("body").evaluate((b) => b.ownerDocument.getSelection()?.toString())).toBe("ai.");
    await page.waitForTimeout(350); // ProseMirror đọc DOM selection vào state sau một nhịp
    await page.keyboard.press(`${mod}+k`);
    const pop = page.locator(POP);
    await expect(pop).toHaveCount(1);
    await expect(pop).toBeVisible();
    await expect(pop.locator("input.ecx-search")).toBeFocused();
    const pb = (await pop.boundingBox())!;
    const p = (await c.locator("p", { hasText: "Đoạn thứ hai." }).boundingBox())!;
    expect(pb.y).toBeGreaterThanOrEqual(p.y + p.height - 4); // ngay dưới dòng chữ
    expect(pb.y).toBeLessThan(p.y + p.height + 40);
    await page.keyboard.type("https://example.com/x");
    await page.keyboard.press("Enter");
    await expect(pop).toHaveCount(0);
    await expect(c.locator('a[href="https://example.com/x"]')).toHaveText("ai.");
  });

  test("Esc đóng hộp liên kết, trả focus về chữ (gõ tiếp vẫn vào đoạn)", async ({ page }) => {
    const c = await open(page, "?doc=post");
    await clickEnd(c, "Đoạn thứ hai.");
    await page.keyboard.press("Shift+ArrowLeft");
    await page.keyboard.press(`${mod}+k`);
    await expect(page.locator(POP)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.locator(POP)).toHaveCount(0);
    await page.keyboard.type("Z");
    expect((await texts(page))[2]).toMatch(/^paragraph:Đoạn thứ hai.*Z/);
  });

  test("chưa chọn chữ: Cmd/Ctrl+K chèn liên kết mới tại con trỏ", async ({ page }) => {
    const c = await open(page, "?doc=post");
    await clickEnd(c, "Đoạn thứ hai.");
    await page.keyboard.press(`${mod}+k`);
    await expect(page.locator(POP)).toBeVisible();
    await page.keyboard.type("https://example.com/new");
    await page.keyboard.press("Enter");
    await expect(page.locator(POP)).toHaveCount(0);
    await expect(c.locator('a[href="https://example.com/new"]')).toHaveText("https://example.com/new");
  });
});

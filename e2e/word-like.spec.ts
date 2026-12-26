import { expect, test, type FrameLocator, type Locator, type Page } from "@playwright/test";
import { clickEnd, END, mod, open, state, texts } from "./helpers";

const POST = ["heading:Tiêu đề bài", "paragraph:Nội dung bài viết.", "paragraph:Đoạn thứ hai."];
const blocks = async (page: Page) => (await state(page)).docs.root.blocks;
const picked = async (page: Page) => (await state(page)).selection.ids.length;
const undo = (page: Page) => page.evaluate(() => (window as any).__ecx.store.undo());
const p = (c: FrameLocator, text: string) => c.locator("[data-ecx-rich]", { hasText: text }).first();

/** Giữ Ctrl / ⌘ bấm vào đầu dòng chữ (giữa dòng có thể trúng nút "+" nổi giữa hai khối). */
async function addBlock(page: Page, text: Locator) {
  const b = (await text.boundingBox())!;
  await page.keyboard.down(mod);
  await page.mouse.click(b.x + 40, b.y + b.height / 2);
  await page.keyboard.up(mod);
}

/** Kéo khối đang gõ xuống dưới khối cuối, chưa thả. */
async function dragDown(page: Page, c: FrameLocator) {
  await clickEnd(c, "Tiêu đề bài");
  const h = (await page.locator(".ecx-toolbar .ecx-drag-handle").boundingBox())!;
  const last = (await p(c, "Đoạn thứ hai.").boundingBox())!;
  await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2);
  await page.mouse.down();
  await page.mouse.move(h.x + 30, h.y + 30, { steps: 4 });
  await page.mouse.move(last.x + 30, last.y + last.height - 2, { steps: 10 });
  await expect(page.locator(".ecx-drop-line")).toBeVisible();
}

test.describe("Giữ Alt kéo = nhân bản", () => {
  test("thả khi giữ Alt: bản sao ở chỗ mới, khối cũ nằm yên, hoàn tác một lần", async ({ page }) => {
    const c = await open(page, "?doc=post");
    await dragDown(page, c);
    await page.keyboard.down("Alt");
    await expect(page.locator(".ecx-drag-chip")).toContainText(/Nhân bản|Duplicate/);
    await page.mouse.up();
    await page.keyboard.up("Alt");
    expect(await texts(page)).toEqual([...POST, POST[0]]);
    const ids = (await blocks(page)).map((b: any) => b.id);
    expect(new Set(ids).size).toBe(4);
    await undo(page);
    expect(await texts(page)).toEqual(POST);
  });
  test("nhả Alt trước khi thả: vẫn là chuyển chỗ", async ({ page }) => {
    const c = await open(page, "?doc=post");
    await dragDown(page, c);
    await page.keyboard.down("Alt");
    await page.keyboard.up("Alt");
    await expect(page.locator(".ecx-drag-chip")).not.toContainText(/Nhân bản|Duplicate/);
    await page.mouse.up();
    expect(await texts(page)).toEqual([POST[1], POST[2], POST[0]]);
  });
});

test.describe("Ctrl / ⌘ + bấm = chọn thêm khối", () => {
  test("bấm trúng chữ: hai khối rời nhau được chọn, bấm lại thì bỏ, xoá đúng hai khối", async ({ page }) => {
    const c = await open(page, "?doc=post");
    await clickEnd(c, "Tiêu đề bài");
    await page.waitForTimeout(350); // con trỏ vừa đặt được ghi nhận sau một nhịp (người thật không bấm nhanh hơn)
    await addBlock(page, p(c, "Đoạn thứ hai."));
    await expect.poll(() => picked(page)).toBe(2);
    await addBlock(page, p(c, "Nội dung bài viết."));
    await expect.poll(() => picked(page)).toBe(3);
    await addBlock(page, p(c, "Nội dung bài viết."));
    await expect.poll(() => picked(page)).toBe(2);
    await page.keyboard.press("Delete");
    expect(await texts(page)).toEqual([POST[1]]);
  });
});

test.describe("Tìm và thay thế", () => {
  const bar = (page: Page) => page.locator("[data-ecx-find]");
  const find = (page: Page) => bar(page).getByLabel(/^(Tìm trong bài|Find in this content)$/);
  const by = (page: Page) => bar(page).getByLabel(/^(Thay bằng|Replace with)$/);
  const seed = (page: Page) => page.evaluate(() => {
    const { store } = (window as any).__ecx, [h, a, b] = store.getState().docs.root.blocks;
    store.setInline(h.id, [{ type: "text", text: "Giá mèo" }]);
    store.setInline(a.id, [{ type: "text", text: "con " }, { type: "text", text: "mè", marks: [{ type: "bold" }] }, { type: "text", text: "o và Mèo" }]);
    store.setInline(b.id, [{ type: "text", text: "không có gì" }]);
  });

  test("mở bằng phím khi đang gõ, đếm, đi tới lui, thay tất cả giữ đậm, hoàn tác một lần", async ({ page }) => {
    const c = await open(page, "?doc=post");
    await seed(page);
    await clickEnd(c, "Giá mèo");
    await page.keyboard.press(`${mod}+f`);
    await expect(find(page)).toBeFocused();
    await page.keyboard.type("mèo");
    await expect(bar(page)).toContainText("1/3");
    await page.keyboard.press("Enter");
    await expect(bar(page)).toContainText("2/3");
    await page.keyboard.press("Shift+Enter");
    await page.keyboard.press("Shift+Enter");
    await expect(bar(page)).toContainText("3/3");
    await bar(page).getByLabel(/^(Mở ô thay thế|Show replace)$/).click();
    await by(page).fill("chó");
    await bar(page).getByRole("button", { name: /^(Thay tất cả|Replace all)$/ }).click();
    expect(await texts(page)).toEqual(["heading:Giá chó", "paragraph:con chó và chó", "paragraph:không có gì"]);
    expect((await blocks(page))[1].inline[1]).toEqual({ type: "text", text: "chó", marks: [{ type: "bold" }] });
    await undo(page);
    expect(await texts(page)).toEqual(["heading:Giá mèo", "paragraph:con mèo và Mèo", "paragraph:không có gì"]);
  });
  test("thay từng chỗ: chữ mới chứa chữ cũ thì không lặp lại chỗ vừa thay", async ({ page }) => {
    const c = await open(page, "?doc=post");
    await seed(page);
    await clickEnd(c, "Giá mèo");
    await page.keyboard.press(process.platform === "darwin" ? "Meta+Shift+h" : "Control+h");
    await expect(by(page)).toBeVisible();
    await find(page).fill("mèo");
    await by(page).fill("mèo con");
    await by(page).press("Enter");
    await by(page).press("Enter");
    expect(await texts(page)).toEqual(["heading:Giá mèo con", "paragraph:con mèo con và Mèo", "paragraph:không có gì"]);
    await bar(page).getByLabel(/^(Phân biệt chữ hoa, chữ thường|Match case)$/).click();
    await expect(bar(page)).toContainText("/2");
  });
  test("Esc đóng thanh, bôi đen chỗ đang xem, gõ là sửa", async ({ page }) => {
    const c = await open(page, "?doc=post");
    await clickEnd(c, "Tiêu đề bài");
    await page.keyboard.press(`${mod}+f`);
    await page.keyboard.type("thứ hai");
    await expect(bar(page)).toContainText("1/1");
    await page.keyboard.press("Escape");
    await expect(bar(page)).toHaveCount(0);
    await expect.poll(() => c.locator("body").evaluate((b) => b.ownerDocument.getSelection()?.toString())).toBe("thứ hai");
    await page.waitForTimeout(350);
    await page.keyboard.type("cuối");
    expect((await texts(page))[2]).toBe("paragraph:Đoạn cuối.");
  });
  test("tìm cả chữ trong khối (chữ trên nút), thay được; dấu tiếng Việt dạng rời vẫn khớp", async ({ page }) => {
    await open(page, "?doc=post");
    await page.evaluate(() => {
      const { store } = (window as any).__ecx, [h, a] = store.getState().docs.root.blocks;
      store.setInline(a.id, [{ type: "text", text: "Mua ngay hôm nay".normalize("NFD") }]);
      store.insert("root", null, 3, [{ id: "zz1", type: "button", attrs: { text: "Mua ngay" } }]);
      store.select([h.id]);
    });
    await page.locator("[data-ecx-region=canvas]").focus();
    await page.keyboard.press(`${mod}+f`);
    await find(page).fill("mua ngay");
    await expect(bar(page)).toContainText("1/2");
    await bar(page).getByLabel(/^(Mở ô thay thế|Show replace)$/).click();
    await by(page).fill("Đặt hàng");
    await bar(page).getByRole("button", { name: /^(Thay tất cả|Replace all)$/ }).click();
    const b = await blocks(page);
    expect(b[3].content?.[0]?.attrs.text ?? b[3].attrs.text).toBe("Đặt hàng");
    expect(b[1].inline[0].text.normalize("NFC")).toBe("Đặt hàng hôm nay");
  });
});

test.describe("Phím như Word", () => {
  test("Ctrl+Alt+số đổi cấp tiêu đề, con trỏ giữ chỗ; Ctrl+Shift+E căn giữa", async ({ page }) => {
    const c = await open(page, "?doc=post");
    await clickEnd(c, "Nội dung bài viết.");
    await page.keyboard.press(`${mod}+Alt+Digit3`);
    await expect.poll(async () => (await blocks(page))[1]).toMatchObject({ type: "heading", attrs: { level: 3 } });
    await page.waitForTimeout(200);
    await page.keyboard.type("X");
    expect((await texts(page))[1]).toBe("heading:Nội dung bài viết.X");
    await page.keyboard.press(`${mod}+Alt+Digit0`);
    await expect.poll(async () => (await blocks(page))[1].type).toBe("paragraph");
    await page.keyboard.press(`${mod}+Shift+KeyE`);
    await expect.poll(async () => (await blocks(page))[1].attrs.textAlign).toBe("center");
  });
  test("gõ địa chỉ web rồi dấu cách: thành liên kết, hoàn tác một lần chỉ bỏ liên kết", async ({ page }) => {
    const c = await open(page, "?doc=post");
    await clickEnd(c, "Đoạn thứ hai.");
    await page.keyboard.press(END);
    await page.keyboard.type(" xem www.ecomcx.com, nhé");
    const link = async () => (await blocks(page))[2].inline.find((n: any) => n.marks?.some((m: any) => m.type === "link"));
    expect(await link()).toMatchObject({ text: "www.ecomcx.com" });
    expect((await link()).marks[0].attrs.href).toBe("https://www.ecomcx.com");
    expect((await texts(page))[2]).toBe("paragraph:Đoạn thứ hai. xem www.ecomcx.com, nhé");
    await page.keyboard.press(`${mod}+z`);
    await page.keyboard.press(`${mod}+z`);
    expect(await link()).toBeFalsy();
    expect((await texts(page))[2]).toContain("www.ecomcx.com,");
  });
  test("Enter ngay sau địa chỉ cũng tạo liên kết và vẫn xuống khối mới", async ({ page }) => {
    const c = await open(page, "?doc=post");
    await clickEnd(c, "Đoạn thứ hai.");
    await page.keyboard.type(" https://a.vn/b");
    await page.keyboard.press("Enter");
    await page.keyboard.type("tiếp");
    const b = await blocks(page);
    expect(b[2].inline[1].marks[0].attrs.href).toBe("https://a.vn/b");
    expect(b[3].inline).toEqual([{ type: "text", text: "tiếp" }]);
  });
});

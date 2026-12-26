import { expect, test, type FrameLocator, type Page } from "@playwright/test";
import { clickEnd, open, state, texts } from "./helpers";

const undo = (page: Page) => page.evaluate(() => (window as any).__ecx.store.undo());
const block = async (page: Page, i: number) => (await state(page)).docs.root.blocks[i];
const list = (page: Page) => page.locator(".ecx-link-suggest [role=option]");

/** Toạ độ màn hình của vị trí `at` trong ô chữ có `text`. */
async function pointAt(page: Page, c: FrameLocator, text: string, at: number) {
  const el = c.locator("[data-ecx-rich]", { hasText: text }).first();
  const inner = await el.evaluate((e, n) => {
    const r = e.ownerDocument.createRange(), t = e.ownerDocument.createTreeWalker(e, 4).nextNode()!;
    r.setStart(t, n); r.setEnd(t, Math.min(n + 1, t.textContent!.length));
    const b = (r.getClientRects()[0] ?? r.getBoundingClientRect()), o = e.getBoundingClientRect();
    return { x: b.left - o.left, y: b.top - o.top + b.height / 2, k: o.width };
  }, at);
  const box = (await el.boundingBox())!, k = box.width / inner.k;
  return { x: box.x + inner.x * k + 1, y: box.y + inner.y * k };
}
async function drag(page: Page, a: { x: number; y: number }, b: { x: number; y: number }, key?: string) {
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(a.x + 8, a.y + 2, { steps: 3 });
  await page.mouse.move(b.x, b.y, { steps: 8 });
  if (key) await page.keyboard.down(key);
  return async () => { await page.mouse.up(); if (key) await page.keyboard.up(key); };
}
/** Bôi đen rồi chờ khung soạn nhận xong (khung mới mở có thể chậm). */
async function select(page: Page, c: FrameLocator, i: number, from: number, j: number, to: number) {
  await page.evaluate(([i, from, j, to]) => {
    const s = (window as any).__ecx.store, b = s.getState().docs.root.blocks;
    s.selectText({ id: b[i].id, offset: from }, { id: b[j].id, offset: to });
  }, [i, from, j, to]);
  if (i === j) await expect.poll(() => c.locator("body").evaluate((b) => b.ownerDocument.getSelection()?.toString().length)).toBe(to - from);
  await page.waitForTimeout(350);
}

test.describe("Gõ @ hoặc [[ chèn liên kết trang", () => {
  test("@từ khoá + Enter: tên trang có liên kết, gõ tiếp là chữ thường, hoàn tác trả lại chữ đã gõ; gõ không dấu vẫn thấy", async ({ page }) => {
    const c = await open(page, "?doc=post&links=1");
    await clickEnd(c, "Đoạn thứ hai.");
    await page.keyboard.type(" @lien");
    await expect(list(page)).toHaveCount(1);
    await page.keyboard.press("Enter");
    await expect(list(page)).toHaveCount(0);
    const after = (await block(page, 2)).inline;
    expect(after.at(-1)).toMatchObject({ text: "Liên hệ", marks: [{ type: "link", attrs: { href: "/lien-he" } }] });
    await page.keyboard.type(" nhé");
    expect((await block(page, 2)).inline.at(-1)).toEqual({ type: "text", text: " nhé" });
    await undo(page); await undo(page);
    expect((await texts(page))[2]).toBe("paragraph:Đoạn thứ hai. @lien");
    await page.waitForTimeout(300);
  });
  test("[[ mở danh sách; mũi tên chọn, bấm chuột chèn; Esc đóng và không mở lại; không có trang nào thì Enter xuống dòng", async ({ page }) => {
    const c = await open(page, "?doc=post&links=1");
    await clickEnd(c, "Đoạn thứ hai.");
    await page.keyboard.type(" [[");
    await expect(list(page)).toHaveCount(3);
    await page.keyboard.press("ArrowDown");
    await expect(list(page).nth(1)).toHaveClass(/is-active/);
    await list(page).nth(2).click();
    expect((await texts(page))[2]).toBe("paragraph:Đoạn thứ hai. Bảng giá 2026");
    await page.keyboard.type(" @g");
    await expect(list(page)).toHaveCount(2);
    await page.keyboard.press("Escape");
    await page.keyboard.type("i");
    await page.waitForTimeout(350);
    await expect(list(page)).toHaveCount(0);
    await page.keyboard.type(" @zzz");
    await page.waitForTimeout(350);
    await page.keyboard.press("Enter");
    expect((await texts(page)).length).toBe(4);
  });
  test("website không có tìm trang: @ là chữ thường", async ({ page }) => {
    const c = await open(page, "?doc=post");
    await clickEnd(c, "Đoạn thứ hai.");
    await page.keyboard.type(" @a");
    await page.waitForTimeout(300);
    await expect(page.locator(".ecx-link-suggest")).toHaveCount(0);
  });
});

test.describe("Kéo chữ đang bôi đen", () => {
  test("sang đoạn khác: chuyển chữ, có vạch chỉ chỗ thả, hoàn tác một lần", async ({ page }) => {
    const c = await open(page, "?doc=post");
    await select(page, c, 1, 0, 1, 9); // "Nội dung "
    const drop = await drag(page, await pointAt(page, c, "Nội dung bài viết.", 3), await pointAt(page, c, "Đoạn thứ hai.", 5));
    await expect(c.locator(".ecx-text-drop")).toBeVisible();
    await drop();
    await expect(c.locator(".ecx-text-drop")).toHaveCount(0);
    expect(await texts(page)).toEqual(["heading:Tiêu đề bài", "paragraph:bài viết.", "paragraph:Đoạn Nội dung thứ hai."]);
    expect(await page.evaluate(() => (window as any).__ecx.check())).toEqual([]);
    await page.keyboard.type("X");
    expect((await texts(page))[2]).toBe("paragraph:Đoạn Xthứ hai.");
    await undo(page); await undo(page);
    expect(await texts(page)).toEqual(["heading:Tiêu đề bài", "paragraph:Nội dung bài viết.", "paragraph:Đoạn thứ hai."]);
  });
  test("giữ Alt: nhân bản; Esc: huỷ, chữ nằm yên", async ({ page }) => {
    const c = await open(page, "?doc=post");
    await select(page, c, 1, 0, 1, 9);
    await (await drag(page, await pointAt(page, c, "Nội dung bài viết.", 3), await pointAt(page, c, "Đoạn thứ hai.", 5), "Alt"))();
    const copied = ["heading:Tiêu đề bài", "paragraph:Nội dung bài viết.", "paragraph:Đoạn Nội dung thứ hai."];
    expect(await texts(page)).toEqual(copied);
    await select(page, c, 1, 0, 1, 9);
    const drop = await drag(page, await pointAt(page, c, "Nội dung bài viết.", 3), await pointAt(page, c, "Tiêu đề bài", 2));
    await page.keyboard.press("Escape");
    await expect(c.locator(".ecx-text-drop")).toHaveCount(0);
    await drop();
    expect(await texts(page)).toEqual(copied);
  });
  test("bấm đúp chọn từ rồi kéo; kéo chuột bôi đen rồi kéo", async ({ page }) => {
    const c = await open(page, "?doc=post");
    const word = await pointAt(page, c, "Nội dung bài viết.", 10);
    await page.mouse.dblclick(word.x, word.y);
    await page.waitForTimeout(500);
    await (await drag(page, word, await pointAt(page, c, "Đoạn thứ hai.", 5)))();
    expect((await texts(page)).slice(1)).toEqual(["paragraph:Nội dung  viết.", "paragraph:Đoạn baithứ hai.".replace("bai", "bài")]);
    await page.waitForTimeout(500);
    await (await drag(page, await pointAt(page, c, "Tiêu đề bài", 0), await pointAt(page, c, "Tiêu đề bài", 5)))();
    await page.waitForTimeout(500);
    await (await drag(page, await pointAt(page, c, "Tiêu đề bài", 2), await pointAt(page, c, "Nội dung", 0)))();
    expect((await texts(page)).slice(0, 2)).toEqual(["heading:đề bài", "paragraph:Tiêu Nội dung  viết."]);
  });
  test("bôi đen qua hai khối rồi kéo lên đầu bài", async ({ page }) => {
    const c = await open(page, "?doc=post");
    await select(page, c, 1, 9, 2, 5); // "bài viết." + "Đoạn "
    await (await drag(page, await pointAt(page, c, "Nội dung bài viết.", 12), await pointAt(page, c, "Tiêu đề bài", 0)))();
    expect(await texts(page)).toEqual(["paragraph:bài viết.", "paragraph:Đoạn ", "heading:Tiêu đề bài", "paragraph:Nội dung thứ hai."]);
    expect(await page.evaluate(() => (window as any).__ecx.check())).toEqual([]);
  });
  test("bấm vào chữ đang bôi đen: chỉ đặt con trỏ; bấm đúp vẫn chọn từ; kéo từ chữ chưa chọn vẫn là bôi đen", async ({ page }) => {
    const c = await open(page, "?doc=post");
    await select(page, c, 1, 0, 1, 18);
    const at = await pointAt(page, c, "Nội dung bài viết.", 9);
    await page.mouse.click(at.x, at.y);
    await page.waitForTimeout(100);
    await page.keyboard.type("X");
    expect((await texts(page))[1]).toBe("paragraph:Nội dung Xbài viết.");
    const word = await pointAt(page, c, "Đoạn thứ hai.", 6);
    await page.mouse.dblclick(word.x + 4, word.y);
    await expect.poll(() => c.locator("body").evaluate((b) => b.ownerDocument.getSelection()?.toString().trim())).toBe("thứ");
    const before = await texts(page);
    await page.waitForTimeout(500);
    await (await drag(page, await pointAt(page, c, "Tiêu đề bài", 0), await pointAt(page, c, "Tiêu đề bài", 6)))();
    expect(await texts(page)).toEqual(before);
    expect(await c.locator("body").evaluate((b) => b.ownerDocument.getSelection()?.toString())).toContain("Tiêu");
  });
});

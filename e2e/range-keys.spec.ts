import { expect, test, type Page } from "@playwright/test";
import { HOME, imeType, mod, open, state, texts } from "./helpers";
import { at, drag, picked, rich } from "./range-helpers";

/** Ca B (bàn phím). Khối chữ của ?doc=post: 0 tiêu đề, 1 và 2 đoạn văn. */
const H = "Tiêu đề bài", P1 = "Nội dung bài viết.", P2 = "Đoạn thứ hai.";
const mac = process.platform === "darwin";
const WORD = mac ? "Alt" : "Control";
const LINE_END = mac ? "Meta+Shift+ArrowRight" : "Shift+End";
const LINE_START = mac ? "Meta+Shift+ArrowLeft" : "Shift+Home";

/** Đặt con trỏ ở vị trí `n` của khối chữ. */
async function caret(page: Page, c: Awaited<ReturnType<typeof open>>, text: string, n: number) {
  await rich(c, text).click();
  await rich(c, text).press(HOME);
  for (let i = 0; i < n; i++) await page.keyboard.press("ArrowRight");
}
const press = async (page: Page, key: string, times = 1) => { for (let i = 0; i < times; i++) await page.keyboard.press(key); };
const marksOf = (page: Page) => page.evaluate(() => {
  const out: string[] = [];
  const walk = (list: any[]) => list.forEach((b) => {
    if (b.inline) out.push(b.inline.map((n: any) => `${n.text}${n.marks ? `[${n.marks.map((m: any) => m.type)}]` : ""}`).join("|"));
    if (b.content) walk(b.content);
  });
  walk((window as any).__ecx.store.getState().docs.root.blocks);
  return out;
});

test.describe("B7 Shift+mũi tên", () => {
  test("từng chữ, vượt biên khối hai chiều rồi thu lại đúng", async ({ page }) => {
    const c = await open(page, "?doc=post");
    await caret(page, c, P1, P1.length - 1);
    await press(page, "Shift+ArrowRight");
    await expect.poll(() => picked(page)).toEqual([[1, P1.length - 1], [1, P1.length]]);
    await press(page, "Shift+ArrowRight");
    await expect.poll(() => picked(page)).toEqual([[1, P1.length - 1], [2, 0]]);
    await press(page, "Shift+ArrowRight", 2);
    await expect.poll(() => picked(page)).toEqual([[1, P1.length - 1], [2, 2]]);
    await press(page, "Shift+ArrowLeft", 3);
    await expect.poll(() => picked(page)).toEqual([[1, P1.length - 1], [1, P1.length]]);
    // Thu hết rồi đi tiếp sang trái: đầu kéo đổi phía
    await press(page, "Shift+ArrowLeft", 3);
    await expect.poll(() => picked(page)).toEqual([[1, P1.length - 3], [1, P1.length - 1]]);
  });
  test("sang trái từ đầu khối lên khối trên", async ({ page }) => {
    const c = await open(page, "?doc=post");
    await caret(page, c, P1, 1);
    await press(page, "Shift+ArrowLeft", 3);
    await expect.poll(() => picked(page)).toEqual([[0, H.length - 1], [1, 1]]);
    await press(page, "Shift+ArrowRight", 2);
    await expect.poll(() => picked(page)).toEqual([[1, 0], [1, 1]]);
  });
  test("từng từ", async ({ page }) => {
    const c = await open(page, "?doc=post");
    await caret(page, c, P1, P1.indexOf("viết"));
    await press(page, `${WORD}+Shift+ArrowRight`, 2);
    const got = (await picked(page))!;
    expect(got[0]).toEqual([1, P1.indexOf("viết")]);
    expect(got[1][0]).toBeGreaterThanOrEqual(1);
    await press(page, `${WORD}+Shift+ArrowRight`, 2);
    expect((await picked(page))![1][0]).toBe(2);
    await press(page, `${WORD}+Shift+ArrowLeft`, 6);
    const back = (await picked(page))!;
    expect(back[1]).toEqual([1, P1.indexOf("viết")]);
    expect(back[0][0]).toBe(1);
  });
  test("tới đầu / cuối dòng, trong vùng đã qua hai khối", async ({ page }) => {
    const c = await open(page, "?doc=post");
    await caret(page, c, P1, 4);
    await press(page, "Shift+ArrowDown");
    expect((await picked(page))![1][0]).toBe(2);
    await press(page, LINE_END);
    await expect.poll(() => picked(page)).toEqual([[1, 4], [2, P2.length]]);
    await press(page, LINE_START);
    await expect.poll(() => picked(page)).toEqual([[1, 4], [2, 0]]);
  });
  test("lên / xuống theo dòng giữ cột", async ({ page }) => {
    const c = await open(page, "?doc=post");
    await caret(page, c, P1, 4);
    await press(page, "Shift+ArrowDown");
    let got = (await picked(page))!;
    expect(got[0]).toEqual([1, 4]);
    expect(got[1][0]).toBe(2);
    expect(got[1][1]).toBeGreaterThan(1);
    expect(got[1][1]).toBeLessThan(P2.length);
    await press(page, "Shift+ArrowUp");
    await expect.poll(() => picked(page)).toBeNull();
    await press(page, "Shift+ArrowUp");
    got = (await picked(page))!;
    expect(got[0][0]).toBe(0);
    expect(got[1]).toEqual([1, 4]);
  });
});

test.describe("B5 phím tắt định dạng trên vùng qua nhiều khối", () => {
  for (const [key, mark] of [["b", "bold"], ["i", "italic"], ["u", "underline"], ["Shift+x", "strike"], ["e", "code"]] as const) {
    test(`${mod}+${key} → ${mark}, bấm lần nữa thì bỏ`, async ({ page }) => {
      const c = await open(page, "?doc=post");
      await drag(page, await at(c, P1, 4), await at(c, P2, 4));
      await page.keyboard.press(`${mod}+${key}`);
      expect(await marksOf(page)).toEqual([H, `${P1.slice(0, 4)}|${P1.slice(4)}[${mark}]`, `${P2.slice(0, 4)}[${mark}]|${P2.slice(4)}`]);
      expect((await state(page)).range).not.toBeNull();
      await page.keyboard.press(`${mod}+${key}`);
      expect(await marksOf(page)).toEqual([H, P1, P2]);
    });
  }
  test(`${mod}+K mở hộp liên kết, áp cho mọi khối, một lần hoàn tác trả hết`, async ({ page }) => {
    const c = await open(page, "?doc=post");
    await drag(page, await at(c, P1, 4), await at(c, P2, 4));
    await page.keyboard.press(`${mod}+k`);
    const input = page.locator("[data-ecx-link-popover] input").first();
    await expect(input).toBeFocused();
    await input.fill("/gioi-thieu");
    await input.press("Enter");
    expect(await marksOf(page)).toEqual([H, `${P1.slice(0, 4)}|${P1.slice(4)}[link]`, `${P2.slice(0, 4)}[link]|${P2.slice(4)}`]);
    expect((await state(page)).range).not.toBeNull();
    await page.keyboard.press(`${mod}+z`);
    expect(await marksOf(page)).toEqual([H, P1, P2]);
  });
});

test.describe("B13 gõ đè lên vùng chọn", () => {
  test("gõ thường và Ctrl+B (Windows) đều chạy", async ({ page }) => {
    const c = await open(page, "?doc=post");
    await drag(page, await at(c, P1, 4), await at(c, P2, 4));
    await page.keyboard.press("Control+b");
    expect((await marksOf(page))[1]).toContain("[bold]");
    await page.keyboard.type("a b");
    expect(await texts(page)).toEqual([`heading:${H}`, `paragraph:${P1.slice(0, 4)}a b${P2.slice(4)}`]);
  });
  test("bộ gõ ghép (Telex / bàn phím hệ thống) gõ đè: chữ ghép đúng, không rơi ký tự", async ({ page, browserName }) => {
    test.skip(browserName !== "chromium", "giả lập bộ gõ qua CDP chỉ có ở Chromium");
    const c = await open(page, "?doc=post");
    await drag(page, await at(c, P1, 4), await at(c, P2, 4));
    // Bộ gõ báo keydown 229 trước khi ghép
    await page.evaluate(() => {
      const d = (document.querySelector("iframe[data-ecx-canvas]") as HTMLIFrameElement).contentDocument!;
      d.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Process", keyCode: 229, bubbles: true, cancelable: true }));
    });
    await imeType(page, ["a", "â"], "ấ");
    expect(await texts(page)).toEqual([`heading:${H}`, `paragraph:${P1.slice(0, 4)}ấ${P2.slice(4)}`]);
  });
});

import { expect, test, type FrameLocator, type Page } from "@playwright/test";
import { open, state } from "./helpers";

const notes = (page: Page) => page.evaluate(() => { const n = (window as any).__ecx.notes; return { list: n.list, active: n.active, places: JSON.parse(JSON.stringify(n.places)) }; });
const add = (page: Page) => page.locator(".ecx-toolbar").getByRole("button", { name: /^Góp ý/ });
/** Chữ đang được tô (theo lớp tô của trình duyệt; trình duyệt chưa có Highlight: chữ nằm dưới lớp phủ). */
const painted = (c: FrameLocator, name: string) => c.locator("body").evaluate((b, n) => {
  const d = b.ownerDocument as any, w = d.defaultView as any;
  if (w.CSS.highlights) return [...(w.CSS.highlights.get(n) ?? [])].map(String);
  return [...d.querySelectorAll(`.${n}-rect`)].map((el: Element) => {
    const r = el.getBoundingClientRect(), y = r.top + r.height / 2, from = d.caretPositionFromPoint(r.left + 1, y), to = d.caretPositionFromPoint(r.right - 1, y);
    const range = d.createRange(); range.setStart(from.offsetNode, from.offset); range.setEnd(to.offsetNode, to.offset);
    return String(range);
  });
}, name);
/** Bôi đen `word` trong khối thứ i, bằng đúng đường của trình soạn. */
async function pick(page: Page, i: number, word: string) {
  await page.evaluate(([i, word]) => {
    const s = (window as any).__ecx.store, b = s.getState().docs.root.blocks[i as number], text = b.inline.map((n: any) => n.text).join("");
    const from = text.indexOf(word as string);
    s.focusText(b.id, from, from + (word as string).length);
  }, [i, word]);
  await page.waitForTimeout(350);
}
const WORD = "bảy giờ sáng";
/** Bài có sẵn hai khối ở đầu: một đoạn chữ, một đường kẻ. */
async function start(page: Page, query: string) {
  const c = await open(page, query);
  await page.evaluate((w) => (window as any).__ecx.store.insert("root", null, 0, [
    { id: "chu1", type: "paragraph", attrs: {}, inline: [{ type: "text", text: `Quán mở cửa từ ${w} mỗi ngày trong tuần.` }] },
    { id: "ke1", type: "horizontalRule", attrs: {} },
  ], { select: false }), WORD);
  await expect(c.locator('[data-ecx-block="chu1"]')).toContainText(WORD);
  return c;
}

test.describe("Góp ý trên bài", () => {
  test("bôi đen chữ → Góp ý: tô đúng chữ, sửa chữ thì bám theo, xoá thì mất chỗ, hoàn tác thì về; nội dung bài không đổi", async ({ page }) => {
    const c = await start(page, "?doc=post&notes=1");
    const i = 0, word = WORD, before = JSON.stringify((await state(page)).docs.root.blocks);
    await pick(page, i, word);
    await add(page).click();
    expect((await notes(page)).list[0].anchor.quote).toBe(word);
    await expect.poll(() => painted(c, "ecx-note-now")).toEqual([word]);
    expect(JSON.stringify((await state(page)).docs.root.blocks)).toBe(before);

    await page.evaluate((i) => { const s = (window as any).__ecx.store; s.focusText(s.getState().docs.root.blocks[i].id, 0); }, i);
    await page.keyboard.type("Mới. ");
    await expect.poll(() => painted(c, "ecx-note-now")).toEqual([word]);
    await pick(page, i, word);
    await page.keyboard.press("Delete");
    await expect.poll(async () => (await notes(page)).places.n1.found).toBe(false);
    await page.evaluate(() => (window as any).__ecx.store.undo());
    await expect.poll(async () => (await notes(page)).places.n1.found).toBe(true);
    await expect.poll(() => painted(c, "ecx-note-now")).toEqual([word]);
  });

  test("bấm vào chữ được góp ý thì mở đúng góp ý; bấm chỗ khác thì không", async ({ page }) => {
    const c = await start(page, "?doc=post&notes=1");
    const i = 0, word = WORD;
    await pick(page, i, word);
    await page.keyboard.press("ControlOrMeta+Alt+KeyM");
    await expect.poll(async () => (await notes(page)).active).toBe("n1");
    await page.evaluate(() => (window as any).__ecx.notes.setActive(null));
    await expect.poll(() => painted(c, "ecx-note")).toEqual([word]);
    const id = (await state(page)).docs.root.blocks[i].id, el = c.locator(`[data-ecx-block="${id}"]`);
    const at = (n: number) => el.evaluate((e, n) => {
      const r = e.ownerDocument.createRange(), t = e.ownerDocument.createTreeWalker(e, 4).nextNode()!;
      r.setStart(t, n); r.setEnd(t, n + 1);
      const a = r.getBoundingClientRect(), b = e.getBoundingClientRect();
      return { x: a.left - b.left + 2, y: a.top - b.top + a.height / 2 };
    }, n);
    await el.click({ position: await at(0) });
    await page.waitForTimeout(200);
    expect((await notes(page)).active).toBe(null);
    const from = (await notes(page)).places.n1.anchor.from;
    await el.click({ position: await at(from + 1) });
    await expect.poll(async () => (await notes(page)).active).toBe("n1");
    // Mở từ danh sách khi đang ở khối khác: chọn khối chứa góp ý, thanh công cụ không che chữ
    await page.evaluate(() => { const w = window as any; w.__ecx.notes.setActive(null); w.__ecx.store.select(["ke1"], { editing: null }); });
    await page.waitForTimeout(100);
    await page.evaluate(() => (window as any).__ecx.notes.setActive("n1"));
    await expect.poll(async () => (await state(page)).selection.ids).toEqual(["chu1"]);
  });

  test("chọn cả khối (đường kẻ) → Góp ý: khối có viền; không có nơi nhận góp ý thì không hiện nút", async ({ page }) => {
    const c = await start(page, "?doc=post&notes=1");
    const rule = () => page.evaluate(() => (window as any).__ecx.store.select(["ke1"], { editing: null }));
    await rule();
    await add(page).click();
    await expect(c.locator('[data-ecx-block="ke1"]')).toHaveAttribute("data-ecx-note", "now");
    expect((await notes(page)).list[0].anchor.from).toBeUndefined();
    await start(page, "?doc=post");
    await rule();
    await expect(page.locator(".ecx-toolbar").first()).toBeVisible();
    await expect(add(page)).toHaveCount(0);
  });
});

import { expect, test } from "@playwright/test";

/** Theme ép kiểu mạnh hơn khối: chỉnh ở editor (tay hoặc AI) vẫn phải ăn, chỉ ép đúng thuộc tính bị đè; không ép được thì nói tên thủ phạm. */
test.beforeEach(async ({ page }) => {
  await page.goto("/?doc=post");
  await page.waitForFunction(() => !!(window as any).__ecx?.ai);
  await page.evaluate(() => {
    const x = (window as any).__ecx, doc = x.ai.ui.canvasDoc as Document, css = doc.createElement("style");
    doc.head.append(css);
    const p = x.store.getState().docs.root.blocks.find((b: any) => b.type === "paragraph");
    (window as any).t = {
      id: p.id, theme: (s: string) => { css.textContent = `*{transition:none!important} ${s}`; }, style: () => x.store.block(p.id).attrs.style ?? {},
      seen: (prop: string) => doc.defaultView!.getComputedStyle(x.ai.ui.blockEl(p.id)).getPropertyValue(prop),
      ai: async (op: object) => (await x.ai.run([{ op: "block.set", id: p.id, ...op }], { fx: false })).results[0],
    };
  });
});

test("AI: theme viết thường thì không ép; theme dùng !important thì ép đúng thuộc tính đó", async ({ page }) => {
  const out = await page.evaluate(async () => {
    const t = (window as any).t;
    t.theme("body p { color: green; letter-spacing: 1px }");
    const plain = await t.ai({ control: "color.text", value: "#aa0000" }), plainForce = t.style().force;
    t.theme("html body p { color: green !important } #nope, body p { letter-spacing: 1px }");
    const forced = await t.ai({ control: "color.text", value: "#0000aa" });
    return { plain, plainForce, forced, force: t.style().force, color: t.seen("color") };
  });
  expect(out.plain.ok).toBe(true);
  expect(out.plainForce).toBeUndefined();
  expect(out.forced.ok).toBe(true);
  expect(out.forced.note).toContain("html body p { color: green !important }");
  expect(out.force).toEqual(["color"]);
  expect(out.color).toBe("rgb(0, 0, 170)");
});

test("chỉnh tay: theme đè thì tự ép; hoàn tác về đúng trạng thái cũ", async ({ page }) => {
  await page.evaluate(() => { const t = (window as any).t; t.theme("html body p { color: green !important }"); (window as any).__ecx.store.select([t.id]); });
  await page.waitForTimeout(200);
  await page.evaluate(() => {
    const { store } = (window as any).__ecx, { id } = (window as any).t;
    store.setAttrs([id], { style: { color: { text: "#0000aa" } } });
  });
  await expect.poll(() => page.evaluate(() => (window as any).t.seen("color"))).toBe("rgb(0, 0, 170)");
  await page.evaluate(() => (window as any).__ecx.store.undo());
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => [(window as any).t.style(), (window as any).t.seen("color")])).toEqual([{}, "rgb(0, 128, 0)"]);
});

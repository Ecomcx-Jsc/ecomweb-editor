import { expect, test, type Page } from "@playwright/test";
import { canvas } from "./helpers";

/** AI và bảng thiết lập đọc trang thật: không báo xong khi mắt người không thấy đổi, gợi ý đúng cỡ đang hiện. */
const t = (text: string) => ({ type: "text", text });
const DOC = { type: "doc", content: [
  { type: "heading", attrs: { level: 2 }, content: [t("Thực đơn")] },
  { type: "image", attrs: { src: "/sample.svg", alt: "Gian bếp", width: 400, height: 200 } },
  ...Array.from({ length: 72 }, (_, i) => ({ type: "paragraph", content: [t(`Đoạn số ${i + 1} của quán.`)] })),
] };
async function open(page: Page) {
  await page.addInitScript((d) => { (window as any).__INJECT_DOC__ = d; }, DOC);
  await page.goto("/");
  await expect(canvas(page).getByText("Đoạn số 72")).toBeAttached({ timeout: 20_000 });
  await page.waitForFunction(() => !!(window as any).__ecx?.ai);
  return page.evaluate(() => (window as any).__ecx.store.getState().docs.root.blocks.map((b: any) => b.id) as string[]);
}
const run = (page: Page, ops: unknown[]) => page.evaluate(async (o) => (await (window as any).__ecx.ai.run(o, { fx: false })).results, ops);

test("ảnh chưa có chú thích: chỉnh kiểu chú thích thì nói thật và không để lại gì", async ({ page }) => {
  const [, img] = await open(page);
  const [r] = await run(page, [{ op: "block.set", id: img, control: "parts.caption.color.text", value: "red" }]);
  expect(r).toMatchObject({ ok: false, changed: false, code: "covered" });
  expect(r.reason).toContain("trang vẫn như cũ");
  expect(await page.evaluate((id) => (window as any).__ecx.store.block(id).attrs.parts ?? null, img)).toBeNull();
});

test("đặt kiểu chú thích rồi thêm chú thích trong cùng đợt: cả hai đều giữ", async ({ page }) => {
  const [, img] = await open(page);
  const rs = await run(page, [
    { op: "block.set", id: img, control: "parts.caption.color.text", value: "#e53935" },
    { op: "block.set", id: img, control: "caption", value: "Gian bếp" },
  ]);
  expect(rs.map((r: any) => r.ok)).toEqual([true, true]);
  await expect(canvas(page).getByText("Gian bếp", { exact: true })).toHaveCSS("color", "rgb(229, 57, 53)");
});

test("đổi thật thì báo đổi: màu tiêu đề, cỡ chữ cả 72 đoạn", async ({ page }) => {
  const [h] = await open(page);
  const rs = await run(page, [{ op: "block.set", id: h, control: "color.text", value: "#e53935" }, { op: "block.set", all: "paragraph", control: "fontSize", ramp: { from: 14, to: 32 } }]);
  expect(rs.map((r: any) => r.ok)).toEqual([true, true]);
  await expect(canvas(page).getByText("Thực đơn")).toHaveCSS("color", "rgb(229, 57, 53)");
  await expect(canvas(page).getByText("Đoạn số 72")).toHaveCSS("font-size", "32px");
});

test("bảng thiết lập gợi ý đúng cỡ chữ đang hiện trên trang", async ({ page }) => {
  await open(page);
  for (const text of ["Thực đơn", "Đoạn số 1 của"]) {
    const el = canvas(page).getByText(text).first();
    await el.click();
    await page.getByRole("tab", { name: "Kiểu dáng", exact: true }).last().click();
    const real = await el.evaluate((e) => String(parseFloat(getComputedStyle(e).fontSize)));
    await expect(page.getByLabel(/^Cỡ chữ: tuỳ chỉnh$/i)).toHaveAttribute("placeholder", real);
  }
});

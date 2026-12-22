import { expect, test, type Page } from "@playwright/test";
import { canvas } from "./helpers";

/** Plan 78 mục 9 + 11: chữ thêm / bỏ ngay trong bài (đã áp), cộng dồn qua các lượt, Giữ tất cả xoá dấu, Hoàn tác tất cả trả hết; thẻ Trước/Sau đọc được, bấm dòng → đúng ô Inspector. */
const t = (text: string) => ({ type: "text", text });
const p = (text: string) => ({ type: "paragraph", content: [t(text)] });
const DOC = { type: "doc", content: [
  { type: "heading", attrs: { level: 2 }, content: [t("Quán Mây")] },
  p("Chào mừng bạn đến quán Mây, nơi có cà phê ngon nhất phố."),
  p("Mở cửa 7h–22h mỗi ngày."),
] };
async function openDoc(page: Page) {
  await page.addInitScript((d) => { (window as any).__INJECT_DOC__ = d; }, DOC);
  await page.goto("/");
  const c = canvas(page);
  await expect(c.locator("p", { hasText: "Chào mừng" }).first()).toBeVisible({ timeout: 20_000 });
  await page.waitForFunction(() => !!(window as any).__ecx?.ai);
  await page.waitForTimeout(800);
  return c;
}
const ids = (page: Page) => page.evaluate(() => (window as any).__ecx.store.getState().docs.root.blocks.map((b: any) => b.id));
const texts = (page: Page) => page.evaluate(() => (window as any).__ecx.store.getState().docs.root.blocks.map((b: any) => (b.inline ?? []).map((n: any) => n.text ?? "").join("")));
const run = (page: Page, ops: unknown[]) => page.evaluate((o) => (window as any).__ecx.ai.run(o, { fx: false }).then((r: any) => r.applied), ops);

test("chữ thêm xanh / bỏ đỏ gạch trong bài, cộng dồn 2 lượt; dấu không vào bản lưu; Giữ tất cả xoá dấu", async ({ page }) => {
  const c = await openDoc(page);
  const [, p1, p2] = await ids(page);
  expect(await run(page, [{ op: "text.replace", id: p1, find: "ngon nhất", with: "thơm nhất" }])).toBe(1);
  expect(await run(page, [{ op: "text.replace", id: p2, find: "7h", with: "6h30" }])).toBe(1);
  await expect(c.locator(".ecx-ai-diff-add", { hasText: "thơm" })).toBeVisible();
  await expect(c.locator(".ecx-ai-diff-remove", { hasText: "ngon" })).toBeVisible();
  await expect(c.locator(".ecx-ai-diff-add", { hasText: "6h30" })).toBeVisible();
  const saved = JSON.stringify(await page.evaluate(() => (window as any).__ecx.content()));
  expect(saved).toContain("thơm nhất");
  expect(saved).not.toContain("ngon");
  expect(saved).not.toContain("ecx-ai");
  await page.locator(".ecx-ai-bar [data-act=keep-all]").click();
  await expect(c.locator(".ecx-ai-diff-add")).toHaveCount(0);
  await expect(c.locator(".ecx-ai-diff-remove")).toHaveCount(0);
});

test("Hoàn tác tất cả trả cả 2 lượt; khối mới chỉ viền, không tô xanh", async ({ page }) => {
  const c = await openDoc(page);
  const [, p1, p2] = await ids(page);
  await run(page, [{ op: "text.replace", id: p1, find: "ngon nhất", with: "thơm nhất" }]);
  await run(page, [{ op: "block.insert", after: p2, type: "paragraph", text: "Đoạn mới hoàn toàn." }]);
  await expect(c.locator("p", { hasText: "Đoạn mới hoàn toàn." })).toBeVisible();
  await expect(c.locator(".ecx-ai-diff-add", { hasText: "Đoạn mới" })).toHaveCount(0);
  await page.locator(".ecx-ai-bar [data-act=undo-all]").click();
  await expect.poll(() => texts(page)).toEqual(["Quán Mây", "Chào mừng bạn đến quán Mây, nơi có cà phê ngon nhất phố.", "Mở cửa 7h–22h mỗi ngày."]);
});

/** Khung sáng trên bài trùng khối (lệch ≤ 6px). */
async function litOn(page: any, id: string) {
  await expect.poll(() => page.evaluate((id: string) => {
    const spot = document.querySelector(".ecx-ai-spot"), ui = (window as any).__ecx.ui ?? null;
    const f = document.querySelector<HTMLIFrameElement>("iframe[data-ecx-canvas]")!, el = f.contentDocument!.querySelector(`[data-ecx-block="${id}"]`)!;
    if (!spot || getComputedStyle(spot).visibility !== "visible") return ui ? 999 : 998;
    const a = spot.getBoundingClientRect(), b = el.getBoundingClientRect(), o = f.getBoundingClientRect();
    return Math.max(Math.abs(a.left - o.left - b.left), Math.abs(a.top - o.top - b.top), Math.abs(a.width - b.width) / 2, Math.abs(a.height - b.height) / 2);
  }, id)).toBeLessThanOrEqual(6);
}

test("bấm một thay đổi: sáng đúng khối, mở đúng ô, ô sáng mãi kèm giá trị cũ; Trả lại chỉ trả ô đó", async ({ page }) => {
  await openDoc(page);
  const [, p1] = await ids(page);
  expect(await run(page, [{ op: "block.set", id: p1, control: "Màu nền", value: "#F16351" }, { op: "block.set", id: p1, control: "Căn chữ", value: "center" }])).toBe(2);
  await page.locator(".ecx-ai-bar [data-act=walk]").click();
  await litOn(page, p1);
  await expect(page.locator(".ecx-ai-tag")).toContainText("Màu nền: đỏ (#F16351) · trước chưa đặt");
  const field = page.locator(".ecx-inspector [data-ecx-ai-was]");
  await expect(field).toHaveCount(1);
  expect(await field.getAttribute("data-ecx-key")).toMatch(/color\.background|^color$/);
  await page.waitForTimeout(2500);
  await expect(field).toHaveCount(1);
  await field.locator(".ecx-ai-was button").click();
  const style = () => page.evaluate((id) => (window as any).__ecx.store.block(id).attrs.style ?? {}, p1);
  await expect.poll(async () => JSON.stringify(await style())).not.toContain("F16351");
  expect((await style()).textAlign).toBe("center");
  await expect(page.locator(".ecx-ai-bar")).toBeVisible();
});

test("thay đổi ở cuối bài dài: bấm là cuộn tới tận nơi, khung sáng và nút hiện ngay", async ({ page }) => {
  await openDoc(page);
  await run(page, [{ op: "doc.write", mode: "append", markdown: Array.from({ length: 80 }, (_, i) => `Đoạn dài số ${i}.`).join("\n\n") }]);
  await page.locator(".ecx-ai-bar [data-act=keep-all]").click();
  const now = await ids(page), p1 = now[1], last = now.at(-1)!;
  expect(await run(page, [{ op: "block.set", id: last, control: "Căn chữ", value: "center" }])).toBe(1);
  await page.locator(".ecx-ai-bar [data-act=keep-all]").click();
  expect(await run(page, [{ op: "block.set", id: p1, control: "Căn chữ", value: "center" }, { op: "block.set", id: last, control: "Màu nền", value: "#F16351" }])).toBe(2);
  await page.locator(".ecx-ai-bar [data-act=walk]").click();
  await litOn(page, p1);
  await page.locator(".ecx-ai-pill [data-act=next]").click();
  await litOn(page, last);
  await expect(page.locator(".ecx-ai-pill")).toBeInViewport();
});

test("thanh dưới: một chỗ đổi → tóm tắt nhãn + giá trị tiếng Việt (không khoá thô), bấm → đúng ô; Esc thôi soi", async ({ page }) => {
  await openDoc(page);
  const [, p1] = await ids(page);
  expect(await run(page, [{ op: "block.set", id: p1, control: "Căn chữ", value: "center" }])).toBe(1);
  const summary = page.locator(".ecx-ai-bar [data-act=open]");
  await expect(summary).toHaveText("Căn chữ: — → Giữa");
  await expect(page.locator(".ecx-ai-bar")).not.toContainText(/textAlign|center/);
  await summary.click();
  await litOn(page, p1);
  expect(await page.locator(".ecx-inspector [data-ecx-ai-was]").getAttribute("data-ecx-key")).toMatch(/textAlign/);
  await page.keyboard.press("Escape");
  await expect(page.locator(".ecx-ai-spot")).toHaveCount(0);
  await expect(page.locator(".ecx-ai-bar")).toBeVisible();
});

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

test("thẻ Trước/Sau: nhãn Inspector + ô màu, bấm dòng → mở tab Kiểu dáng và nháy đúng ô; Bỏ trả lại", async ({ page }) => {
  await openDoc(page);
  const [, p1] = await ids(page);
  expect(await run(page, [{ op: "block.set", id: p1, control: "Màu nền", value: "#F16351" }])).toBe(1);
  await expect(page.locator(".ecx-ai-ring-label").first()).toContainText("Màu nền: — → đỏ");
  await page.locator(".ecx-ai-mark").first().click();
  const card = page.locator(".ecx-ai-card");
  await expect(card).toBeVisible();
  const row = card.locator("tbody tr").first();
  await expect(row.locator("th")).toHaveText("Màu nền");
  await expect(row).toContainText("đỏ (#F16351)");
  await expect(row.locator(".ecx-ai-swatch")).toHaveCount(1);
  await expect(card).not.toContainText("{");
  const lit = page.evaluate(() => new Promise<string | null>((res) => { const t0 = performance.now(); const f = () => { const e = document.querySelector('.ecx-inspector [data-ecx-ai="hl"]'); if (e) res(e.getAttribute("data-ecx-key")); else if (performance.now() - t0 > 5000) res(null); else requestAnimationFrame(f); }; f(); }));
  await row.click();
  expect(await lit).toMatch(/color\.background|^color$/);
  await card.locator("[data-act=discard]").click();
  await expect.poll(() => page.evaluate((id) => JSON.stringify((window as any).__ecx.store.block(id).attrs.style ?? {}), p1)).not.toContain("F16351");
});

test("thanh dưới: một chỗ đổi → tóm tắt nhãn Inspector + giá trị tiếng Việt (không khoá thô), bấm mở thẻ, bấm dòng → đúng ô", async ({ page }) => {
  await openDoc(page);
  const [, p1] = await ids(page);
  expect(await run(page, [{ op: "block.set", id: p1, control: "Căn chữ", value: "center" }])).toBe(1);
  const summary = page.locator(".ecx-ai-bar [data-act=open]");
  await expect(summary).toHaveText("Căn chữ: — → Giữa");
  await expect(page.locator(".ecx-ai-bar")).not.toContainText(/textAlign|center/);
  await summary.click();
  const card = page.locator(".ecx-ai-card");
  await expect(card).toBeVisible();
  await expect(card.locator("tbody tr").first()).toContainText("Giữa");
  const lit = page.evaluate(() => new Promise<string | null>((res) => { const t0 = performance.now(); const f = () => { const e = document.querySelector('.ecx-inspector [data-ecx-ai="hl"]'); if (e) res(e.getAttribute("data-ecx-key")); else if (performance.now() - t0 > 5000) res(null); else requestAnimationFrame(f); }; f(); }));
  await card.locator("tbody tr").first().click();
  expect(await lit).toMatch(/textAlign/);
});

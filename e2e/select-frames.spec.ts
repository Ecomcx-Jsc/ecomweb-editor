import { expect, test, type Page } from "@playwright/test";
import { canvas } from "./helpers";

/** Chọn khối (người bấm / ui.selectBlock) dựng lại Inspector: không khung nào > 50 ms (Safari). */
const t = (text: string) => ({ type: "text", text });
const p = (text: string) => ({ type: "paragraph", content: [t(text)] });
const DOC = { type: "doc", content: [
  { type: "heading", attrs: { level: 1 }, content: [t("Bếp Cỏ — bếp nhà giữa phố")] },
  p("Bếp Cỏ mở cửa từ 2019, nấu món Bắc theo mùa."),
  p("Thực đơn đổi mỗi tuần. Nhận đặt bàn nhóm tới 20 người."),
  { type: "image", attrs: { src: "http://localhost:5199/sample.svg", alt: "Gian bếp", width: 400, height: 200 } },
  { type: "buttons", content: [{ type: "button", attrs: { text: "Đặt bàn" } }] },
  p("Thực đơn đổi mỗi tuần theo rau vườn có được."),
] };

async function open(page: Page) {
  await page.addInitScript((d) => { (window as any).__INJECT_DOC__ = d; }, DOC);
  await page.goto("/");
  await expect(canvas(page).locator("p", { hasText: "Bếp Cỏ mở cửa" }).first()).toBeVisible({ timeout: 20_000 });
  await page.waitForFunction(() => !!(window as any).__ecx?.ai);
}
const startFrames = (page: Page) => page.evaluate(() => {
  const w = window as any; w.__dt = []; w.__stop = false; let last = performance.now();
  const f = (n: number) => { w.__dt.push(n - last); last = n; if (!w.__stop) requestAnimationFrame(f); };
  requestAnimationFrame(f);
});
const stopFrames = (page: Page) => page.evaluate(() => { (window as any).__stop = true; return ((window as any).__dt as number[]).slice(2); });

test("chọn khối (bấm + selectBlock): khung hình < 50 ms", async ({ page, browserName }) => {
  await open(page);
  const c = canvas(page);
  const ids: string[] = await page.evaluate(() => (window as any).__ecx.store.getState().docs.root.blocks.map((b: any) => b.id));
  const worst: Record<string, number> = {};
  const rec = async (name: string, act: () => Promise<unknown>) => {
    await page.waitForTimeout(400);
    await startFrames(page);
    await act();
    await page.waitForTimeout(700);
    const dt = await stopFrames(page);
    worst[name] = Math.max(...dt);
  };
  // người bấm: đoạn → ảnh → nút → đoạn khác (xen kẽ loại khối để Inspector dựng lại)
  await c.locator("p", { hasText: "nấu món Bắc" }).first().click(); // khởi động (JIT, lần bấm đầu)
  await rec("click p1", () => c.locator("p", { hasText: "nấu món Bắc" }).first().click());
  await rec("click img", () => c.locator("img").first().click());
  await rec("click btn", () => c.locator("a, button", { hasText: "Đặt bàn" }).first().click());
  await rec("click p2", () => c.locator("p", { hasText: "Nhận đặt bàn" }).first().click());
  await rec("click h1", () => c.locator("h1").first().click());
  // selectBlock (AI)
  for (const [i, id] of ids.entries()) await rec(`select#${i}`, () => page.evaluate((x) => (window as any).__ecx.ai.ui.selectBlock(x), id));
  console.log(`SELECT-FPS ${browserName}: ` + Object.entries(worst).map(([k, v]) => `${k}=${v.toFixed(0)}`).join(" "));
  // Firefox/Chromium lượng tử theo vsync (17/33/50): một khung trượt 50 lẻ tẻ chấp nhận; Safari (không lượng tử) phải < 50 từng khung
  expect(Math.max(...Object.values(worst))).toBeLessThan(browserName === "webkit" ? 50 : 67);
});

test("selectBlock lặp 4 vòng: khung đơn lớn nhất < 50 ms", async ({ page, browserName }) => {
  await open(page);
  const ids: string[] = await page.evaluate(() => (window as any).__ecx.store.getState().docs.root.blocks.map((b: any) => b.id));
  const worst: number[] = await page.evaluate(async (ids) => {
    const ui = (window as any).__ecx.ai.ui; const out: number[] = [];
    let last = performance.now(), cur: number[] = []; let stop = false;
    const loop = (n: number) => { cur.push(n - last); last = n; if (!stop) requestAnimationFrame(loop); }; requestAnimationFrame(loop);
    for (let round = 0; round < 4; round++) for (const id of ids) {
      await new Promise((r) => setTimeout(r, 300)); cur = [];
      ui.selectBlock(id);
      await new Promise((r) => setTimeout(r, 300));
      out.push(Math.max(...cur.slice(0, 12)));
    }
    stop = true; return out;
  }, ids);
  const f = [...worst].sort((a, b) => a - b);
  console.log(`SELECT-LOOP ${browserName}: max ${f.at(-1)!.toFixed(0)} p90 ${f[Math.floor(f.length * 0.9)].toFixed(0)} median ${f[f.length >> 1].toFixed(0)}`);
  expect(f[Math.floor(f.length * 0.9)]).toBeLessThan(50);
  expect(f.at(-1)!).toBeLessThan(browserName === "webkit" ? 50 : 67);
});

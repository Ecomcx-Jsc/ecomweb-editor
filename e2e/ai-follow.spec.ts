import { expect, test, type Page } from "@playwright/test";
import { canvas } from "./helpers";

/** Plan 78 mục 6–7: khung soạn đi theo AI (tự cuộn, thôi theo khi người dùng cuộn, nút "Tới chỗ AI đang sửa", tấm chat che đáy) + chữ hiện dần, Dừng giữ phần đã viết. */
const t = (text: string) => ({ type: "text", text });
const p = (text: string) => ({ type: "paragraph", content: [t(text)] });
const DOC = { type: "doc", content: [
  { type: "heading", attrs: { level: 2 }, content: [t("Quán Mây")] },
  ...Array.from({ length: 30 }, (_, i) => p(`Đoạn ${i + 1}: quán Mây phục vụ cà phê rang xay mỗi sáng, chỗ ngồi thoáng mát và yên tĩnh.`)),
  { type: "heading", attrs: { level: 2 }, content: [t("Giờ mở cửa")] },
  p("Mở cửa 7h–22h."),
] };

async function openDoc(page: Page, size = { width: 1440, height: 900 }) {
  await page.setViewportSize(size);
  await page.addInitScript((d) => { (window as any).__INJECT_DOC__ = d; }, DOC);
  await page.goto("/");
  const c = canvas(page);
  await expect(c.locator("p", { hasText: "Đoạn 1:" }).first()).toBeVisible({ timeout: 20_000 });
  await page.waitForFunction(() => !!(window as any).__ecx?.ai);
  await page.waitForTimeout(800); // khung soạn (iframe) dựng xong lần cuối
  return c;
}
/** Khối (id) nằm trong phần nhìn thấy của cửa sổ, trừ phần bị che ở đáy (toạ độ trang). */
const visible = (page: Page, id: string) => page.evaluate((x) => {
  const ecx = (window as any).__ecx;
  const r = ecx.ai.ui.blockRect(x);
  const cover = document.querySelector<HTMLElement>("[data-ecx-ai-cover]")?.getBoundingClientRect().top ?? innerHeight;
  return !!r && r.top >= 0 && r.bottom <= cover;
}, id);
const lastId = (page: Page) => page.evaluate(() => (window as any).__ecx.store.getState().docs.root.blocks.at(-1).id);

test("thêm cuối bài → khung soạn cuộn xuống tới khối mới; chữ hiện dần (không bật cả cục)", async ({ page }) => {
  await openDoc(page);
  const samples = page.evaluate(() => new Promise<number[]>((res) => {
    const seen: number[] = []; const t0 = performance.now();
    const f = () => {
      const g = document.querySelector("iframe")?.contentDocument?.querySelector(".ecx-ai-ghost");
      if (g) seen.push((g.textContent ?? "").length);
      if (performance.now() - t0 > 4000) res(seen); else requestAnimationFrame(f);
    };
    f();
  }));
  await page.evaluate(() => (window as any).__ecx.ai.run([{ op: "block.insert", to: "end", type: "paragraph", text: "Quán nhận đặt bàn nhóm tới hai mươi người, gọi trước một ngày để chúng mình chuẩn bị chỗ.", label: "Thêm đoạn cuối" }]));
  const id = await lastId(page);
  expect(await visible(page, id)).toBe(true);
  const lens = [...new Set(await samples)].filter((n) => n > 0);
  expect(lens.length).toBeGreaterThan(3); // nhiều độ dài khác nhau = gõ dần
  expect(Math.min(...lens)).toBeLessThan(30);
});

test("người dùng tự cuộn lúc AI chạy → thôi theo, hiện nút 'Tới chỗ AI đang sửa'; bấm → cuộn tới", async ({ page }) => {
  await openDoc(page);
  await page.mouse.move(700, 400);
  const done = page.evaluate(() => (window as any).__ecx.ai.run([
    { op: "section.write", heading: "Giờ mở cửa", markdown: "## Giờ mở cửa\n\nMở cửa từ bảy giờ sáng tới mười giờ tối mỗi ngày, kể cả ngày lễ.\n\nBuổi tối có nhạc mộc từ tám giờ.\n\nSáng chủ nhật có bánh mì nướng." },
  ]));
  await page.waitForTimeout(700);
  const top = () => page.evaluate(() => (window as any).__ecx.ai.ui.blockRect((window as any).__ecx.store.getState().docs.root.blocks[0].id).top as number);
  const before = await top();
  await page.mouse.wheel(0, -4000);
  const btn = page.locator(".ecx-ai-follow");
  await expect(btn).toBeVisible();
  // Nút hiện trước khi cú cuộn của người dùng có tác dụng (Firefox): đợi trang đi rồi mới đo
  await expect.poll(top).toBeGreaterThan(before + 100);
  const y0 = await top();
  await page.waitForTimeout(500);
  expect(Math.abs((await top()) - y0)).toBeLessThan(2); // không kéo người dùng đi
  await btn.click();
  await expect(btn).toBeHidden();
  await done;
  const id = await lastId(page);
  await page.waitForTimeout(300);
  expect(await visible(page, id)).toBe(true);
});

test("màn hẹp: tấm chat che đáy không che khối AI đang sửa", async ({ page }) => {
  await openDoc(page, { width: 390, height: 800 });
  await page.evaluate(() => { const d = document.createElement("div"); d.setAttribute("data-ecx-ai-cover", ""); Object.assign(d.style, { position: "fixed", left: "0", right: "0", bottom: "0", height: "380px", background: "#fff", zIndex: "50" }); document.body.appendChild(d); });
  const r = await page.evaluate(() => Promise.race([(window as any).__ecx.ai.run([{ op: "block.insert", to: "end", type: "paragraph", text: "Đoạn cuối mới.", label: "Thêm đoạn" }]).then(() => "ok"),
    new Promise((res) => setTimeout(() => res({ paused: !!document.querySelector(".ecx-ai-pause"), ghost: document.querySelector("iframe")?.contentDocument?.querySelector(".ecx-ai-ghost")?.textContent, frame: !!(window as any).__ecx.ai.ui.canvasFrame }), 8000))]));
  expect(r).toBe("ok");
  expect(await visible(page, await lastId(page))).toBe(true);
});

test("Dừng giữa lúc viết dài: giữ phần đã viết, khối chưa hiện bỏ; một lần hoàn tác về như cũ", async ({ page }) => {
  await openDoc(page);
  const before = await page.evaluate(() => (window as any).__ecx.store.getState().docs.root.blocks.length);
  const r = await page.evaluate(() => {
    const ctrl = new AbortController();
    const md = "## Giờ mở cửa\n\n" + Array.from({ length: 6 }, (_, i) => `Đoạn mới ${i + 1} viết khá dài để còn đang gõ khi bấm dừng giữa chừng, chữ chạy dần dần.`).join("\n\n");
    const run = (window as any).__ecx.ai.run([{ op: "section.write", heading: "Giờ mở cửa", markdown: md }], { signal: ctrl.signal });
    // Dừng đúng lúc đang gõ đoạn mới thứ 2
    const f = () => { const g = document.querySelector("iframe")?.contentDocument?.querySelector(".ecx-ai-ghost"); if (g?.textContent?.startsWith("Đoạn mới 2")) ctrl.abort(); else requestAnimationFrame(f); };
    f();
    return run.then((x: any) => ({ applied: x.applied }));
  });
  expect(r.applied).toBe(1);
  const after = await page.evaluate(() => (window as any).__ecx.store.getState().docs.root.blocks.map((b: any) => (b.inline ?? []).map((n: any) => n.text ?? "").join("")));
  const fresh = after.filter((x: string) => x.startsWith("Đoạn mới"));
  expect(fresh.length).toBeGreaterThan(0);
  expect(fresh.length).toBeLessThan(6);
  expect(after.some((x: string) => x === "Mở cửa 7h–22h.")).toBe(false);
  await page.evaluate(() => (window as any).__ecx.store.undo());
  const undone = await page.evaluate(() => (window as any).__ecx.store.getState().docs.root.blocks.map((b: any) => (b.inline ?? []).map((n: any) => n.text ?? "").join("")));
  expect(undone.length).toBe(before);
  expect(undone.at(-1)).toBe("Mở cửa 7h–22h.");
});

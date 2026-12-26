// Dựng trang như người dùng thật (chỉ qua bảng chèn): khối chèn liên tiếp nằm cùng cấp, không lồng vào nhau; Slider căn giữa như khối khác; Image Overlay trống đọc được.
import { expect, test } from "@playwright/test";
import { canvas, open } from "./helpers";

async function insert(page: import("@playwright/test").Page, key: string, query: string) {
  const search = page.locator(".ecx-inserter-panel .ecx-search, .ecx-inserter-popover .ecx-search").first();
  if (!(await search.isVisible().catch(() => false))) await page.getByRole("button", { name: /Thêm khối/ }).first().click();
  await search.fill(query);
  await page.locator(`.ecx-inserter-popover [data-key="${key}"], .ecx-inserter-panel [data-key="${key}"]`).first().click();
  await page.waitForTimeout(900); // người dùng thật mất hơn thế mới chèn khối kế tiếp
  // Ô chọn mẫu: các bài dưới kiểm khối mặc định
  const skip = canvas(page).locator(".ecx-variation-skip");
  if (await skip.count()) { await skip.first().click(); await page.waitForTimeout(600); }
}
const tops = (page: import("@playwright/test").Page) => page.evaluate(() => (window as any).__ecx.store.getState().docs.root.blocks.map((b: any) => b.type));

test("chèn liên tiếp từ bảng chèn: Slider, Đánh giá, Countdown, Popup, Accordion, Gallery, Tabs nằm cùng cấp theo thứ tự (không lồng vào nhau)", async ({ page }) => {
  await open(page, "?doc=empty&content=1");
  const before = (await tops(page)).length;
  const steps: Array<[string, string, string]> = [["carousel/hero", "hero", "carousel"], ["testimonials", "danh gia", "testimonials"], ["countdown", "countdown", "countdown"], ["popup", "popup", "popup"], ["accordion", "accordion", "accordion"], ["gallery", "gallery", "gallery"], ["tabs", "tabs", "tabs"]];
  for (const [key, q] of steps) {
    await insert(page, key, q);
    const skip = page.frameLocator("iframe[data-ecx-canvas]").locator(".ecx-variation-skip").first();
    if (await skip.count()) { await skip.click(); await page.waitForTimeout(900); }
  }
  const t = await tops(page);
  expect(t.slice(before)).toEqual(steps.map((s) => s[2]));
});

test("chèn tiếp sau khi người dùng bấm sang chỗ khác: khối mới theo chỗ vừa bấm (không bị kéo về khối vừa chèn)", async ({ page }) => {
  await open(page, "?doc=empty&content=1");
  await insert(page, "popup", "popup");
  const before = (await tops(page)).length;
  // bấm vào đoạn văn đầu tiên của trang (chỗ khác) rồi chèn
  const firstPara = await page.evaluate(() => (window as any).__ecx.store.getState().docs.root.blocks.find((b: any) => b.type === "paragraph").id);
  await page.evaluate((i) => (window as any).__ecx.store.select([i]), firstPara);
  await page.waitForTimeout(200);
  await insert(page, "countdown", "countdown");
  const t = await tops(page);
  expect(t.length).toBe(before + 1);
  expect(t.indexOf("countdown")).toBeLessThan(t.indexOf("popup")); // chèn ngay sau đoạn văn đã chọn, trước Popup
});

test("Slider nằm giữa cột như các khối khác (lề trái / phải tự động), không dính trái", async ({ page }) => {
  const c = await open(page, "?doc=empty&content=1");
  await page.evaluate(() => { const s = (window as any).__ecx.store; s.insert("root", null, s.getState().docs.root.blocks.length, [{ id: "a1", type: "carousel", attrs: {}, content: [{ id: "g1", type: "group", attrs: {}, content: [{ id: "pp", type: "paragraph", attrs: {}, inline: [{ type: "text", text: "x" }] }] }] }, { id: "a3", type: "accordion", attrs: {}, content: [{ id: "d1", type: "details", attrs: { summary: "S" }, content: [{ id: "pr", type: "paragraph", attrs: {} }] }] }]); });
  await page.waitForTimeout(600);
  const left = (id: string) => c.locator(`[data-ecx-block="${id}"]`).evaluate((e) => Math.round(e.getBoundingClientRect().left));
  expect(Math.abs((await left("a1")) - (await left("a3")))).toBeLessThan(3);
});

test("Image Overlay chưa có ảnh: ô chọn ảnh và chữ không chồng lên nhau", async ({ page }) => {
  const c = await open(page, "?doc=empty&content=1");
  await insert(page, "imageOverlay", "overlay");
  const o = c.locator(".ecx-image-overlay").first();
  const pos = await o.locator(".ecx-image-overlay-body").evaluate((e) => getComputedStyle(e).position);
  expect(pos).toBe("static");
  const ph = await o.locator(".ecx-image-overlay-media").boundingBox(), title = await o.locator(".ecx-image-overlay-title").boundingBox();
  expect(title!.y).toBeGreaterThanOrEqual(ph!.y + ph!.height - 2); // chữ nằm dưới ô chọn ảnh
});

test("Đang chọn một mục danh sách: bảng Thêm khối vẫn liệt kê khối và khối mới nằm sau cả danh sách", async ({ page }) => {
  await open(page, "?empty=1&content=1");
  await page.evaluate(() => {
    const p = (id: string, t: string) => ({ id, type: "paragraph", attrs: {}, inline: [{ type: "text", text: t }] });
    const s = (window as any).__ecx.store;
    s.insert("root", null, 0, [{ id: "ol", type: "orderedList", attrs: {}, content: [{ id: "i1", type: "listItem", attrs: {}, content: [p("p1", "Một")] }, { id: "i2", type: "listItem", attrs: {}, content: [p("p2", "Hai")] }] }]);
    s.select(["i2"]);
  });
  await insert(page, "heading", "Tiêu đề");
  expect(await tops(page)).toEqual(["orderedList", "heading"]);
  expect(await page.evaluate(() => (window as any).__ecx.store.getState().docs.root.blocks[0].content.length)).toBe(2);
});

test("nhúng link ngoài danh sách: hỏi nguồn trước, từ chối thì không nhúng, đồng ý thì nhúng", async ({ page }) => {
  await page.goto("/?empty=1&content=1");
  await page.waitForFunction(() => (window as any).__ecx?.store);
  await page.evaluate(() => { const s = (window as any).__ecx.store; s.insert("root", null, 0, [{ id: "em", type: "embed", attrs: {}, children: [] }]); s.select(["em"]); (window as any).__allowAnswer = false; });
  const input = page.frameLocator("iframe[data-ecx-canvas]").locator("input[type=url]").first(); // ô dán link nằm trong khung soạn (iframe)
  await input.fill("https://example.com/widget");
  await input.press("Enter");
  expect(await page.evaluate(() => (window as any).__allowCalls)).toEqual([{ directive: "frame-src", origin: "https://example.com" }]);
  expect(await page.evaluate(() => (window as any).__ecx.store.block("em").attrs.url)).toBeFalsy();
  await page.evaluate(() => { (window as any).__allowAnswer = true; });
  // Bị từ chối thì ô "Địa chỉ" về trống (link bị gỡ) → nhập lại rồi mới đồng ý
  await input.fill("https://example.com/widget");
  await input.press("Enter");
  await expect.poll(() => page.evaluate(() => (window as any).__ecx.store.block("em").attrs.url)).toBe("https://example.com/widget");
});

test("chèn từ bảng: khối mới luôn nằm trong tầm nhìn, bảng phải đúng khối; trong Biểu mẫu vẫn chèn được khối khác", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 800 });
  const c = await open(page, "?doc=empty");
  await page.locator(".ecx-topbar button[aria-pressed]").first().or(page.getByRole("button", { name: /Thêm khối/ })).first().click();
  const search = page.locator(".ecx-inserter-panel .ecx-search");
  const add = async (key: string, word: string) => { await search.fill(word); await page.locator(`.ecx-inserter-panel .ecx-block-tile[data-key="${key}"]`).first().click(); await page.waitForTimeout(400); };
  const last = () => page.evaluate(() => { const l = (window as any).__ecx.store.getState().docs.root.blocks; return l[l.length - 1]; });
  for (const [key, word] of [["cover", "Ảnh bìa"], ["carousel", "Trình chiếu"], ["form", "Biểu mẫu"], ["progressBar", "Thanh tiến độ"], ["columns", "Bố cục hàng"]]) {
    await add(key, word);
    const b = await last();
    expect(b.type).toBe(key); // Thanh tiến độ ra sau Biểu mẫu, không kẹt trong nó
    const el = c.locator(`[data-ecx-block="${b.id}"]`);
    await expect(el).toBeInViewport({ ratio: 0.5 });
    if (key === "cover" || key === "carousel") expect(await page.evaluate(() => (window as any).__ecx.store.getState().selection.ids)).toEqual([b.id]);
    // Khối vừa chèn chưa ai chỉnh: không báo "(đã chỉnh)"
    await expect(page.locator(".ecx-inspector .ecx-preset-edited")).toHaveCount(0);
  }
});

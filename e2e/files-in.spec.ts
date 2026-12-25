import { expect, test, type FrameLocator, type Page } from "@playwright/test";
import { mod, open, shape, state, texts } from "./helpers";
import { at } from "./range-helpers";

/** Ảnh / tệp từ máy vào thẳng bài: dán ảnh chụp màn hình, kéo tệp thả vào giữa bài. */
const P1 = "Nội dung bài viết.", P2 = "Đoạn thứ hai.";
type F = [name: string, mime: string];
const paste = (c: FrameLocator, files: F[], data: Record<string, string> = {}) => c.locator("body").evaluate((_b, [fs, d]) => {
  const dt = new DataTransfer();
  for (const [k, v] of Object.entries(d)) dt.setData(k, v);
  for (const [n, t] of fs) dt.items.add(new File(["x"], n, { type: t }));
  const e = new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true });
  // Firefox bỏ clipboardData của sự kiện dựng tay
  if (!e.clipboardData?.types.length) Object.defineProperty(e, "clipboardData", { value: dt });
  (document.activeElement ?? document.body).dispatchEvent(e);
  return e.defaultPrevented;
}, [files, data] as const);
/** Kéo tệp tới điểm (px trong khung soạn) rồi thả; `drop` false = chỉ kéo qua. */
const dropAt = (c: FrameLocator, text: string, half: "top" | "bottom", files: F[], drop = true) => c.locator("[data-ecx-rich]", { hasText: text }).first().evaluate((el, [h, fs, d]) => {
  const r = el.getBoundingClientRect(), dt = new DataTransfer();
  for (const [n, t] of fs) dt.items.add(new File(["x"], n, { type: t }));
  const o = { dataTransfer: dt, bubbles: true, cancelable: true, clientX: r.x + 20, clientY: h === "top" ? r.y + 2 : r.bottom - 2 };
  const fire = (type: string) => { const e = new DragEvent(type, o); el.dispatchEvent(e); return e.defaultPrevented; };
  return [fire("dragover"), d ? fire("drop") : null];
}, [half, files, drop] as const);
const image = async (page: Page) => (await state(page)).docs.root.blocks.find((b: any) => b.type === "image");

test("dán ảnh vào đoạn trống → thành khối ảnh, đã tải lên thư viện; hoàn tác một lần là mất", async ({ page }) => {
  const c = await open(page, "?doc=post&media=1");
  const p = await at(c, P2, P2.length);
  await page.mouse.click(p.x, p.y);
  await page.keyboard.press("Enter");
  expect(await paste(c, [["chup-man-hinh.png", "image/png"]])).toBe(true);
  await expect.poll(() => shape(page)).toEqual(["heading", "paragraph", "paragraph", "image"]);
  expect(await image(page)).toMatchObject({ attrs: { mediaId: 100, src: expect.stringContaining("sample.svg") } });
  expect(await page.evaluate(() => (window as any).__ecx.uploads)).toEqual(["chup-man-hinh.png"]);
  await page.keyboard.press(`${mod}+z`);
  await expect.poll(() => shape(page)).toEqual(["heading", "paragraph", "paragraph", "paragraph"]);
});

test("dán ảnh khi đang ở giữa đoạn có chữ → ảnh nằm sau đoạn, chữ còn nguyên", async ({ page }) => {
  const c = await open(page, "?doc=post&media=1");
  const p = await at(c, P1, 4);
  await page.mouse.click(p.x, p.y);
  await paste(c, [["a.png", "image/png"]]);
  await expect.poll(() => shape(page)).toEqual(["heading", "paragraph", "image", "paragraph"]);
  expect(await texts(page)).toEqual(["heading:Tiêu đề bài", `paragraph:${P1}`, `paragraph:${P2}`]);
});

test("dán từ Word / Excel (có chữ kèm ảnh chụp của chữ) → vẫn lấy chữ, không tải ảnh", async ({ page }) => {
  const c = await open(page, "?doc=post&media=1");
  const p = await at(c, P2, P2.length);
  await page.mouse.click(p.x, p.y);
  await paste(c, [["image.png", "image/png"]], { "text/html": "<p> từ Word</p>", "text/plain": " từ Word" });
  await expect.poll(async () => (await texts(page)).join("|")).toContain("từ Word");
  expect(await page.evaluate(() => (window as any).__ecx.uploads)).toEqual([]);
  expect(await image(page)).toBeUndefined();
});

test("kéo ảnh từ máy thả giữa hai đoạn: có vạch chỉ chỗ, ảnh vào đúng chỗ", async ({ page }) => {
  const c = await open(page, "?doc=post&media=1");
  await dropAt(c, P2, "top", [["a.png", "image/png"]], false);
  await expect(page.locator(".ecx-drop-line, .ecx-drop-indicator").first()).toBeVisible();
  expect(await dropAt(c, P2, "top", [["a.png", "image/png"]])).toEqual([true, true]);
  await expect.poll(() => shape(page)).toEqual(["heading", "paragraph", "image", "paragraph"]);
  await expect(page.locator(".ecx-drop-line, .ecx-drop-indicator")).toHaveCount(0);
});

test("thả nhiều ảnh → một Gallery; tệp PDF → khối Tệp; video → khối Video", async ({ page }) => {
  const c = await open(page, "?doc=post&media=1");
  await dropAt(c, P2, "bottom", [["a.png", "image/png"], ["b.jpg", "image/jpeg"], ["bang-gia.pdf", "application/pdf"], ["c.mp4", "video/mp4"]]);
  await expect.poll(() => shape(page)).toEqual(["heading", "paragraph", "paragraph", "gallery", "file", "video"]);
  expect((await state(page)).docs.root.blocks[3].attrs.images).toHaveLength(2);
});

test("website không cho tải lên: thả tệp không làm trình duyệt mở tệp đè lên trang, bài giữ nguyên", async ({ page }) => {
  const c = await open(page, "?doc=post");
  expect(await dropAt(c, P2, "top", [["a.png", "image/png"]])).toEqual([true, true]);
  // Thả trượt ra ngoài khung soạn (bảng bên phải) cũng vậy
  const out = await page.locator(".ecx-editor").evaluate((el) => {
    const dt = new DataTransfer(); dt.items.add(new File(["x"], "a.png", { type: "image/png" }));
    return ["dragover", "drop"].map((t) => { const e = new DragEvent(t, { dataTransfer: dt, bubbles: true, cancelable: true }); el.dispatchEvent(e); return e.defaultPrevented; });
  });
  expect(out).toEqual([true, true]);
  expect(await shape(page)).toEqual(["heading", "paragraph", "paragraph"]);
});

test("dán đường dẫn YouTube vào đoạn trống → chỉ có video, không thừa dòng chữ đường dẫn", async ({ page }) => {
  const c = await open(page, "?doc=post");
  const p = await at(c, P2, P2.length);
  await page.mouse.click(p.x, p.y);
  await page.keyboard.press("Enter");
  await paste(c, [], { "text/plain": "https://www.youtube.com/watch?v=dQw4w9WgXcQ" });
  await expect.poll(() => shape(page)).toEqual(["heading", "paragraph", "paragraph", "embed"]);
  await page.waitForTimeout(200);
  expect(await shape(page)).toEqual(["heading", "paragraph", "paragraph", "embed"]);
});

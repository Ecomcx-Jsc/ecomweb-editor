import { expect, test } from "@playwright/test";
import { clickEnd, open, state, texts } from "./helpers";

/** Gắn dữ liệu: chọn nguồn ở bảng cài đặt → khung soạn hiện giá trị xem trước, không sửa tay; bỏ gắn → gõ lại được. */
const panel = (page: import("@playwright/test").Page) => page.locator("details.ecx-bindings");

test.describe("gắn dữ liệu", () => {
  test("tiêu đề gắn với tiêu đề bài: xem trước giá trị mẫu, không gõ được, lưu attrs.bindings; bỏ gắn trả lại chữ cũ", async ({ page }) => {
    const c = await open(page, "?doc=post");
    await clickEnd(c, "Tiêu đề bài");
    await panel(page).locator("summary").click();
    await expect(panel(page)).toContainText("Ví dụ:"); // có câu ví dụ giải thích khi nào dùng
    await page.getByLabel("Nội dung: lấy từ").selectOption("core/post");
    await expect(page.getByLabel("Nội dung: mục")).toHaveValue("title");
    expect((await state(page)).docs.root.blocks[0].attrs.bindings).toEqual({ content: { source: "core/post", args: { field: "title" } } });
    const bound = c.locator("h2[data-ecx-bound]");
    await expect(bound).toHaveText("Bài viết mẫu");
    await expect(bound).toHaveAttribute("title", "Bài đang xem › Tiêu đề");
    await expect(bound).toHaveAttribute("data-ecx-bound-label", "Tự động"); // nhãn nhỏ ở góc khối: nhìn là biết chữ lấy tự động
    await expect(c.locator("h2 [contenteditable]")).toHaveCount(0);
    await page.getByLabel("Nội dung: mục").selectOption("author");
    await expect(bound).toHaveText("Admin");
    // Chỉ gợi ý trường hợp loại: ô chữ không nhận ảnh / liên kết
    const values = await page.getByLabel("Nội dung: mục").locator("option").evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value));
    expect(values).toContain("title");
    expect(values).not.toContain("featuredImage");
    expect(values).not.toContain("link");
    // Chưa có dữ liệu thật → hiện giá trị MẪU đúng kiểu (không phải tên nguồn trong ngoặc vuông)
    await page.getByLabel("Nội dung: lấy từ").selectOption("core/site");
    await page.getByLabel("Nội dung: mục").selectOption("tagline");
    await expect(bound).toHaveText(/\S/);
    await expect(bound).not.toHaveText(/^\[/);
    await page.getByRole("button", { name: "Bỏ gắn" }).click();
    expect((await state(page)).docs.root.blocks[0].attrs.bindings).toBeUndefined();
    await clickEnd(c, "Tiêu đề bài");
    await page.keyboard.type("!");
    expect((await texts(page))[0]).toBe("heading:Tiêu đề bài!");
  });

  test("trường meta: nhập khoá, chỉ giữ ký tự hợp lệ; hoàn tác bỏ việc gắn", async ({ page }) => {
    const c = await open(page, "?doc=post");
    await clickEnd(c, "Nội dung bài viết.");
    await panel(page).locator("summary").click();
    await page.getByLabel("Nội dung: lấy từ").selectOption("core/post-meta");
    await page.getByLabel("Nội dung: key").fill("gia ban<>");
    expect((await state(page)).docs.root.blocks[1].attrs.bindings).toEqual({ content: { source: "core/post-meta", args: { key: "giaban" } } });
    await expect(c.locator("p[data-ecx-bound]")).toHaveText("{giaban}");
    const undo = page.locator(".ecx-topbar").getByRole("button", { name: "Hoàn tác" });
    for (let i = 0; i < 12 && (await state(page)).docs.root.blocks[1].attrs.bindings; i++) await undo.click();
    expect((await state(page)).docs.root.blocks[1].attrs.bindings).toBeUndefined();
    await expect(c.locator("[data-ecx-rich]", { hasText: "Nội dung bài viết." })).toBeVisible();
  });

  test("nguồn của plugin (registerBindingSource) xuất hiện và xem trước bất đồng bộ; nút gắn chữ", async ({ page }) => {
    const c = await open(page, "?doc=rich&plugin=1");
    const btn = c.locator(".ecx-button [data-ecx-rich]").first();
    test.skip(!(await btn.count()), "playground không có khối nút");
    await btn.click();
    await panel(page).locator("summary").click();
    await page.getByLabel("Chữ: lấy từ").selectOption("acme/product");
    await expect(c.locator(".ecx-button [data-ecx-bound]").first()).toHaveText("199.000 ₫");
    await page.getByLabel("Chữ: mục").selectOption("stock");
    await expect(c.locator(".ecx-button [data-ecx-bound]").first()).toHaveText("12 cái");
  });
});

test("ảnh gắn ảnh đại diện của bài: chưa có ảnh mẫu → khung chờ ghi tên nguồn; mô tả ảnh gắn tiêu đề", async ({ page }) => {
  const c = await open(page, "?doc=rich");
  await c.locator("img[data-type=image], figure.ecx-image img").click();
  await panel(page).locator("summary").click();
  await page.getByLabel("Mô tả ảnh: lấy từ").selectOption("core/post");
  await expect(c.locator("img[data-type=image], figure.ecx-image img")).toHaveAttribute("alt", "Bài viết mẫu");
  await page.getByLabel("Ảnh: lấy từ", { exact: true }).selectOption("core/post");
  await page.getByLabel("Ảnh: mục", { exact: true }).selectOption("featuredImage");
  await expect(c.locator(".ecx-ph-bound")).toContainText("Lấy tự động từ dữ liệu");
  await expect(c.locator(".ecx-ph-bound")).toContainText("Bài đang xem › Ảnh đại diện");
  const img = (await state(page)).docs.root.blocks.find((b: { type: string }) => b.type === "image");
  expect(img.attrs.bindings).toEqual({ alt: { source: "core/post", args: { field: "title" } }, src: { source: "core/post", args: { field: "featuredImage" } } });
  expect(img.attrs.src).toContain("sample.svg");
});

test("gắn ngày: có ô chọn kiểu ngày; mọi ô chữ có ô 'nếu trống thì hiện' — lưu vào args, xoá thì bỏ", async ({ page }) => {
  const c = await open(page, "?doc=bind&post=1");
  await c.locator("[data-ecx-bound]").nth(2).click(); // dòng ngày
  // mục đã tự mở vì khối đã gắn dữ liệu — không bấm lại (sẽ đóng)
  const fmt = page.getByLabel("Nội dung: Kiểu ngày");
  await expect(fmt).toHaveCount(1);
  await fmt.selectOption("long");
  await page.getByLabel("Nội dung: Nếu trống thì hiện chữ này…").fill("Chưa rõ");
  const find = async () => (await state(page)).docs.root.blocks.flatMap(function w(b: any): any[] { return [b, ...(b.content ?? []).flatMap(w)]; }).find((b: any) => b.attrs?.bindings?.content?.args?.field === "date");
  expect((await find()).attrs.bindings.content.args).toMatchObject({ field: "date", format: "long", fallback: "Chưa rõ" });
  await fmt.selectOption("");
  await page.getByLabel("Nội dung: Nếu trống thì hiện chữ này…").fill("");
  expect((await find()).attrs.bindings.content.args).toEqual({ field: "date" });
});

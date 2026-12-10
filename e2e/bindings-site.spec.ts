import { expect, test } from "@playwright/test";
import { renderToStaticMarkup } from "react-dom/server";
import { CORE_BINDING_SOURCES } from "../../sdk/packages/theme-sdk/src/bindings";
import { canvas } from "./helpers";
import { loadSiteRenderer } from "./site-render";

/**
 * Đường đi đầy đủ của "Lấy nội dung tự động": nội dung do TRÌNH SOẠN lưu (mẫu bài viết gắn dữ liệu) → bộ vẽ website thật của theme-sdk
 * kèm dữ liệu của một bài thật → mỗi bài ra giá trị riêng của nó, không còn chữ giữ chỗ gõ tay.
 */
const site = { title: "Cửa hàng", tagline: "", url: "https://example.com", locale: "vi" } as never;
const post = (n: number) => ({
  id: n, title: `Bài số ${n} — hướng dẫn`, excerpt: `Tóm tắt riêng của bài ${n}`, link: `/bai-${n}`, locale: "vi", slug: `bai-${n}`,
  publishedAt: `2026-12-0${n}T08:00:00Z`, author: { name: `Tác giả ${n}` }, featuredMedia: { url: `https://example.com/anh-${n}.jpg`, alt: `Ảnh ${n}` },
});

test("nội dung gắn dữ liệu do trình soạn lưu → website vẽ đúng giá trị của từng bài", async ({ page }) => {
  await page.goto("/?doc=bind");
  await expect(canvas(page).locator(".ecx-canvas-root")).toBeVisible();
  await page.waitForTimeout(500);
  const saved = await page.evaluate(() => (window as unknown as { __ecx: { content(): unknown } }).__ecx.content());
  // Nội dung lưu giữ nguyên liên kết gắn dữ liệu (không đóng cứng giá trị xem trước)
  expect(JSON.stringify(saved)).toContain('"source":"core/post"');

  const renderContent = await loadSiteRenderer();
  const renderFor = async (n: number) => renderToStaticMarkup(await renderContent(saved, {
    site, resolve: { shortcode: async () => null, block: async () => null },
    binding: async (source: string, args: Record<string, string | number | boolean>) => CORE_BINDING_SOURCES[source]?.(args, { site, post: post(n) as never }),
  } as never) as never);

  const one = await renderFor(1), two = await renderFor(2);
  for (const [n, html] of [[1, one], [2, two]] as const) {
    expect(html).toContain(`<h1`); expect(html).toContain(`Bài số ${n} — hướng dẫn`);
    expect(html).toContain(`Tác giả ${n}`);
    expect(html).toContain(`https://example.com/anh-${n}.jpg`);
    expect(html).toContain(`alt="Bài số ${n} — hướng dẫn"`);
    expect(html).toContain(`Tóm tắt riêng của bài ${n}`);
    expect(html).toContain(new Date(`2026-12-0${n}T08:00:00Z`).toLocaleDateString("vi"));
    // Chữ giữ chỗ gõ tay trong mẫu không được lọt ra website
    expect(html).not.toMatch(/>(Tiêu đề|Tác giả|Ngày|Tóm tắt)</);
  }
  expect(one).not.toContain("Bài số 2"); expect(two).not.toContain("Bài số 1 ");
});

test("bài thiếu dữ liệu (không ảnh đại diện, không tóm tắt): khối gắn dữ liệu không vẽ chữ giữ chỗ", async ({ page }) => {
  await page.goto("/?doc=bind");
  await expect(canvas(page).locator(".ecx-canvas-root")).toBeVisible();
  await page.waitForTimeout(500);
  const saved = await page.evaluate(() => (window as unknown as { __ecx: { content(): unknown } }).__ecx.content());
  const renderContent = await loadSiteRenderer();
  const bare = { id: 9, title: "Chỉ có tiêu đề", locale: "vi", link: "/x" };
  const html = renderToStaticMarkup(await renderContent(saved, {
    site, resolve: { shortcode: async () => null, block: async () => null },
    binding: async (source: string, args: Record<string, string | number | boolean>) => CORE_BINDING_SOURCES[source]?.(args, { site, post: bare as never }),
  } as never) as never);
  expect(html).toContain("Chỉ có tiêu đề");
  expect(html).not.toContain("<img src=\"\"");
});

test("kiểu ngày và chữ dự phòng: ngày hiện theo kiểu đã chọn; trống thì hiện chữ dự phòng, không có dự phòng thì giữ chữ gõ tay", async () => {
  const renderContent = await loadSiteRenderer();
  const bound = (args: Record<string, unknown>, text = "gõ tay") => ({ type: "paragraph", attrs: { bindings: { content: { source: "core/post", args } } }, content: [{ type: "text", text }] });
  const content = { version: 1, blocks: [{ type: "richtext", data: { type: "doc", content: [
    bound({ field: "date", format: "numeric" }), bound({ field: "date", format: "long" }), bound({ field: "date" }),
    bound({ field: "excerpt", fallback: "Chưa có tóm tắt" }, "chữ cũ"), bound({ field: "excerpt" }, "chữ cũ 2"),
  ] } }] };
  const run = async (p: unknown) => renderToStaticMarkup(await renderContent(content, {
    site, resolve: { shortcode: async () => null, block: async () => null },
    binding: async (source: string, args: Record<string, string | number | boolean>) => CORE_BINDING_SOURCES[source]?.(args, { site, post: p as never }),
  } as never) as never);
  const html = await run({ ...post(5), excerpt: undefined });
  expect(html).toContain("05/12/2026");
  expect(html).toMatch(/5 tháng 12/);
  expect(html).toContain("Chưa có tóm tắt");
  expect(html).toContain("chữ cũ 2"); // không dự phòng → giữ chữ gõ tay như trước
  expect(html).not.toContain("chữ cũ<");
  const full = await run(post(5));
  expect(full).toContain("Tóm tắt riêng của bài 5"); expect(full).not.toContain("Chưa có tóm tắt");
});

import { expect, test, type Page } from "@playwright/test";
import { open } from "./helpers";

/**
 * 1.44: nơi dùng editor ẩn bớt mục / ô của bảng tinh chỉnh bằng mã (host.controls.hide) — không khai thì hiện đủ như cũ.
 * ECX_SHOTS=<thư mục> → lưu ảnh chụp tab Kiểu dáng / Nâng cao trước và sau khi ẩn.
 */
const insert = (page: Page, nodes: unknown[]) => page.evaluate((n) => { const s = (window as any).__ecx.store; s.insert("root", null, 0, n, { select: true }); }, nodes);
const shot = async (page: Page, name: string) => { if (process.env.ECX_SHOTS) await page.locator(".ecx-inspector").screenshot({ path: `${process.env.ECX_SHOTS}/${name}.png` }); };
const insp = (page: Page) => page.locator(".ecx-inspector");
const group = { id: "g1", type: "group", attrs: {}, content: [{ id: "g1p", type: "paragraph", attrs: {}, inline: [{ type: "text", text: "Trong nhóm" }] }] };
const HIDE = "overlay,customCss,audience,schedule,backdrop,place,transform,writingMode,textGradient,linkHover,zIndex,grow,order,anchor,className";

async function tabs(page: Page, query: string, tag: string) {
  await open(page, `?doc=post${query}`);
  await insert(page, [group]);
  await page.evaluate(() => (window as any).__ecx.store.select(["g1"]));
  await insp(page).getByRole("tab", { name: "Kiểu dáng" }).click();
  await insp(page).getByText("Kiểu chữ", { exact: true }).click(); // mở mục Kiểu chữ (có Hướng chữ ở phần thêm)
  await shot(page, `${tag}-style`);
  const style = await insp(page).innerText();
  await insp(page).getByRole("tab", { name: "Nâng cao" }).click();
  await shot(page, `${tag}-advanced`);
  return { style, advanced: await insp(page).innerText() };
}

test("không khai: bảng tinh chỉnh hiện đủ mục web", async ({ page }) => {
  const { style, advanced } = await tabs(page, "", "full");
  expect(style).toContain("Lớp phủ nền");
  for (const t of ["CSS riêng của khối", "Ai xem được", "Lịch hiển thị", "Kính mờ"]) expect(advanced).toContain(t);
});

test("khai host.controls.hide: các mục / ô đó biến mất, mục còn lại vẫn dùng được, giá trị khối giữ nguyên", async ({ page }) => {
  const { style, advanced } = await tabs(page, `&hide=${HIDE}`, "hidden");
  expect(style).not.toContain("Lớp phủ nền");
  expect(style).toContain("Nền");
  expect(style).toContain("Viền");
  for (const t of ["CSS riêng của khối", "Ai xem được", "Lịch hiển thị", "Kính mờ", "Z-index"]) expect(advanced).not.toContain(t);
  expect(advanced).toContain("Khoảng cách");
  // Ô Neo / Class bị ẩn cả hai → không còn mục Nâng cao rỗng
  await expect(insp(page).getByLabel(/Neo|Anchor/)).toHaveCount(0);
});

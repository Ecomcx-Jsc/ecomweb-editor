import { expect, test, type Page } from "@playwright/test";
import { open, state, mod } from "./helpers";

/** fix20: thuộc tính kiểu dáng tách theo khổ — giữ đủ 3 giá trị khi đổi khổ, Đặt lại chỉ xoá khổ đang chọn, ⌘Z từng bước. */
const insert = (page: Page, nodes: unknown[]) => page.evaluate((n) => { (window as any).__ecx.store.insert("root", null, 0, n, { select: true }); }, nodes);
const block = async (page: Page, id: string) => {
  const find = (list: any[]): any => { for (const b of list) { if (b.id === id) return b; const x = b.content && find(b.content); if (x) return x; } };
  return find((await state(page)).docs.root.blocks);
};
const dev = (page: Page, name: "Máy tính" | "Máy tính bảng" | "Điện thoại") => page.getByRole("button", { name, exact: true }).click();
const setup = async (page: Page, style: unknown = {}) => {
  await open(page, "?doc=post");
  await insert(page, [{ id: "g1", type: "group", attrs: { style }, content: [{ id: "g1p", type: "paragraph", attrs: {}, inline: [{ type: "text", text: "Nội dung" }] }] }]);
  await page.evaluate(() => (window as any).__ecx.store.select(["g1"]));
  await page.locator(".ecx-inspector").getByRole("tab", { name: "Kiểu dáng" }).click();
};

test("bo góc: Máy tính / Máy tính bảng / Điện thoại giữ 3 giá trị; Đặt lại ở khổ nào chỉ xoá khổ đó", async ({ page }) => {
  await setup(page, { radius: "4px", color: { background: "#eeeeee" } });
  const insp = page.locator(".ecx-inspector");
  const radius = () => insp.getByRole("spinbutton", { name: "Bo góc", exact: true });
  await dev(page, "Máy tính bảng");
  await radius().fill("10"); await radius().press("Tab");
  await dev(page, "Điện thoại");
  await radius().fill("20"); await radius().press("Tab");
  expect((await block(page, "g1")).attrs.style.radius).toEqual({ base: "4px", tablet: "10px", mobile: "20px" });
  await dev(page, "Máy tính bảng");
  await expect(radius()).toHaveValue(/10/);
  await dev(page, "Máy tính");
  await expect(radius()).toHaveValue(/4/);
  // Đặt lại ở Điện thoại: chỉ khổ đó, màu nền dùng chung ở mục khác không đổi
  await dev(page, "Điện thoại");
  await insp.locator(".ecx-style-row", { hasText: "Bo góc" }).getByRole("button", { name: /Đặt lại/ }).click();
  const s = (await block(page, "g1")).attrs.style;
  expect(s.radius).toEqual({ base: "4px", tablet: "10px" });
  expect(s.color.background).toBe("#eeeeee");
});

test("giá trị đơn cũ (không theo khổ) vẫn hiện ở Máy tính và làm giá trị kế thừa ở khổ nhỏ", async ({ page }) => {
  await setup(page, { radius: "6px", fontWeight: "700" });
  const insp = page.locator(".ecx-inspector");
  await expect(insp.getByRole("spinbutton", { name: "Bo góc", exact: true })).toHaveValue(/6/);
  await dev(page, "Điện thoại");
  await expect(insp.getByRole("spinbutton", { name: "Bo góc", exact: true })).toHaveValue(/6/); // kế thừa (mờ)
  expect((await block(page, "g1")).attrs.style.radius).toBe("6px"); // chưa đặt riêng → dữ liệu không đổi
});

test("hoàn tác: mỗi thay đổi theo khổ là một bước riêng, không xoá khối", async ({ page }) => {
  await setup(page, { radius: "4px" });
  const insp = page.locator(".ecx-inspector");
  const radius = () => insp.getByRole("spinbutton", { name: "Bo góc", exact: true });
  await dev(page, "Máy tính bảng");
  await radius().fill("10"); await radius().press("Tab");
  await dev(page, "Điện thoại");
  await radius().fill("20"); await radius().press("Tab");
  await page.locator("body").click({ position: { x: 5, y: 5 } }).catch(() => {});
  await page.getByRole("button", { name: "Hoàn tác" }).first().click();
  expect((await block(page, "g1")).attrs.style.radius).toEqual({ base: "4px", tablet: "10px" });
  await page.getByRole("button", { name: "Hoàn tác" }).first().click();
  expect((await block(page, "g1")).attrs.style.radius).toBe("4px");
  expect(await block(page, "g1")).toBeTruthy();
  void mod;
});

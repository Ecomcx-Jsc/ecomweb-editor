import { expect, test, type Locator, type Page } from "@playwright/test";
import { canvas, open } from "./helpers";

/**
 * Bảng cài đặt cho người không rành công nghệ: ở khung 1440×900, thứ hay dùng của mỗi khối nhìn thấy được mà không cuộn,
 * sau nhiều nhất một lần bấm thẻ. Ô trống hiện mờ giá trị đang dùng trên trang và không ghi vào bài.
 */
test.use({ viewport: { width: 1440, height: 900 } });

const insp = (page: Page) => page.locator(".ecx-inspector");
const key = (page: Page, k: string) => insp(page).locator(`[data-ecx-key="${k}"]`).first();
const color = (page: Page, name: string) => insp(page).getByRole("button", { name: new RegExp(`^${name}`) }).first();
const corner = (page: Page) => insp(page).getByRole("spinbutton", { name: "Bo góc", exact: true }).first();
const tab = (page: Page, name: "Cài đặt" | "Kiểu dáng") => insp(page).getByRole("tab", { name, exact: true }).click();

/** Chèn một khối mẫu của loại này rồi chọn nó. */
async function add(page: Page, type: string) {
  await open(page, "?doc=post");
  await page.waitForFunction(() => !!(window as any).__ecx?.ai);
  const id = await page.evaluate(async (type) => {
    const x = (window as any).__ecx, k = await x.ai.contract();
    const row = k.contractCommands().find((r: any) => r.op === "block.set" && r.blockType === type);
    x.store.commit("root", row.make());
    x.store.select([row.command.id]);
    return row.command.id as string;
  }, type);
  await expect(insp(page)).toHaveAttribute("data-ecx-block", id);
  return id;
}

async function inView(page: Page, items: Record<string, Locator>) {
  for (const [name, loc] of Object.entries(items)) {
    await expect(loc, name).toBeVisible();
    await expect(loc, `${name} phải thấy được mà không cuộn`).toBeInViewport({ ratio: 0.9 });
  }
}

type Case = { settings?(page: Page): Record<string, Locator>; style?(page: Page): Record<string, Locator> };
const typo = (page: Page) => ({ "màu chữ": color(page, "Chữ"), "cỡ": key(page, "fontSize"), "đậm": key(page, "fontWeight"), "căn": key(page, "textAlign") });
const CASES: Record<string, Case> = {
  button: {
    settings: (p) => ({ "chữ": key(p, "text"), "liên kết": key(p, "href") }),
    style: (p) => ({ "màu nền": color(p, "Nền"), "màu chữ": color(p, "Màu chữ"), "cỡ": key(p, "fontSize"), "bo góc": corner(p) }),
  },
  image: {
    settings: (p) => ({ "chọn ảnh": key(p, "src"), "cỡ hiển thị": key(p, "size"), "căn": key(p, "align"), "chú thích": key(p, "caption"), "liên kết": key(p, "href"), "phóng to": key(p, "lightbox") }),
    style: (p) => ({ "bo góc": corner(p) }),
  },
  paragraph: { style: typo },
  heading: { settings: (p) => ({ "cấp": key(p, "level") }), style: typo },
  columns: { settings: (p) => ({ "số cột": key(p, "columns"), "tỉ lệ": insp(p).locator(".ecx-layout-thumbs"), "khoảng cách": key(p, "columnsGap"), "trên điện thoại": key(p, "columnsDirection") }) },
  table: {
    settings: (p) => ({ "chú thích": key(p, "caption"), "kẻ sọc": key(p, "striped"), "đường kẻ": key(p, "lines"), "độ thoáng": key(p, "density") }),
    style: (p) => ({ "nền tiêu đề": color(p, "Nền hàng tiêu đề"), "chữ tiêu đề": color(p, "Chữ hàng tiêu đề"), "chữ trong ô": color(p, "Chữ trong ô"), "hàng xen kẽ": color(p, "Màu hàng xen kẽ") }),
  },
  bulletList: {
    settings: (p) => ({ "dấu đầu dòng": key(p, "listMarker"), "chia cột": key(p, "listColumns") }),
    style: (p) => ({ "màu chữ": color(p, "Chữ"), "màu dấu": color(p, "Màu dấu"), "khoảng giữa mục": key(p, "listGap") }),
  },
  group: {
    settings: (p) => ({ "độ rộng": insp(p).getByText("Độ rộng khối"), "khoảng cách trong": key(p, "padding") }),
    style: (p) => ({ "nền": key(p, "background"), "màu chữ": color(p, "Chữ") }),
  },
  tabs: {
    settings: (p) => ({ "căn tiêu đề": key(p, "tabsAlign"), "trên điện thoại": key(p, "mobileAccordion") }),
    style: (p) => ({ "màu chữ tab": color(p, "Màu chữ"), "nền tab": color(p, "Nền"), "cỡ": key(p, "fontSize") }),
  },
  accordion: {
    settings: (p) => ({ "mở nhiều mục": key(p, "multiple"), "icon": key(p, "icon"), "mở sẵn": key(p, "startOpen") }),
    style: (p) => ({ "màu tiêu đề": color(p, "Màu chữ"), "nền": color(p, "Nền"), "cỡ": key(p, "fontSize") }),
  },
};

for (const [type, c] of Object.entries(CASES)) {
  test(`${type}: thứ hay dùng không phải cuộn`, async ({ page }) => {
    await add(page, type);
    if (c.settings) await inView(page, c.settings(page));
    if (c.style) { await tab(page, "Kiểu dáng"); await inView(page, c.style(page)); }
  });
}

test("nút: thẻ Kiểu dáng vừa mở không quá 45 ô; độ đậm hiện chữ, ô ít dùng nằm sau Thêm tuỳ chọn", async ({ page }) => {
  await add(page, "button");
  await tab(page, "Kiểu dáng");
  await expect(key(page, "fontSize")).toBeVisible();
  expect(await insp(page).locator('[role=tabpanel] :is(input, select, textarea, button):visible').count()).toBeLessThanOrEqual(45);
  await expect(key(page, "fontWeight").getByRole("radio")).toHaveText(["Thường", "Vừa", "Hơi đậm", "Đậm", "Rất đậm"]);
  await expect(key(page, "lineHeight")).toHaveCount(0);
  await insp(page).getByRole("button", { name: "Thêm tuỳ chọn" }).first().click();
  await expect(key(page, "lineHeight")).toBeVisible();
});

test("ô ít dùng đã có giá trị thì tự hiện", async ({ page }) => {
  const id = await add(page, "image");
  await expect(key(page, "title")).toHaveCount(0);
  await page.evaluate((id) => (window as any).__ecx.store.setAttrs([id], { title: "Ảnh quán" }), id);
  await expect(key(page, "title")).toBeVisible();
});

test("ô trống hiện mờ giá trị đang dùng, thanh kéo đứng đúng chỗ, bài không đổi", async ({ page }) => {
  const id = await add(page, "button");
  const attrs = () => page.evaluate((id) => JSON.stringify((window as any).__ecx.store.block(id).attrs), id);
  const before = await attrs();
  await tab(page, "Kiểu dáng");
  const size = await canvas(page).locator(`[data-ecx-block="${id}"]`).first().evaluate((a) => String(Math.round(parseFloat(getComputedStyle(a).fontSize) * 10) / 10));
  const box = key(page, "fontSize").getByRole("spinbutton");
  await expect(box).toHaveAttribute("placeholder", size);
  await expect(box).toHaveValue("");
  await expect(key(page, "fontSize").getByRole("slider")).toHaveValue(String(Math.round(Number(size))));
  expect(await attrs()).toBe(before);
});

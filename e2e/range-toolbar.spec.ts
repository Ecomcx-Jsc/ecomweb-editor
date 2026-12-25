import { expect, test, type Page } from "@playwright/test";
import { mod, open, shape, showToolbar, state, texts } from "./helpers";
import { at, drag, rich } from "./range-helpers";

/** Ca B (thanh công cụ, chuột phải). Khối chữ của ?doc=post: 0 tiêu đề, 1 và 2 đoạn văn. */
const H = "Tiêu đề bài", P1 = "Nội dung bài viết.", P2 = "Đoạn thứ hai.";
const bar = (page: Page) => page.locator(".ecx-toolbar[data-range]");
const tool = (page: Page, name: string | RegExp) => bar(page).getByRole("button", { name });
const blocks = (page: Page) => page.evaluate(() => {
  const out: string[] = [];
  const walk = (list: any[]) => list.forEach((b) => {
    if (b.inline) out.push(`${b.type}${b.attrs.textAlign ? `@${b.attrs.textAlign}` : ""}:` + b.inline.map((n: any) => `${n.text}${n.marks ? `[${n.marks.map((m: any) => m.type + (m.attrs ? `=${Object.values(m.attrs)[0]}` : ""))}]` : ""}`).join("|"));
    if (b.content) walk(b.content);
  });
  walk((window as any).__ecx.store.getState().docs.root.blocks);
  return out;
});
const PLAIN = [`heading:${H}`, `paragraph:${P1}`, `paragraph:${P2}`];

/** Bôi đen từ giữa tiêu đề (ký tự 6) tới giữa đoạn cuối (ký tự 4). */
async function select(page: Page) {
  const c = await open(page, "?doc=post");
  await drag(page, await at(c, H, 6), await at(c, P2, 4));
  await showToolbar(page);
  return c;
}
const marked = (mark: string) => [`heading:${H.slice(0, 6)}|${H.slice(6)}[${mark}]`, `paragraph:${P1}[${mark}]`, `paragraph:${P2.slice(0, 4)}[${mark}]|${P2.slice(4)}`];

test("B1 thanh định dạng hiện gần vùng chọn, không che chữ đã chọn", async ({ page }) => {
  const c = await select(page);
  await expect(bar(page)).toBeVisible();
  const t = (await bar(page).boundingBox())!;
  const first = (await rich(c, H).boundingBox())!, last = (await rich(c, P2).boundingBox())!;
  const clear = t.y + t.height <= first.y + 1 || t.y >= last.y + last.height - 1;
  expect(clear).toBe(true);
  expect(Math.min(Math.abs(t.y + t.height - first.y), Math.abs(t.y - last.y - last.height))).toBeLessThan(60);
});

test("B2 đậm / nghiêng / gạch chân: đúng phần chữ ở khối đầu, giữa, cuối; vùng chọn còn; hoàn tác một lần", async ({ page }) => {
  await select(page);
  for (const [name, mark] of [[/^(Đậm)/, "bold"], [/^(Nghiêng|In nghiêng)/, "italic"], [/^Gạch chân/, "underline"]] as const) {
    await tool(page, name).click();
    expect(await blocks(page)).toEqual(marked(mark));
    await expect(tool(page, name)).toHaveAttribute("aria-pressed", "true");
    expect((await state(page)).range).not.toBeNull();
    await page.keyboard.press(`${mod}+z`);
    expect(await blocks(page)).toEqual(PLAIN);
    expect((await state(page)).range).not.toBeNull();
  }
});

test("B2 gạch ngang, cỡ chữ, kiểu chữ, màu chữ, màu nền, xoá định dạng", async ({ page }) => {
  await select(page);
  const more = () => bar(page).locator('[aria-haspopup="menu"]').filter({ has: page.locator(".lucide-chevron-down") }).last().click();
  await more();
  await page.getByRole("menuitem", { name: "Gạch ngang" }).click();
  expect(await blocks(page)).toEqual(marked("strike"));
  await more();
  await page.getByRole("menuitem", { name: "Lớn", exact: true }).click();
  expect((await blocks(page))[1]).toBe(`paragraph:${P1}[strike,textStyle=large]`);
  await more();
  await page.getByRole("menuitem", { name: /HOA$|IN HOA/ }).first().click();
  expect((await blocks(page))[1]).toContain("textStyle=large");
  await bar(page).getByRole("button", { name: "Màu chữ" }).click();
  await page.locator('.ecx-swatch[aria-label="#c62828"]').click();
  await bar(page).getByRole("button", { name: /Màu nền/ }).click();
  await page.locator('.ecx-swatch[aria-label="#fff3a3"]').click();
  expect((await blocks(page))[1]).toContain("highlight=#fff3a3");
  expect((await blocks(page))[0]).toContain("highlight=#fff3a3");
  await more();
  await page.getByRole("menuitem", { name: "Xoá định dạng" }).click();
  expect(await blocks(page)).toEqual(PLAIN);
  expect((await state(page)).range).not.toBeNull();
});

test("B2 liên kết từ nút trên thanh, rồi gỡ", async ({ page }) => {
  await select(page);
  await tool(page, /^Liên kết/).click();
  const input = page.locator("[data-ecx-link-popover] input").first();
  await input.fill("/a");
  await input.press("Enter");
  expect(await blocks(page)).toEqual(marked("link=/a"));
  await showToolbar(page);
  await tool(page, /^Liên kết/).click();
  await page.locator("[data-ecx-link-popover]").getByRole("button", { name: /Gỡ|Bỏ/ }).click();
  expect(await blocks(page)).toEqual(PLAIN);
});

test("B3 chỗ đậm chỗ không → đậm hết; bấm lần nữa → bỏ hết", async ({ page }) => {
  const c = await open(page, "?doc=post");
  await drag(page, await at(c, P1, 0), await at(c, P1, 4));
  await page.keyboard.press(`${mod}+b`);
  await drag(page, await at(c, P2, 4), await at(c, H, 6));
  await showToolbar(page);
  await expect(tool(page, /^Đậm/)).toHaveAttribute("aria-pressed", "false");
  await tool(page, /^Đậm/).click();
  expect(await blocks(page)).toEqual(marked("bold"));
  await tool(page, /^Đậm/).click();
  expect(await blocks(page)).toEqual(PLAIN);
});

test.describe("B4 căn lề, đổi loại khối, danh sách", () => {
  test("căn giữa mọi khối chữ chạm vùng chọn", async ({ page }) => {
    await select(page);
    await tool(page, "Căn giữa").click();
    expect((await blocks(page)).map((x) => x.split(":")[0])).toEqual(["heading@center", "paragraph@center", "paragraph@center"]);
    expect((await state(page)).range).not.toBeNull();
  });
  test("thành danh sách: một danh sách, vùng chọn còn, hoàn tác một lần", async ({ page }) => {
    await select(page);
    await bar(page).locator(".ecx-toolbar-type button").click();
    await page.getByRole("menuitem", { name: "Danh sách", exact: true }).click();
    expect(await shape(page)).toEqual([{ bulletList: [{ listItem: ["paragraph"] }, { listItem: ["paragraph"] }, { listItem: ["paragraph"] }] }]);
    expect(await texts(page)).toEqual([`paragraph:${H}`, `paragraph:${P1}`, `paragraph:${P2}`]);
    expect((await state(page)).range).not.toBeNull();
    await page.keyboard.press(`${mod}+z`);
    expect(await blocks(page)).toEqual(PLAIN);
  });
  test("thành H3; khối bị khoá giữ nguyên", async ({ page }) => {
    const c = await open(page, "?doc=post");
    await page.evaluate(() => { const s = (window as any).__ecx.store; s.setAttrs([s.getState().docs.root.blocks[1].id], { lock: { remove: true } }); });
    await drag(page, await at(c, H, 6), await at(c, P2, 4));
    await showToolbar(page);
    await bar(page).locator(".ecx-toolbar-type button").click();
    await page.getByRole("menuitem", { name: /H3$/ }).click();
    expect(await shape(page)).toEqual(["heading", "paragraph", "heading"]);
    expect((await state(page)).docs.root.blocks.map((b: any) => b.attrs.level ?? null)).toEqual([3, null, 3]);
  });
});

test("B10 qua bảng, cột, ảnh, nút: định dạng đúng, không hỏng cấu trúc, ảnh và nút giữ nguyên", async ({ page }) => {
  const c = await open(page, "?doc=rich");
  const snapshot = () => page.evaluate(() => JSON.stringify((window as any).__ecx.store.getState().docs.root.blocks.filter((b: any) => b.type === "image" || b.type === "buttons")));
  const before = await shape(page), others = await snapshot();
  await drag(page, await at(c, "Mở đầu", 3), await at(c, "Kết", 2));
  await showToolbar(page);
  await tool(page, /^Đậm/).click();
  await tool(page, "Căn giữa").click();
  expect(await shape(page)).toEqual(before);
  expect(await snapshot()).toEqual(others);
  const got = await blocks(page);
  expect(got[0]).toBe("paragraph@center:Mở |đầu[bold]");
  expect(got.slice(1, 7).every((x) => x.includes("[bold]") && x.includes("@center"))).toBe(true);
  expect(got[7]).toBe("paragraph@center:Kế[bold]|t");
});

test.describe("B9 chuột phải trong vùng chọn", () => {
  test("giữ vùng chọn; menu có cắt, chép, xoá, định dạng", async ({ page }) => {
    const c = await select(page);
    const p = await at(c, P1, 5);
    await page.mouse.click(p.x, p.y, { button: "right" });
    const menu = page.locator(".ecx-context-menu");
    await expect(menu).toBeVisible();
    expect((await state(page)).range).not.toBeNull();
    for (const name of [/^Cắt/, /^Sao chép|^Chép/, /^Xoá/, /^Đậm/, /^Liên kết/]) await expect(menu.getByRole("menuitem", { name }).first()).toBeVisible();
    await menu.getByRole("menuitem", { name: /^Đậm/ }).click();
    expect(await blocks(page)).toEqual(marked("bold"));
    expect((await state(page)).range).not.toBeNull();
  });
  test("xoá từ menu", async ({ page }) => {
    const c = await select(page);
    const p = await at(c, P1, 5);
    await page.mouse.click(p.x, p.y, { button: "right" });
    await page.locator(".ecx-context-menu").getByRole("menuitem", { name: /^Xoá$|^Xoá phần/ }).click();
    expect(await texts(page)).toEqual([`heading:${H.slice(0, 6)}${P2.slice(4)}`]);
  });
  test("chuột phải ngoài vùng chọn: menu khối như cũ", async ({ page }) => {
    const c = await open(page, "?doc=post");
    await drag(page, await at(c, H, 6), await at(c, P1, 4));
    const p = await at(c, P2, 3);
    await page.mouse.click(p.x, p.y, { button: "right" });
    await expect(page.locator(".ecx-context-menu")).toBeVisible();
    expect((await state(page)).range).toBeNull();
  });
});

test("⌘A (chọn mọi khối): thanh công cụ có nút định dạng, áp cho mọi chữ", async ({ page }) => {
  const c = await open(page, "?doc=post");
  await rich(c, P1).click();
  await page.keyboard.press(`${mod}+a`);
  await showToolbar(page);
  await page.locator(".ecx-toolbar").getByRole("button", { name: /^Đậm/ }).click();
  expect(await blocks(page)).toEqual([`heading:${H}[bold]`, `paragraph:${P1}[bold]`, `paragraph:${P2}[bold]`]);
  expect((await state(page)).selection.ids).toHaveLength(3);
});

test("B1 thanh công cụ cố định cũng có đủ nút khi bôi đen qua nhiều khối", async ({ page }) => {
  const c = await open(page, "?doc=post");
  await page.evaluate(() => localStorage.setItem("ecx-editor-prefs", JSON.stringify({ fixedToolbar: true })));
  await page.reload();
  await drag(page, await at(c, H, 6), await at(c, P2, 4));
  await expect(page.locator(".ecx-toolbar.is-fixed[data-range]").getByRole("button", { name: /^Đậm/ })).toBeVisible();
});

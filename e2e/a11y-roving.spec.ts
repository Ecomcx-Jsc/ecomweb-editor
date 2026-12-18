import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { canvas, clickEnd, open } from "./helpers";

const AXE = readFileSync(createRequire(import.meta.url).resolve("axe-core/axe.min.js"), "utf8");
async function axeIn(page: Page, sel: string) {
  await page.waitForTimeout(300);
  if (!(await page.evaluate(() => !!(window as any).axe))) await page.evaluate(AXE);
  const v = await page.evaluate(async (s) => {
    const r = await (window as any).axe.run({ include: [[s]] }, { resultTypes: ["violations"] });
    return r.violations.filter((x: any) => x.impact === "serious" || x.impact === "critical").map((x: any) => ({ id: x.id, t: x.nodes[0]?.target?.join(" ") }));
  }, sel);
  expect(v).toEqual([]);
}
/** Mỗi tablist/radiogroup trong vùng: đúng 1 điểm dừng Tab; tab có aria-controls trỏ tới phần tử có thật. */
const stops = (root: Locator) => root.evaluate((r) => [...r.querySelectorAll<HTMLElement>("[role=radiogroup], [role=tablist]")].filter((g) => g.offsetParent).map((g) => {
  const it = [...g.querySelectorAll<HTMLElement>("[role=radio], [role=tab]")].filter((b) => b.closest("[role=radiogroup], [role=tablist]") === g && !(b as HTMLButtonElement).disabled);
  const dead = it.filter((b) => b.getAttribute("role") === "tab" && b.getAttribute("aria-controls") && !document.getElementById(b.getAttribute("aria-controls")!)).length;
  return it.filter((b) => b.tabIndex === 0).length === 1 && !dead ? "" : g.outerHTML.slice(0, 80);
}).filter(Boolean));

test.describe("roving tabindex ngoài Inspector", () => {
  test("bộ chèn: 1 điểm dừng Tab mỗi nhóm, → / Home / End đổi tab, axe", async ({ page }) => {
    await open(page, "?doc=post");
    await page.getByRole("button", { name: "Thêm khối" }).first().click();
    const panel = page.locator(".ecx-inserter-panel, .ecx-inserter-popover").first();
    await expect(panel).toBeVisible();
    expect(await stops(panel)).toEqual([]);
    const tabs = panel.getByRole("tab");
    await tabs.first().focus();
    await page.keyboard.press("ArrowRight");
    await expect(tabs.nth(1)).toBeFocused();
    await expect(tabs.nth(1)).toHaveAttribute("aria-selected", "true");
    expect(await stops(panel)).toEqual([]);
    await page.keyboard.press("Home");
    await expect(tabs.first()).toHaveAttribute("aria-selected", "true");
    await axeIn(page, ".ecx-inserter-panel, .ecx-inserter-popover");
  });

  test("thư viện mẫu: 1 điểm dừng Tab mỗi nhóm, mũi tên đổi tab, axe", async ({ page }) => {
    await open(page, "?doc=post");
    await page.getByRole("button", { name: "Thư viện mẫu" }).click();
    const lib = page.getByRole("dialog", { name: "Thư viện mẫu" });
    await expect(lib).toBeVisible();
    expect(await stops(lib)).toEqual([]);
    const tabs = lib.getByRole("tab");
    await tabs.first().focus();
    await page.keyboard.press("ArrowRight");
    await expect(tabs.nth(1)).toHaveAttribute("aria-selected", "true");
    expect(await stops(lib)).toEqual([]);
    await page.keyboard.press("End");
    await expect(tabs.last()).toBeFocused();
    await axeIn(page, ".ecx-lib");
  });

  test("cây khối: tab Cây khối/Dàn ý 1 điểm dừng, mũi tên đổi, cây chỉ 1 điểm dừng, axe", async ({ page }) => {
    await open(page, "?doc=post");
    await page.getByRole("button", { name: "Cây khối" }).click();
    const tree = page.locator(".ecx-listview");
    await expect(tree).toBeVisible();
    const left = page.locator(".ecx-left-tabs").first();
    expect(await stops(left.locator("xpath=.."))).toEqual([]);
    expect(await tree.locator("[data-block][tabindex='0']").count()).toBe(1);
    const tabs = left.getByRole("tab");
    await tabs.first().focus();
    await page.keyboard.press("ArrowRight");
    await expect(tabs.nth(1)).toHaveAttribute("aria-selected", "true");
    await expect(tabs.nth(1)).toBeFocused();
    await page.keyboard.press("ArrowLeft");
    await expect(page.locator(".ecx-listview")).toBeVisible();
    await axeIn(page, ".ecx-left-tabs");
  });

  test("tuỳ chọn editor: tablist dọc 1 điểm dừng, ↓ đổi tab", async ({ page }) => {
    await open(page, "?doc=post");
    await page.getByRole("button", { name: "Tuỳ chọn", exact: true }).click();
    await page.getByRole("menuitem", { name: /Tuỳ chọn trình soạn/ }).click();
    const tl = page.locator(".ecx-prefs-tabs");
    await expect(tl).toBeVisible();
    expect(await stops(page.locator(".ecx-prefs"))).toEqual([]);
    const tabs = tl.getByRole("tab");
    await tabs.first().focus();
    await page.keyboard.press("ArrowDown");
    await expect(tabs.nth(1)).toHaveAttribute("aria-selected", "true");
  });

  test("thanh công cụ khối: 1 điểm dừng Tab, ←/→/Home/End, axe", async ({ page }) => {
    const c = await open(page, "?doc=post");
    await clickEnd(c, "Đoạn thứ hai.");
    await page.keyboard.press("Escape");
    await page.keyboard.press("Alt+F10");
    const bar = page.locator(".ecx-toolbar");
    await expect(bar).toBeVisible();
    await expect(bar).toHaveAttribute("role", "toolbar");
    const tabbable = () => bar.evaluate((b) => [...b.querySelectorAll<HTMLElement>("button")].filter((x) => !x.closest(".ecx-menu") && !(x as HTMLButtonElement).disabled && x.tabIndex === 0).length);
    expect(await tabbable()).toBe(1);
    const btns = bar.locator(".ecx-tool-group button:not(:disabled)");
    await btns.first().focus();
    await page.keyboard.press("ArrowRight");
    await expect(btns.nth(1)).toBeFocused();
    expect(await tabbable()).toBe(1);
    await expect(btns.nth(1)).toHaveAttribute("tabindex", "0");
    await page.keyboard.press("End");
    await expect(btns.last()).toBeFocused();
    await page.keyboard.press("ArrowRight");
    await expect(btns.first()).toBeFocused();
    await page.keyboard.press("Home");
    await expect(btns.first()).toBeFocused();
    expect(await tabbable()).toBe(1);
    await axeIn(page, ".ecx-toolbar");
  });

  test("chèn giữa khối: tab Khối/Mẫu có tabpanel + aria-controls, axe", async ({ page }) => {
    const c = await open(page, "?doc=post");
    const a = await c.locator("h1, h2, h3, h4, p").nth(0).boundingBox(), b = await c.locator("h1, h2, h3, h4, p").nth(1).boundingBox();
    const fr = (await page.locator("iframe[data-ecx-canvas]").boundingBox())!;
    const y = a && b && b.y > a.y ? (a.y + a.height + b.y) / 2 : a!.y + a!.height + 4;
    await page.mouse.move(fr.x + fr.width / 2, y - 6);
    await page.mouse.move(fr.x + fr.width / 2, y);
    await page.locator(".ecx-section-adder").click();
    const pop = page.locator(".ecx-inserter-popover");
    await expect(pop).toBeVisible();
    expect(await stops(pop)).toEqual([]);
    const tabs = pop.getByRole("tab");
    await tabs.first().focus();
    await page.keyboard.press("ArrowRight");
    await expect(tabs.nth(1)).toHaveAttribute("aria-selected", "true");
    const panel = pop.getByRole("tabpanel");
    await expect(panel).toHaveCount(1);
    expect(await tabs.nth(1).getAttribute("aria-controls")).toBe(await panel.getAttribute("id"));
    await axeIn(page, ".ecx-inserter-popover");
  });

  test("radiogroup trong block (đồng hồ đếm ngược): 1 điểm dừng, mũi tên đổi chế độ", async ({ page }) => {
    const c = await open(page, "?doc=post");
    await clickEnd(c, "Đoạn thứ hai.");
    await page.keyboard.press("Enter");
    await page.keyboard.type("/dem nguoc");
    await page.keyboard.press("Enter");
    const rgf = page.getByRole("radiogroup", { name: "Kiểu đếm" }).first();
    await expect(rgf).toBeVisible();
    const radios = rgf.getByRole("radio");
    expect(await radios.evaluateAll((r) => r.filter((x) => x.tabIndex === 0).length)).toBe(1);
    await radios.first().focus();
    await page.keyboard.press("ArrowRight");
    await expect(radios.nth(1)).toHaveAttribute("aria-checked", "true");
    await expect(radios.nth(1)).toHaveAttribute("tabindex", "0");
    await expect(radios.first()).toHaveAttribute("tabindex", "-1");
  });

  test("hộp tuỳ chọn: axe", async ({ page }) => {
    await open(page, "?doc=post");
    await page.getByRole("button", { name: "Tuỳ chọn", exact: true }).click();
    await page.getByRole("menuitem", { name: /Tuỳ chọn trình soạn/ }).click();
    await expect(page.locator(".ecx-prefs")).toBeVisible();
    await axeIn(page, ".ecx-prefs");
  });
});

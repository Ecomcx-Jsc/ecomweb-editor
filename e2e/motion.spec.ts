import { expect, test, type Page } from "@playwright/test";
import { clickEnd, open, showToolbar, state } from "./helpers";

/** Chuyển động (@ecomcx/ecomweb-content 1.16): chọn hiệu ứng cuộn / hover một cú bấm, lưu đúng, xem thử trên khung soạn. */
const groupOf = async (page: Page) => (await state(page)).docs.root.blocks.find((b: { type: string }) => b.type === "group");

async function groupInspector(page: Page) {
  const c = await open(page, "?doc=post");
  await clickEnd(c, "Đoạn thứ hai.");
  await page.keyboard.press("Enter");
  await page.keyboard.type("/nhom");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Thẻ");
  await showToolbar(page);
  await page.locator(".ecx-toolbar").getByRole("button", { name: "Chọn khối cha" }).click();
  const insp = page.locator(".ecx-inspector");
  await insp.getByRole("tab", { name: "Nâng cao" }).click();
  await insp.getByRole("button", { name: "Chuyển động" }).click();
  return { c, insp };
}

test.describe("chuyển động", () => {
  test("nhịp chạy, chuyển động lặp, thị sai, hiệu ứng vào / rê chuột mới: lưu đúng, lặp chạy thật trên khung soạn", async ({ page }) => {
    const { c, insp } = await groupInspector(page);
    await expect(insp.getByLabel("Parallax khi cuộn")).toBeVisible();
    await insp.getByLabel("Parallax khi cuộn").selectOption("fast");
    expect((await groupOf(page)).attrs.style.motion).toEqual({ parallax: "fast" });
    await insp.getByRole("radio", { name: "Nảy vào" }).click(); // có hiệu ứng vào → thị sai bị bỏ
    await insp.getByLabel("Nhịp chạy").selectOption("bounce");
    await insp.getByRole("radio", { name: "Nổi lên xuống" }).click();
    await insp.getByRole("radio", { name: "Nghiêng 3D" }).click();
    const g = await groupOf(page);
    expect(g.attrs.style.motion).toEqual({ in: "bounce-in", ease: "bounce", loop: "float", hover: "tilt" });
    const el = c.locator(`[data-ecx-block="${g.id}"]`);
    await insp.getByRole("button", { name: "Xem thử" }).click();
    await expect.poll(() => el.evaluate((n) => getComputedStyle(n).animationName)).toContain("ecx-loop-float");
  });

  test("chọn hiệu ứng cuộn: lưu vào style.motion, hiện tuỳ chọn phụ, xem thử chạy animation thật", async ({ page }) => {
    const { c, insp } = await groupInspector(page);
    await expect(insp.getByLabel("Tốc độ")).toHaveCount(0); // chưa chọn hiệu ứng thì chưa có tuỳ chọn phụ
    await insp.getByRole("radio", { name: "Trượt lên" }).click();
    let g = await groupOf(page);
    expect(g.attrs.style.motion).toEqual({ in: "slide-up" });
    await insp.getByRole("radio", { name: "Chậm" }).click();
    await insp.getByLabel("Độ trễ").selectOption("200");
    await insp.getByLabel("Chạy lại mỗi lần cuộn tới").check();
    await insp.getByLabel("Hiện lần lượt từng phần bên trong").check(); // nhóm là khối chứa nên có tuỳ chọn này
    g = await groupOf(page);
    expect(g.attrs.style.motion).toEqual({ in: "slide-up", duration: "slow", delay: 200, repeat: true, stagger: true });

    // Xem thử: khối nhận is-in và có animation đúng tên (keyframes do website nạp)
    const el = c.locator(`[data-ecx-block="${g.id}"]`);
    await insp.getByRole("button", { name: "Xem thử" }).click();
    await expect.poll(() => el.evaluate((n) => getComputedStyle(n.firstElementChild!).animationName)).toBe("ecx-in-slide-up");
    // Khung soạn không bao giờ ẩn khối khi chỉnh
    await expect(el).toHaveCSS("opacity", "1");

    // Chọn "Không" gỡ sạch (kể cả tuỳ chọn phụ)
    await insp.getByRole("radio", { name: "Không" }).first().click();
    g = await groupOf(page);
    expect(g.attrs.style?.motion).toBeUndefined();
  });

  test("hover một chạm: Nhấc lên → có transition và transform khi rê chuột; Đặt lại gỡ sạch", async ({ page }) => {
    const { c, insp } = await groupInspector(page);
    await insp.getByRole("radiogroup", { name: "Hiệu ứng rê chuột" }).getByRole("radio", { name: "Nhấc lên" }).click();
    const g = await groupOf(page);
    expect(g.attrs.style.motion).toEqual({ hover: "lift" });
    const el = c.locator(`[data-ecx-block="${g.id}"]`);
    await expect.poll(() => el.evaluate((n) => getComputedStyle(n).transitionProperty)).toContain("transform");
    // Đi chuột từng bước: Firefox chỉ cập nhật :hover trong iframe khi chuột di chuyển thật
    const box = (await el.boundingBox())!;
    await page.mouse.move(box.x + 80, box.y + box.height + 60, { steps: 3 });
    await page.mouse.move(box.x + 200, box.y + box.height / 2, { steps: 12 });
    await expect.poll(() => el.evaluate((n) => getComputedStyle(n).transform)).not.toBe("none");
    await insp.getByRole("button", { name: "Đặt lại" }).last().click();
    expect((await groupOf(page)).attrs.style?.motion).toBeUndefined();
  });

  test("hiệu ứng của plugin (registerAnimation) hiện trong danh sách, chọn được và có keyframes để xem thử", async ({ page }) => {
    const { c, insp } = await groupInspector(page);
    await page.evaluate(async () => {
      const m = (window as any).__ecx;
      m.registerAnimation({ id: "acme-pop", label: "Bật lên", group: "Nảy", css: "@keyframes ecx-in-acme-pop{from{opacity:0;scale:.5}}" });
    });
    await insp.getByLabel("Hiệu ứng khác").selectOption("acme-pop");
    const g = await groupOf(page);
    expect(g.attrs.style.motion).toEqual({ in: "acme-pop" });
    const css = await c.locator("html").evaluate((h) => h.ownerDocument.querySelector("style[data-ecx=motion]")?.textContent ?? "");
    expect(css).toContain("ecx-in-acme-pop");
  });

  test("cuộn khối vào khung soạn thì hiệu ứng chạy, lần nào cuộn tới cũng chạy; đang thấy sẵn thì đứng yên", async ({ page }) => {
    const { c, insp } = await groupInspector(page);
    await insp.getByRole("radio", { name: "Trượt lên" }).click();
    await clickEnd(c, "Đoạn thứ hai.");
    for (let i = 0; i < 40; i++) await page.keyboard.press("Enter");
    const el = c.locator('[data-type="group"]').first();
    await page.waitForTimeout(500);
    await el.evaluate((n) => {
      const w = n.ownerDocument.defaultView as unknown as { plays: number };
      w.plays = 0;
      n.ownerDocument.addEventListener("animationstart", (e) => { if (e.animationName === "ecx-in-slide-up") w.plays++; });
    });
    const plays = () => el.evaluate((n) => (n.ownerDocument.defaultView as unknown as { plays: number }).plays);
    const top = () => c.locator('[data-type="paragraph"]').first().evaluate((n) => n.scrollIntoView({ block: "center" }));
    for (const turn of [1, 2]) {
      await top();
      await page.waitForTimeout(1000);
      expect(await plays()).toBe(turn - 1);
      await el.evaluate((n) => n.scrollIntoView({ block: "center" }));
      await expect.poll(plays).toBe(turn);
    }
    await expect(el).not.toHaveClass(/is-in/, { timeout: 3000 });
  });
});

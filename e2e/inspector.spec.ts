import { expect, test, type Page } from "@playwright/test";
import { canvas, clickEnd, open, showToolbar, state } from "./helpers";

/** Bảng cài đặt: giá trị chọn có nhãn (không hiện giá trị thô), ô chọn dữ liệu thật, trình sửa riêng, tab Kiểu dáng thống nhất. */
const insp = (page: Page) => page.locator(".ecx-inspector");
const blockOf = async (page: Page, type: string, docId?: string) => {
  const st = await state(page);
  const walk = (list: any[]): any => { for (const b of list) { if (b.type === type) return b; const f = b.content && walk(b.content); if (f) return f; } };
  for (const d of Object.values<any>(st.docs)) if (!docId || d.id === docId) { const f = walk(d.blocks); if (f) return f; }
};

test.describe("bảng cài đặt khối", () => {
  test("khối Menu: markup như website (không chấm đầu dòng), chọn vị trí từ danh sách thật, hướng có nhãn; vị trí chưa gán menu → lời nhắc", async ({ page }) => {
    const c = await open(page);
    const nav = c.locator(".ecx-navigation").first();
    await expect(nav.locator(".ecx-navigation-items > nav.ecx-navigation-menu > ul > li > a")).toHaveCount(3);
    expect(await nav.locator(".ecx-navigation-items > nav.ecx-navigation-menu > ul").evaluate((ul) => getComputedStyle(ul).listStyleType)).toBe("none");
    await nav.click();
    const location = insp(page).getByLabel("Vị trí menu");
    await expect(location.locator("option")).toHaveText(["— Chọn —", "Menu chính", "Chân trang — chưa gán menu"]);
    await expect(location).toHaveValue("primary");
    await expect(insp(page).getByRole("radio", { name: "Ngang" })).toHaveAttribute("aria-checked", "true");
    await expect(insp(page).locator("select option", { hasText: /^horizontal$/ })).toHaveCount(0);
    await insp(page).getByRole("radio", { name: "Dọc" }).click();
    expect((await blockOf(page, "navigation")).attrs.orientation).toBe("vertical");
    await expect(nav).toHaveClass(/ecx-navigation-vertical/);
    await location.selectOption("footer");
    await expect(c.locator(".ecx-navigation").first()).toContainText("Vị trí “footer” chưa có menu");
  });

  test("Danh sách bài: chuyên mục chọn từ danh sách thật; bật “Theo trang đang xem” thì ẩn các thiết lập truy vấn", async ({ page }) => {
    const c = await open(page, "?doc=loop");
    await page.getByRole("button", { name: "Cây khối" }).click();
    await page.locator(".ecx-list-row", { hasText: "Danh sách bài" }).first().click();
    const cat = insp(page).getByLabel("Chuyên mục", { exact: true });
    await expect(cat.locator("option")).toHaveText(["— Chọn —", "Tin tức", "Sản phẩm", "Hướng dẫn"]);
    await cat.selectOption("tin-tuc");
    expect((await blockOf(page, "query")).attrs.category).toBe("tin-tuc");
    await expect(c.locator(".ecx-post-template > li.ecx-post")).toHaveCount(2);
    await expect(insp(page).getByRole("radio", { name: "Mới → cũ / Z → A" })).toBeVisible();
    await insp(page).getByRole("checkbox", { name: "Theo trang đang xem" }).check();
    await expect(insp(page).getByLabel("Chuyên mục", { exact: true })).toHaveCount(0);
    await expect(insp(page).getByLabel("Loại bài")).toHaveCount(0);
  });

  test("Mạng xã hội: có sẵn 3 mạng mẫu; sửa địa chỉ, thêm, chọn mạng, đổi thứ tự, xoá — khung soạn hiện theo", async ({ page }) => {
    const c = await open(page, "?doc=post");
    await clickEnd(c, "Đoạn thứ hai.");
    await page.keyboard.press("Enter");
    await page.keyboard.type("/mang xa hoi");
    await page.keyboard.press("Enter");
    const ed = insp(page).locator(".ecx-social-editor");
    await expect.poll(() => c.locator(".ecx-social li:not(.ecx-ph-add) a").evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")))).toEqual(["Facebook", "YouTube", "Zalo"]);
    await ed.getByLabel("Địa chỉ 1").fill("https://facebook.com/ecomcx");
    await ed.getByRole("button", { name: "Thêm liên kết" }).click();
    await ed.getByLabel("Mạng 4").selectOption("tiktok");
    await ed.getByLabel("Địa chỉ 4").fill("https://tiktok.com/@ecomcx");
    await expect.poll(() => c.locator(".ecx-social li:not(.ecx-ph-add) a").evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")))).toEqual(["Facebook", "YouTube", "Zalo", "TikTok"]);
    await ed.locator("[data-social-row='2']").getByRole("button", { name: "Lên" }).click();
    expect((await blockOf(page, "socialLinks")).attrs.links.map((l: { service: string }) => l.service)).toEqual(["facebook", "zalo", "youtube", "tiktok"]);
    await ed.locator("[data-social-row='1']").getByRole("button", { name: "Xoá liên kết" }).click();
    await expect.poll(() => c.locator(".ecx-social li:not(.ecx-ph-add) a").evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")))).toEqual(["Facebook", "YouTube", "TikTok"]);
  });

  test("tab Kiểu dáng: một kiểu giao diện, màu preset, đặt lại; cỡ chữ theo khổ điện thoại hiện giá trị kế thừa", async ({ page }) => {
    const c = await open(page, "?doc=post");
    await clickEnd(c, "Nội dung bài viết.");
    await insp(page).getByRole("tab", { name: "Kiểu dáng" }).click();
    await expect(insp(page).locator("[class*='cms-ed']")).toHaveCount(0);
    // Mục Màu đứng đầu và mở sẵn
    const color = insp(page).locator(".ecx-style-section", { hasText: "Màu" }).first();
    await color.getByRole("button", { name: "Chữ Mặc định" }).click();
    await color.getByRole("button", { name: "Chữ: accent" }).click();
    expect((await blockOf(page, "paragraph")).attrs.style?.color?.text).toBeTruthy();
    await color.getByRole("button", { name: "Đặt lại" }).click();
    expect((await blockOf(page, "paragraph")).attrs.style?.color).toBeUndefined();
    const typo = insp(page).locator(".ecx-style-section", { hasText: "Kiểu chữ" }).first();
    await typo.getByRole("radio", { name: "Lớn", exact: true }).click();
    await page.locator(".ecx-devbar").getByRole("radio", { name: "Điện thoại", exact: true }).first().click();
    await expect(typo.getByRole("spinbutton", { name: "Cỡ chữ: tuỳ chỉnh" })).toHaveAttribute("placeholder", /Lớn/);
    await typo.getByRole("radio", { name: "Nhỏ", exact: true }).click();
    expect((await blockOf(page, "paragraph")).attrs.style.fontSize).toEqual({ base: "lg", mobile: "sm" });
  });

  test("menu ⋮ của thanh công cụ cố định không bị cắt: hiện trọn và bấm được", async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("ecx-editor-prefs", JSON.stringify({ fixedToolbar: true })));
    const c = await open(page, "?doc=post");
    await clickEnd(c, "Nội dung bài viết.");
    await page.locator(".ecx-fixed-toolbar").getByRole("button", { name: "Thêm", exact: true }).click();
    const item = page.getByRole("menuitem", { name: "Nhân bản" });
    await expect(item).toBeVisible();
    const box = (await item.boundingBox())!;
    expect(await page.evaluate(([x, y]) => !!document.elementFromPoint(x, y)?.closest("[role=menuitem]"), [box.x + box.width / 2, box.y + box.height / 2])).toBe(true);
    await item.click();
    expect((await state(page)).docs.root.blocks.length).toBe(4);
    void showToolbar;
  });

  test("tab Kiểu dáng: bóng chữ tự chỉnh + chữ dọc → CSS thật trên canvas; tắt = gỡ", async ({ page }) => {
    const c = await open(page, "?doc=post");
    await clickEnd(c, "Nội dung bài viết.");
    await insp(page).getByRole("tab", { name: "Kiểu dáng" }).click();
    const typo = insp(page).locator(".ecx-style-section", { hasText: "Kiểu chữ" }).first();
    await typo.getByRole("button", { name: "Thêm tuỳ chọn" }).click();
    await typo.getByRole("switch", { name: "Bóng chữ" }).click();
    await typo.getByRole("slider", { name: "Lệch ngang" }).fill("6");
    await typo.getByRole("radio", { name: "Dọc", exact: true }).click();
    const st = (await blockOf(page, "paragraph")).attrs.style;
    expect(st.textShadow.base ?? st.textShadow).toMatchObject({ x: 6, y: 2, blur: 4 }); // theo khổ: { base: {…} }
    expect(st.writingMode).toBe("vertical");
    const cs = await c.locator("p", { hasText: "Nội dung bài viết." }).first().evaluate((n) => ({ s: getComputedStyle(n).textShadow, w: getComputedStyle(n).writingMode }));
    expect(cs.s).toContain("6px 2px 4px");
    expect(cs.w).toBe("vertical-rl");
    await typo.getByRole("switch", { name: "Bóng chữ" }).click();
    await typo.getByRole("radio", { name: "Ngang", exact: true }).click();
    expect((await blockOf(page, "paragraph")).attrs.style?.textShadow).toBeUndefined();
    expect((await blockOf(page, "paragraph")).attrs.style?.writingMode).toBeUndefined();
  });

  test("tiêu đề: icon cạnh chữ + vị trí + chú thích → ::before / ::after thật; tên mục lục", async ({ page }) => {
    const c = await open(page, "?doc=post");
    await clickEnd(c, "Tiêu đề bài");
    const insp = page.locator(".ecx-inspector");
    await insp.getByRole("button", { name: "Thêm tuỳ chọn" }).click(); // icon cạnh chữ: ô ít dùng
    await insp.locator(".ecx-icon-picker-btn").click();
    await page.getByRole("option", { name: "star", exact: true }).click();
    const h = c.locator("h1, h2").filter({ hasText: "Tiêu đề bài" }).first();
    expect(await h.evaluate((n) => getComputedStyle(n, "::before").content)).toBe('""');
    expect(await h.evaluate((n) => getComputedStyle(n, "::before").width)).not.toBe("auto");
    await insp.getByRole("radio", { name: "Phải chữ" }).click();
    expect(await h.evaluate((n) => getComputedStyle(n, "::after").content)).toBe('""');
    expect(await h.evaluate((n) => getComputedStyle(n, "::before").content)).toBe("none");
    await insp.getByRole("textbox", { name: "Chú thích icon" }).fill("Nổi bật");
    await expect(h).toHaveAttribute("title", "Nổi bật");
    await insp.getByRole("tab", { name: "Nâng cao" }).click(); // ô kỹ thuật: cuối thẻ Nâng cao
    await insp.getByRole("textbox", { name: "Tên trong mục lục" }).fill("Mở đầu");
    const a = (await blockOf(page, "heading")).attrs;
    expect(a).toMatchObject({ icon: "star", iconPosition: "right", iconTitle: "Nổi bật", tocTitle: "Mở đầu" });
    await insp.getByRole("tab", { name: "Cài đặt" }).click();
    await insp.locator(".ecx-icon-picker-btn").click();
    await page.getByRole("option", { name: "Không có icon" }).click();
    expect((await blockOf(page, "heading")).attrs.icon).toBeUndefined();
  });

  test("nút: ô Chữ / Liên kết có gợi ý nhập; hàng Căn của nhóm nút dùng biểu tượng; chữ gợi ý trên nút mới không bị cắt", async ({ page }) => {
    const c = await open(page, "?doc=post");
    await clickEnd(c, "Đoạn thứ hai.");
    await page.keyboard.press("Enter");
    await page.keyboard.type("/nut");
    await page.keyboard.press("Enter");
    const insp = page.locator(".ecx-inspector");
    // Chèn xong vùng chọn vào nút bên trong; chọn hẳn nhóm: hàng Căn là biểu tượng, vẫn có tên cho trình đọc màn hình
    await expect(c.locator('[data-type="button"]').first()).toContainText("Mua ngay");
    await expect(insp.getByRole("textbox", { name: "Chữ", exact: true })).toBeVisible();
    await page.evaluate(() => { const st = (window as any).__ecx.store; st.select([st.locate(document.querySelector(".ecx-inspector")!.getAttribute("data-ecx-block")).parent.id]); });
    const center = insp.getByRole("radio", { name: "Giữa", exact: true });
    await expect(center.locator("svg")).toHaveCount(1);
    await expect(center).toHaveAttribute("title", "Giữa");
    // Nút vừa chèn đã có chữ mẫu (không còn là ô trống)
    const btn = c.locator('[data-type="button"]').first();
    await expect(btn).toContainText("Mua ngay");
    await btn.click();
    await expect(insp.getByRole("textbox", { name: "Chữ", exact: true })).toHaveAttribute("placeholder", "Ví dụ: Mua ngay");
    await expect(insp.getByRole("textbox", { name: "Liên kết", exact: true })).toHaveAttribute("placeholder", /https/);
  });
});

test("Kiểu của khối: không cần ứng dụng chủ cũng 'Đặt kiểu hiện tại làm mặc định' — khối mới chèn nhận kiểu đó", async ({ page }) => {
  await open(page, "?doc=empty");
  await page.evaluate(() => { localStorage.removeItem("ecx-block-presets"); const st = (window as any).__ecx.store; st.insert("root", null, 0, [{ id: "ib1", type: "iconBox", attrs: { icon: "star", title: "A", style: { color: "red" } } }]); });
  await page.reload();
  await page.waitForFunction(() => !!(window as any).__ecx?.store?.getState().docs.root);
  await page.evaluate(() => { const st = (window as any).__ecx.store; st.insert("root", null, 0, [{ id: "ib1", type: "iconBox", attrs: { icon: "star", title: "A", style: { textAlign: "right" } } }]); });
  await expect(canvas(page).locator('[data-type="iconBox"]').first()).toBeVisible();
  await page.evaluate(() => (window as any).__ecx.store.select(["ib1"]));
  const bar = page.locator(".ecx-inspector .ecx-preset");
  await expect(bar).toBeVisible();
  await bar.locator(".ecx-preset-btn").click();
  await page.getByRole("button", { name: /Đặt kiểu hiện tại làm mặc định/ }).click();
  await expect.poll(() => page.evaluate(() => JSON.stringify(JSON.parse(localStorage.getItem("ecx-block-presets") ?? "{}").iconBox?.default?.style ?? null))).toContain("right");
  // chèn Icon Box mới từ bảng chèn → có kiểu mặc định
  await page.getByRole("button", { name: /Thêm khối/ }).first().click();
  await page.locator('.ecx-inserter-popover [data-key="iconBox"], .ecx-inserter-panel [data-key="iconBox"]').first().click();
  const styles = await page.evaluate(() => { const out: unknown[] = []; const w = (l: any[]) => l.forEach((b) => { if (b.type === "iconBox") out.push(b.attrs.style ?? null); b.content && w(b.content); }); w((window as any).__ecx.store.getState().docs.root.blocks); return out; });
  expect(JSON.stringify(styles)).toContain("right");
});

import { expect, test, type Page } from "@playwright/test";
import { canvas, clickEnd, mod, open, state } from "./helpers";

// Chỉ bàn phím: mọi thao tác dưới đây không dùng chuột (trừ đặt con trỏ ban đầu vào đoạn văn).
const types = (page: Page) => page.evaluate(() => (window as any).__ecx.store.getState().docs.root.blocks.map((b: any) => b.type));
const live = (page: Page) => page.locator("[role=status][aria-live=polite]").first();
const activeInfo = (page: Page) => page.evaluate(() => {
  let d: Document = document; let a = d.activeElement as Element | null;
  while (a && a.tagName === "IFRAME") { d = (a as HTMLIFrameElement).contentDocument!; a = d.activeElement; }
  return a ? { tag: a.tagName, cls: a.className?.toString?.() ?? "", label: a.getAttribute("aria-label") ?? "", inFrame: d !== document } : null;
});

test.describe("bàn phím + trình đọc màn hình", () => {
  test("1. '/' mở bộ chèn, lọc, mũi tên + Enter chèn", async ({ page }) => {
    const c = await open(page, "?doc=post");
    await clickEnd(c, "Đoạn thứ hai.");
    await page.keyboard.press("Enter");
    await page.keyboard.type("/");
    await expect(page.locator(".ecx-inserter-popover")).toBeVisible();
    await page.keyboard.type("tieu de");
    await expect(page.locator(".ecx-inserter-popover [role=option]").first()).toBeVisible();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("Enter");
    await expect(page.locator(".ecx-inserter-popover")).toHaveCount(0);
    expect(await types(page)).toContain("heading");
  });

  test("1b. nút '+' / thư viện khối tới bằng Tab, Esc đóng và trả focus về nút", async ({ page }) => {
    await open(page, "?doc=post");
    const btn = page.getByRole("button", { name: "Thêm khối" }).first();
    await btn.focus();
    await page.keyboard.press("Enter");
    const panel = page.locator(".ecx-inserter-panel, .ecx-inserter-popover").first();
    await expect(panel).toBeVisible();
    // Tab trong thư viện tới được ô tìm và khối
    await page.keyboard.press("Tab");
    expect(await page.evaluate(() => !!document.activeElement?.closest(".ecx-inserter-panel, .ecx-inserter-popover") || document.activeElement?.tagName === "INPUT")).toBe(true);
    await page.keyboard.press("Escape");
    await expect(page.locator(".ecx-inserter-popover")).toHaveCount(0);
    await expect(btn).toBeFocused();
  });

  test("2. phím tắt chuyển / nhân bản / xoá + thông báo aria-live", async ({ page }) => {
    const c = await open(page, "?doc=post");
    await clickEnd(c, "Đoạn thứ hai.");
    await page.keyboard.press("Escape"); // chọn khối
    const n0 = (await types(page)).length;
    const first = await state(page).then((s) => s.selection.ids[0]);
    expect(first).toBeTruthy();
    const order = () => page.evaluate(() => (window as any).__ecx.store.getState().docs.root.blocks.map((b: any) => b.id));
    const i0 = (await order()).indexOf(first);
    await page.keyboard.press("Alt+Shift+ArrowUp");
    expect((await order()).indexOf(first)).toBe(i0 - 1);
    await expect(live(page)).toHaveText(/chuyển|moved/i);
    await page.keyboard.press(`${mod}+Shift+d`);
    expect((await types(page)).length).toBe(n0 + 1);
    await expect(live(page)).toHaveText(/chèn|inserted/i);
    await page.keyboard.press("Delete");
    expect((await types(page)).length).toBe(n0);
    await expect(live(page)).toHaveText(/xoá|removed/i);
  });

  test("2e. chuyển / nhân bản / xoá: thứ tự đúng, focus ở lại khối đúng, không rơi về body", async ({ page }) => {
    const c = await open(page, "?doc=post");
    await clickEnd(c, "Đoạn thứ hai.");
    await page.keyboard.press("Escape");
    const order = () => page.evaluate(() => (window as any).__ecx.store.getState().docs.root.blocks.map((b: any) => b.id));
    const focusedId = async () => { const f = await activeInfo(page); return f && f.tag !== "BODY" && f.inFrame ? "ok" : "lost"; };
    const sel = () => state(page).then((s) => s.selection.ids[0] as string);
    const id = await sel();
    const o0 = await order();
    const i0 = o0.indexOf(id);
    await page.keyboard.press("Alt+Shift+ArrowUp");
    const o1 = await order();
    expect(o1.indexOf(id)).toBe(i0 - 1);
    expect(o1.length).toBe(o0.length);
    await expect.poll(focusedId).toBe("ok");
    await page.keyboard.press("Alt+Shift+ArrowDown");
    expect((await order()).indexOf(id)).toBe(i0);
    await expect.poll(focusedId).toBe("ok");
    await page.keyboard.press(`${mod}+Shift+d`);
    const o2 = await order();
    expect(o2.length).toBe(o0.length + 1);
    const copy = await sel();
    expect(copy).not.toBe(id);
    expect(o2.indexOf(copy)).toBe(o2.indexOf(id) + 1);
    await expect(live(page)).toHaveText(/chèn|inserted/i); // thông báo gộp theo nhịp 150ms: chờ xong rồi mới xoá
    await expect.poll(focusedId).toBe("ok");
    await page.keyboard.press("Delete");
    const o3 = await order();
    expect(o3).toEqual(o0);
    await expect(live(page)).toHaveText(/xoá|removed/i);
    await expect.poll(focusedId).toBe("ok");
  });

  test("2b. thanh công cụ khối: Alt+F10 vào được, nút có nhãn, Esc/Tab ra", async ({ page }) => {
    const c = await open(page, "?doc=post");
    await clickEnd(c, "Đoạn thứ hai.");
    await page.keyboard.press("Escape");
    await page.keyboard.press("Alt+F10");
    await expect(page.locator(".ecx-toolbar")).toBeVisible();
    expect(await page.evaluate(() => !!document.activeElement?.closest(".ecx-toolbar"))).toBe(true);
    const unnamed = await page.locator(".ecx-toolbar button:visible").evaluateAll((bs) => bs.filter((b) => !(b.getAttribute("aria-label") || b.textContent?.trim())).length);
    expect(unnamed).toBe(0);
    await page.keyboard.press("Tab");
    expect(await page.evaluate(() => document.activeElement !== document.body)).toBe(true);
  });

  test("2c. Cây khối: mũi tên đi giữa khối, Enter chọn", async ({ page }) => {
    await open(page, "?doc=post");
    await page.getByRole("button", { name: "Cây khối" }).focus();
    await page.keyboard.press("Enter");
    const rows = page.locator(".ecx-listview [data-block]");
    await expect(rows.first()).toBeVisible();
    await rows.first().focus();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowDown");
    const id = await page.evaluate(() => document.activeElement?.getAttribute("data-block"));
    expect(id).toBeTruthy();
    await page.keyboard.press("Enter");
    expect((await state(page)).selection.ids).toContain(id);
    // Enter đưa focus vào canvas
    await expect.poll(() => activeInfo(page).then((a) => a?.inFrame)).toBe(true);
  });

  test("2d. Cây khối: →/← mở gập nhóm, role tree/treeitem + aria", async ({ page }) => {
    await open(page, "?doc=nested");
    await page.getByRole("button", { name: "Cây khối" }).focus();
    await page.keyboard.press("Enter");
    const tree = page.locator(".ecx-listview[role=tree]");
    await expect(tree).toBeVisible();
    for (const it of await tree.locator("[role=treeitem]").all()) {
      expect(await it.getAttribute("aria-level")).toBeTruthy();
      expect(await it.getAttribute("aria-selected")).not.toBeNull();
    }
    const parent = tree.locator("[role=treeitem][aria-expanded]").first();
    if (!(await parent.count())) test.skip(true, "tài liệu mẫu không có nhóm");
    const row = parent.locator("> [data-block]");
    await row.focus();
    const was = await parent.getAttribute("aria-expanded");
    await page.keyboard.press(was === "true" ? "ArrowLeft" : "ArrowRight");
    await expect(parent).toHaveAttribute("aria-expanded", was === "true" ? "false" : "true");
    await page.keyboard.press(was === "true" ? "ArrowRight" : "ArrowLeft");
    await expect(parent).toHaveAttribute("aria-expanded", was!);
  });

  test("3. Inspector: ô có nhãn, tablist/tab, radiogroup, ô số + thanh trượt bằng phím", async ({ page }) => {
    const c = await open(page, "?doc=post");
    await clickEnd(c, "Đoạn thứ hai.");
    await page.keyboard.press("Escape");
    const right = page.locator(".ecx-right");
    await expect(right.locator("[role=tablist]").first()).toBeVisible();
    for (const t of await right.locator("[role=tab]").all()) expect(await t.getAttribute("aria-selected")).not.toBeNull();
    const bad = await right.evaluate((root) => [...root.querySelectorAll<HTMLElement>("input:not([type=hidden]), select, textarea")].filter((el) => {
      if (!el.offsetParent) return false;
      const id = el.id; const lab = el.getAttribute("aria-label") || el.getAttribute("aria-labelledby") || el.closest("label") || (id && root.querySelector(`label[for="${CSS.escape(id)}"]`)) || el.getAttribute("title");
      return !lab;
    }).map((el) => el.outerHTML.slice(0, 100)));
    expect(bad).toEqual([]);
    // nút trong nhóm "seg" phải nằm trong radiogroup/tablist/group có nhãn
    const segs = await right.evaluate((root) => [...root.querySelectorAll<HTMLElement>(".ecx-seg")].filter((s) => s.offsetParent && !s.getAttribute("role")).length);
    expect(segs).toBe(0);
    // mũi tên chuyển tab của Inspector, có tabpanel
    const tabs = right.locator("[role=tablist]").first().locator("[role=tab]");
    if ((await tabs.count()) > 1) {
      await tabs.first().focus();
      await page.keyboard.press("ArrowRight");
      await expect(tabs.nth(1)).toHaveAttribute("aria-selected", "true");
      await expect(tabs.nth(1)).toBeFocused();
      await expect(right.locator("[role=tabpanel]").first()).toBeVisible();
      await page.keyboard.press("ArrowLeft");
      await expect(tabs.first()).toHaveAttribute("aria-selected", "true");
    }
    // mũi tên đổi lựa chọn trong radiogroup
    const grp = right.locator("[role=radiogroup]:visible").filter({ has: page.locator("[role=radio]:nth-child(2)") }).first();
    if (await grp.count()) {
      const radios = grp.locator("[role=radio]");
      await radios.first().focus();
      await page.keyboard.press("ArrowRight");
      await expect(radios.nth(1)).toBeFocused();
      await expect(radios.nth(1)).toHaveAttribute("aria-checked", "true");
    }
    // Tab đi tuần tự trong bảng phải
    await right.locator("[role=tab]").first().focus();
    for (let i = 0; i < 4; i++) await page.keyboard.press("Tab");
    expect(await page.evaluate(() => !!document.activeElement?.closest(".ecx-right"))).toBe(true);
  });

  test("3b. thanh trượt / ô số đổi giá trị bằng phím", async ({ page }) => {
    await open(page, "?doc=post");
    await page.evaluate(() => { const s = (window as any).__ecx.store; s.select([s.getState().docs.root.blocks.find((b: any) => b.type === "paragraph").id]); });
    const right = page.locator(".ecx-right");
    const sliders = right.locator("input[type=range]:visible, [role=slider]:visible");
    if (await sliders.count()) {
      const s = sliders.first();
      await s.focus();
      const before = await s.evaluate((e: any) => e.value ?? e.getAttribute("aria-valuenow"));
      await page.keyboard.press("ArrowRight");
      const after = await s.evaluate((e: any) => e.value ?? e.getAttribute("aria-valuenow"));
      expect(after).not.toBe(before);
    }
    for (const n of await right.locator("input[type=number]:visible").all()) expect(await n.evaluate((e) => !!(e.getAttribute("aria-label") || e.closest("label") || e.id))).toBe(true);
  });

  test("3c. roving tabindex + phím số: Tab vào nhóm 1 lần; ô số ±1/±10/Home/End", async ({ page }) => {
    await open(page, "?doc=post");
    await page.evaluate(() => { const s = (window as any).__ecx.store; s.select([s.getState().docs.root.blocks.find((b: any) => b.type === "paragraph").id]); });
    const right = page.locator(".ecx-right");
    const bad = await right.evaluate((root) => [...root.querySelectorAll<HTMLElement>("[role=radiogroup]:not([contenteditable] *), [role=tablist]")].filter((g) => g.offsetParent).map((g) => {
      const it = [...g.querySelectorAll<HTMLElement>("[role=radio], [role=tab]")].filter((b) => b.closest("[role=radiogroup], [role=tablist]") === g && !(b as HTMLButtonElement).disabled);
      return it.filter((b) => b.tabIndex === 0).length === 1 ? "" : g.outerHTML.slice(0, 80);
    }).filter(Boolean));
    await expect.poll(() => bad).toEqual([]);
    const n = right.locator("input[type=number]:visible").first();
    if (await n.count()) {
      await n.evaluate((e: HTMLInputElement) => { e.min = "0"; e.max = "50"; e.step = "1"; });
      await n.focus();
      await n.fill("20");
      await page.keyboard.press("ArrowUp"); await expect(n).toHaveValue("21");
      await page.keyboard.press("Shift+ArrowUp"); await expect(n).toHaveValue("31");
      await page.keyboard.press("PageDown"); await expect(n).toHaveValue("21");
      await page.keyboard.press("End"); await expect(n).toHaveValue("50");
      await page.keyboard.press("Home"); await expect(n).toHaveValue("0");
    }
    const r = right.locator("input[type=range]:visible").first();
    if (await r.count()) {
      await expect(r).toHaveAttribute("aria-valuenow", /.+/);
      await expect(r).toHaveAttribute("aria-valuemin", /.+/);
      await expect(r).toHaveAttribute("aria-valuemax", /.+/);
    }
  });

  test("4. hộp liên kết + hộp tuỳ chọn: Esc đóng, trả focus; Tab bị nhốt trong hộp", async ({ page }) => {
    const c = await open(page, "?doc=post");
    const el = await clickEnd(c, "Đoạn thứ hai.");
    await page.keyboard.press("Shift+ArrowLeft");
    await page.keyboard.press(`${mod}+k`);
    await expect(page.locator(".ecx-link-popover")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.locator(".ecx-link-popover")).toHaveCount(0);
    expect(await activeInfo(page)).toMatchObject({ inFrame: true });
    void el;
    // hộp thoại tuỳ chọn
    const opt = page.getByRole("button", { name: "Tuỳ chọn", exact: true });
    await opt.focus();
    await page.keyboard.press("Enter");
    await expect(page.locator(".ecx-menu [role^=menuitem]").first()).toBeFocused();
    await page.getByRole("menuitem", { name: /Tuỳ chọn trình soạn/ }).focus();
    await page.keyboard.press("Enter");
    const dlg = page.getByRole("dialog");
    await expect(dlg).toBeVisible();
    for (let i = 0; i < 40; i++) {
      await page.keyboard.press("Tab");
      expect(await page.evaluate(() => !!document.activeElement?.closest("[role=dialog]"))).toBe(true);
    }
    for (let i = 0; i < 40; i++) {
      await page.keyboard.press("Shift+Tab");
      expect(await page.evaluate(() => !!document.activeElement?.closest("[role=dialog]"))).toBe(true);
    }
    await page.keyboard.press("Escape");
    await expect(dlg).toHaveCount(0);
    await expect(opt).toBeFocused();
  });

  test("4b. chọn màu (Inspector › Màu): mở, mũi tên + Enter chọn, Esc trả focus", async ({ page }) => {
    await open(page, "?doc=post");
    await page.evaluate(() => { const s = (window as any).__ecx.store; s.select([s.getState().docs.root.blocks.find((b: any) => b.type === "paragraph").id]); });
    const right = page.locator(".ecx-right");
    await right.locator("[role=tab]").nth(1).focus(); // Kiểu dáng
    await page.keyboard.press("Enter");
    const sec = right.getByRole("button", { name: /^Màu(\s|$)/ }).first();
    await expect(sec).toBeVisible();
    if ((await sec.getAttribute("aria-expanded")) === "false") { await sec.focus(); await page.keyboard.press("Enter"); }
    const btn = right.locator(".ecx-color-row-btn:visible").first();
    await expect(btn).toBeVisible();
    await btn.focus();
    await page.keyboard.press("Enter");
    const cells = page.locator(".ecx-color-cell");
    await expect(cells.first()).toBeVisible();
    await expect(cells.first()).toBeFocused();
    await page.keyboard.press("ArrowRight");
    await expect(cells.nth(1)).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(cells.first()).toHaveCount(0);
    await expect(btn).toBeFocused();
    await page.keyboard.press("Enter");
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Enter");
    await expect(cells.first()).toHaveCount(0);
    await expect(btn).toBeFocused();
    await expect(btn.locator(".ecx-color-value")).not.toHaveText(/không|none/i);
  });

  test("5. không bẫy focus trong canvas: Esc chọn khối, Alt+F10 sang thanh công cụ, Tab ra ngoài", async ({ page }) => {
    const c = await open(page, "?doc=post");
    await clickEnd(c, "Đoạn thứ hai.");
    await page.keyboard.press("Escape");
    expect((await state(page)).selection.ids.length).toBe(1);
    const seen = new Set<string>();
    for (let i = 0; i < 60; i++) {
      await page.keyboard.press("Tab");
      const a = await activeInfo(page);
      seen.add(a?.inFrame ? "frame" : "outer");
      if (!a?.inFrame) break;
    }
    expect(seen.has("outer")).toBe(true);
  });

  test("6. vòng focus nhìn thấy rõ (≥3:1)", async ({ page }) => {
    await open(page, "?doc=post");
    const btn = page.getByRole("button", { name: "Thêm khối" }).first();
    await page.keyboard.press("Tab");
    await btn.focus();
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Tab");
    const ratio = await page.evaluate(() => {
      const a = document.activeElement as HTMLElement;
      const cs = getComputedStyle(a);
      const rgb = (s: string) => (s.match(/[\d.]+/g) ?? []).slice(0, 4).map(Number);
      const lum = ([r, g, b]: number[]) => { const f = (v: number) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
      const bgOf = (e: Element | null): number[] => { while (e) { const c = rgb(getComputedStyle(e).backgroundColor); if (c.length === 3 || (c.length === 4 && c[3] > 0.9)) return c; e = e.parentElement; } return [255, 255, 255]; };
      const w = parseFloat(cs.outlineWidth); const oc = rgb(cs.outlineColor);
      if (cs.outlineStyle === "none" || !w) return { w: 0, r: 0, tag: a.tagName };
      const l1 = lum(oc), l2 = lum(bgOf(a.parentElement));
      return { w, r: (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05), tag: a.tagName };
    });
    expect(ratio.w).toBeGreaterThanOrEqual(2);
    expect(ratio.r).toBeGreaterThanOrEqual(3);
  });
});

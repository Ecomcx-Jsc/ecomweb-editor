import { expect, test, type Page } from "@playwright/test";
import { canvas } from "./helpers";

/** Plan 72 — AI thao tác khối: op giả đưa thẳng vào editor.runAiOps, kiểm hiệu ứng + duyệt + đo khung hình. */
const t = (text: string) => ({ type: "text", text });
const p = (text: string) => ({ type: "paragraph", content: [t(text)] });
const DOC = { type: "doc", content: [
  { type: "heading", attrs: { level: 1 }, content: [t("Bếp Cỏ — bếp nhà giữa phố")] },
  p("Bếp Cỏ mở cửa từ 2019, nấu món Bắc theo mùa."),
  p("Thực đơn đổi mỗi tuần. Nhận đặt bàn nhóm tới 20 người."),
  { type: "image", attrs: { src: "http://localhost:5199/sample.svg", alt: "Gian bếp", width: 400, height: 200 } },
  p("Thực đơn đổi mỗi tuần theo rau vườn có được."),
] };

async function openDoc(page: Page, size = { width: 1440, height: 900 }) {
  await page.setViewportSize(size);
  await page.addInitScript((d) => { (window as any).__INJECT_DOC__ = d; }, DOC);
  await page.goto("/");
  const c = canvas(page);
  await expect(c.locator("p", { hasText: "Bếp Cỏ mở cửa" }).first()).toBeVisible({ timeout: 20_000 });
  await page.waitForFunction(() => !!(window as any).__ecx?.ai);
  return c;
}
const blocks = (page: Page) => page.evaluate(() => (window as any).__ecx.store.getState().docs.root.blocks.map((b: any) => ({ id: b.id, type: b.type, attrs: b.attrs, text: (b.inline ?? []).map((n: any) => n.text ?? "").join("") })));
const run = (page: Page, ops: unknown[], opts: unknown = {}) => page.evaluate(async ([o, x]) => {
  const r = await (window as any).__ecx.ai.run(o, x);
  return { applied: r.applied, skipped: r.skipped, warnings: r.warnings, changes: r.changes.length };
}, [ops, opts] as const);

test("mỗi loại op chạy có con trỏ AI; cả đợt là một bước hoàn tác; ≤ 9 s", async ({ page }) => {
  const c = await openDoc(page);
  const b0 = await blocks(page);
  const [h, p1, p2, img, p3] = b0.map((b: any) => b.id);
  const sawCursor = page.evaluate(() => new Promise<boolean>((res) => { const t0 = performance.now(); const f = () => { const e = document.querySelector<HTMLElement>(".ecx-ai-cursor"); if (e && e.style.opacity === "1") res(true); else if (performance.now() - t0 > 6000) res(false); else requestAnimationFrame(f); }; f(); }));
  const t0 = Date.now();
  const r = await run(page, [
    { op: "move", ids: [img], index: 1, label: "Chuyển ảnh lên dưới tiêu đề" },
    { op: "insert", index: 3, block: { type: "paragraph", text: "Đặt bàn tối nay: **gọi ngay**" }, label: "Thêm đoạn" },
    { op: "insert", index: 4, block: { type: "buttons", children: [{ type: "button", attrs: { text: "Đặt bàn" } }] }, label: "Thêm nút" },
    { op: "set", id: h, attrs: { level: 2 } },
    { op: "style", id: p1, parts: { "color.background": "#f6efe6", padding: "20px" } },
    { op: "style", id: p1, device: "mobile", parts: { padding: "8px" } },
    { op: "style", id: p1, parts: { customCss: "selector { letter-spacing: .02em }" } },
    { op: "text", id: p3, markdown: "Thực đơn đổi **mỗi tuần**." },
    { op: "transform", id: p2, to: "heading" },
    { op: "blockStyle", id: p3, name: "lead" },
    { op: "duplicate", id: p3 },
    { op: "remove", ids: [p3] },
    { op: "set", id: "khong-co", attrs: { level: 2 } },
  ]);
  const took = Date.now() - t0;
  expect(await sawCursor).toBe(true);
  expect(r.applied).toBe(12);
  expect(r.skipped.length).toBe(1);
  expect(took).toBeLessThan(9500);
  const b1 = await blocks(page);
  expect(b1[1].type).toBe("image");
  expect(b1.find((b: any) => b.id === h).attrs.level).toBe(2);
  expect(b1.find((b: any) => b.id === p1).attrs.style.customCss).toContain("letter-spacing");
  expect(b1.some((b: any) => b.id === p3)).toBe(false);
  await expect(page.locator(".ecx-ai-bar")).toBeVisible();
  // Một lần hoàn tác = cả đợt
  await page.evaluate(() => (window as any).__ecx.store.undo());
  expect(JSON.stringify(await blocks(page))).toBe(JSON.stringify(b0));
  await expect(c.locator("p", { hasText: "Bếp Cỏ mở cửa" }).first()).toBeVisible();
});

test("duyệt: dấu lề, bỏ từng chỗ, hoàn tác tất cả, giữ tất cả", async ({ page }) => {
  await openDoc(page);
  const b0 = await blocks(page);
  const [h, , , img] = b0.map((b: any) => b.id);
  await run(page, [
    { op: "move", ids: [img], index: 1 },
    { op: "insert", index: 5, block: { type: "paragraph", text: "Thêm mới" } },
    { op: "set", id: h, attrs: { level: 3 } },
    { op: "remove", ids: [b0[4].id] },
  ]);
  await expect(page.locator(".ecx-ai-mark")).toHaveCount(4);
  await expect(page.locator(".ecx-ai-bar")).toContainText("4");
  for (const k of ["insert", "move", "attrs", "remove"]) await expect(page.locator(`[data-ecx-ai-mark="${k}"]`)).toHaveCount(1);
  // Bỏ riêng chỗ thuộc tính
  await page.locator('[data-ecx-ai-mark="attrs"]').click();
  await expect(page.locator(".ecx-ai-card")).toContainText("level");
  await page.locator('.ecx-ai-card [data-act="discard"]').click();
  await expect.poll(async () => (await blocks(page)).find((b: any) => b.id === h).attrs.level).toBe(1);
  await expect(page.locator(".ecx-ai-mark")).toHaveCount(3);
  // Xem từng chỗ
  await page.locator('[data-act="walk"]').click();
  await expect(page.locator(".ecx-ai-card")).toBeVisible();
  await page.keyboard.press("ArrowRight");
  await page.locator('[data-act="next"]').click();
  // Hoàn tác tất cả (còn ba chỗ) → như cũ
  await page.locator('[data-act="undo-all"]').click();
  expect(JSON.stringify((await blocks(page)).map((b: any) => b.id))).toBe(JSON.stringify(b0.map((b: any) => b.id)));
  await expect(page.locator(".ecx-ai-bar")).toHaveCount(0);
  // Chạy lại rồi Giữ tất cả
  await run(page, [{ op: "set", id: h, attrs: { level: 4 } }, { op: "insert", index: 1, block: { type: "paragraph", text: "x" } }]);
  await page.locator('[data-act="keep-all"]').click();
  await expect(page.locator(".ecx-ai-bar")).toHaveCount(0);
  expect((await blocks(page))[0].attrs.level).toBe(4);
});

test("người dùng chen vào → AI tạm dừng; Tiếp tục chạy tiếp; khối vừa sửa bị bỏ op", async ({ page }) => {
  const c = await openDoc(page);
  const b0 = await blocks(page);
  const [h, p1, p2] = b0.map((b: any) => b.id);
  const done = page.evaluate(async ([o]) => { const r = await (window as any).__ecx.ai.run(o); return { applied: r.applied, skipped: r.skipped }; }, [[
    { op: "set", id: h, attrs: { level: 2 } },
    { op: "insert", index: 1, block: { type: "paragraph", text: "Đoạn AI một" } },
    { op: "set", id: p2, attrs: { anchor: "hai" } },
    { op: "insert", index: 2, block: { type: "paragraph", text: "Đoạn AI hai" } },
  ]] as const);
  await page.waitForTimeout(250);
  // Bấm vào đoạn p2 trong lúc AI chạy
  await c.locator("p", { hasText: "Thực đơn đổi mỗi tuần. Nhận" }).first().click();
  await expect(page.locator(".ecx-ai-pause")).toBeVisible();
  const frozen = (await blocks(page)).length;
  await page.waitForTimeout(900);
  expect((await blocks(page)).length).toBe(frozen);
  await page.locator('.ecx-ai-pause [data-act="go"]').click();
  const r = await done;
  expect(r.skipped.some((s: any) => s.reason.includes("bạn vừa sửa"))).toBe(true);
  expect((await blocks(page)).find((b: any) => b.id === p2).attrs.anchor).toBeUndefined();
  void p1;
});

test("giảm chuyển động: áp ngay, không bay con trỏ, nháy viền 1 lần", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openDoc(page);
  const b0 = await blocks(page);
  const t0 = Date.now();
  const flashed = page.evaluate(() => new Promise<boolean>((res) => { const f = () => { const d = document.querySelector<HTMLIFrameElement>("iframe[data-ecx-canvas]")!.contentDocument!; if (d.querySelector('[data-ecx-ai="flash"]')) res(true); else requestAnimationFrame(f); setTimeout(() => res(false), 3000); }; f(); }));
  const r = await run(page, [{ op: "move", ids: [b0[3].id], index: 1 }, { op: "insert", index: 2, block: { type: "paragraph", text: "x" } }, { op: "set", id: b0[0].id, attrs: { level: 2 } }]);
  expect(r.applied).toBe(3);
  expect(Date.now() - t0).toBeLessThan(1800);
  expect(await flashed).toBe(true);
  expect(await page.evaluate(() => { const e = document.querySelector<HTMLElement>(".ecx-ai-cursor"); return !e || e.style.opacity !== "1"; })).toBe(true);
});

test("Inspector mở đúng khối + đúng tab khi AI chỉnh thuộc tính", async ({ page }) => {
  await openDoc(page);
  const b0 = await blocks(page);
  const pr = run(page, [{ op: "style", id: b0[1].id, parts: { "color.background": "#eaf2f6" } }, { op: "set", id: b0[2].id, attrs: { anchor: "x" } }]);
  await expect(page.locator('.ecx-inspector [role="tab"][aria-selected="true"]').first()).toContainText(/Kiểu dáng|Styles?/, { timeout: 5000 });
  await expect(page.locator(".ecx-ai-chip")).toBeVisible({ timeout: 5000 });
  await expect(page.locator('.ecx-inspector [role="tab"][aria-selected="true"]').first()).toContainText(/Nâng cao|Advanced/, { timeout: 6000 });
  await pr;
  expect((await blocks(page))[1].attrs.style.color.background).toBe("#eaf2f6");
});

test("dựng section: bộ khung xám → đổ dần → sửa sau tự kiểm; giảm chuyển động hiện một lần", async ({ page }) => {
  await openDoc(page);
  const spec = { block: { type: "group", children: [
    { type: "heading", attrs: { level: 2 }, text: "Ba món nên thử" },
    { type: "columns", children: [0, 1, 2].map((i) => ({ type: "column", children: [{ type: "image", attrs: { src: "http://localhost:5199/sample.svg", alt: `m${i}` } }, { type: "heading", attrs: { level: 3 }, text: `Món ${i}` }, { type: "paragraph", text: `Mô tả món số ${i}, nấu theo mùa.` }] })) },
  ] } };
  const sawSkel = page.evaluate(() => new Promise<boolean>((res) => { const t0 = performance.now(); const f = () => { const d = document.querySelector<HTMLIFrameElement>("iframe[data-ecx-canvas]")!.contentDocument!; if (d.querySelector('[data-ecx-ai="skel"]')) res(true); else if (performance.now() - t0 > 5000) res(false); else requestAnimationFrame(f); }; f(); }));
  const r = await page.evaluate(async (s) => {
    const r = await (window as any).__ecx.ai.build(s, { fixes: (root: any) => [{ op: "style", id: root.id, parts: { padding: "24px" } }] });
    return { applied: r.applied, root: r.root.id };
  }, spec);
  expect(await sawSkel).toBe(true);
  expect(r.applied).toBe(2);
  const b = await blocks(page);
  expect(b[b.length - 1].type).toBe("group");
  expect(b[b.length - 1].attrs.style.padding).toBeTruthy();
  const texts = await page.evaluate(() => { const out: string[] = []; const w = (l: any[]) => l.forEach((x) => { if (x.inline) out.push(x.inline.map((n: any) => n.text ?? "").join("")); if (x.content) w(x.content); }); w((window as any).__ecx.store.getState().docs.root.blocks); return out; });
  expect(texts).toContain("Mô tả món số 2, nấu theo mùa.");
  await page.evaluate(() => (window as any).__ecx.store.undo());
  expect((await blocks(page)).some((x: any) => x.type === "group")).toBe(false);
});

for (const size of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
  test(`khung hình khi AI chạy ${size.width}px: không khung > 50 ms`, async ({ page }) => {
    await openDoc(page, size);
    const b0 = await blocks(page);
    await page.evaluate(() => {
      const w = window as any; w.__dt = []; let last = performance.now(); w.__stop = false;
      const f = (n: number) => { w.__dt.push(n - last); last = n; if (!w.__stop) requestAnimationFrame(f); };
      requestAnimationFrame(f);
    });
    await run(page, [
      { op: "move", ids: [b0[3].id], index: 1 },
      { op: "insert", index: 2, block: { type: "paragraph", text: "Đoạn AI viết chạy chữ từng mẩu một cho giống người thật." } },
      { op: "style", id: b0[1].id, parts: { "color.background": "#f6efe6", padding: "20px" } },
      { op: "remove", ids: [b0[4].id] },
    ]);
    const dt: number[] = await page.evaluate(() => { (window as any).__stop = true; return (window as any).__dt.slice(2); });
    const max = Math.max(...dt), avg = dt.reduce((a, x) => a + x, 0) / dt.length;
    console.log(`AI-FPS ${size.width}: khung=${dt.length} trung bình ${avg.toFixed(1)} ms (${(1000 / avg).toFixed(0)} fps) tối đa ${max.toFixed(0)} ms`);
    expect(max).toBeLessThan(50);
  });
}

test("xoá: vạch 'Đã xoá · Khôi phục' chiếm chỗ trong luồng, ở lại tới khi duyệt; Khôi phục mở lại khối", async ({ page }) => {
  const c = await openDoc(page);
  const b0 = await blocks(page);
  const nextTop = () => c.locator("p", { hasText: "Thực đơn đổi mỗi tuần theo rau" }).first().evaluate((e) => e.getBoundingClientRect().top);
  const before = await nextTop();
  await run(page, [{ op: "remove", ids: [b0[2].id] }]);
  const tomb = c.locator("[data-ecx-ai-tomb]");
  await expect(tomb).toHaveCount(1);
  await expect(tomb).toContainText(/Đã xoá|Deleted/);
  await page.waitForTimeout(600);
  // chiếm chỗ thật: khối dưới nằm ngay dưới vạch (không đè, không để khoảng trống)
  const tb = await tomb.evaluate((e) => e.getBoundingClientRect());
  expect(tb.height).toBeGreaterThan(20); expect(tb.height).toBeLessThan(60);
  const gap = await c.locator("p", { hasText: "Nhận đặt bàn" }).count();
  expect(gap).toBe(0);
  const img = await c.locator("img").first().evaluate((e) => e.getBoundingClientRect().top);
  expect(img - (tb.top + tb.height)).toBeLessThan(48);
  expect(img).toBeGreaterThanOrEqual(tb.top + tb.height - 1);
  expect(await nextTop()).toBeLessThan(before);
  await page.waitForTimeout(3500);
  await expect(tomb).toHaveCount(1); // không tự biến mất
  await tomb.locator("button").click();
  await expect(c.locator("p", { hasText: "Nhận đặt bàn" })).toHaveCount(1, { timeout: 3000 });
  await expect(tomb).toHaveCount(0);
  expect((await blocks(page)).map((b: any) => b.id)).toEqual(b0.map((b: any) => b.id));
});

test("xoá: vạch ở lại tới Giữ tất cả rồi biến mất; giảm chuyển động vẫn có vạch", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const c = await openDoc(page);
  const b0 = await blocks(page);
  await run(page, [{ op: "remove", ids: [b0[2].id] }]);
  await expect(c.locator("[data-ecx-ai-tomb]")).toHaveCount(1);
  await page.getByRole("button", { name: /Giữ tất cả|Keep all/ }).click();
  await expect(c.locator("[data-ecx-ai-tomb]")).toHaveCount(0);
  expect((await blocks(page)).length).toBe(b0.length - 1);
});

test("Inspector: ô màu chuyển màu từng bước, chỉ sáng đúng ô, con trỏ AI tới ô", async ({ page }) => {
  await openDoc(page);
  const b0 = await blocks(page);
  const seenP = page.evaluate(() => new Promise<{ colors: string[]; keys: string[]; max: number }>((res) => {
    const out = new Set<string>(), keys = new Set<string>(); let max = 0, started = 0;
    const f = () => {
      const hl = document.querySelectorAll('.ecx-inspector [data-ecx-ai="hl"]');
      max = Math.max(max, hl.length);
      hl.forEach((h) => keys.add(h.getAttribute("data-ecx-key") ?? ""));
      const d = document.querySelector<HTMLElement>('.ecx-inspector [data-ecx-ai="hl"] .ecx-color-dot');
      if (d) { started ||= performance.now(); out.add(getComputedStyle(d).backgroundColor); }
      if ((started && performance.now() - started > 900) || performance.now() > 12000) res({ colors: [...out], keys: [...keys], max }); else requestAnimationFrame(f);
    };
    f();
  }));
  const pr = run(page, [{ op: "style", id: b0[1].id, parts: { "color.background": "#eaf2f6" } }]);
  const seen = await seenP;
  expect(seen.keys).toEqual(["color.background"]);
  expect(seen.max).toBe(1);
  expect(seen.colors.length).toBeGreaterThan(2);
  await pr;
  await expect(page.locator('.ecx-inspector [data-ecx-ai="hl"]')).toHaveCount(0);
});

/** Theo dõi ô đang sáng trong Inspector: khoá, số ô sáng tối đa và dãy giá trị của núm / công tắc (tới 900 ms sau khi bắt đầu chạy giá trị). */
const watchHl = (page: Page, pick: "range" | "checkbox") => page.evaluate((kind) => new Promise<{ vals: Array<number | boolean>; keys: string[]; max: number }>((res) => {
  const vals: Array<number | boolean> = [], keys = new Set<string>(); let max = 0, started = 0;
  const f = () => {
    const hl = document.querySelectorAll('.ecx-inspector [data-ecx-ai="hl"]');
    max = Math.max(max, hl.length);
    hl.forEach((h) => keys.add(h.getAttribute("data-ecx-key") ?? ""));
    const i = document.querySelector<HTMLInputElement>(`.ecx-inspector [data-ecx-ai="hl"] input[type="${kind}"]`);
    if (i) { started ||= performance.now(); const v = kind === "range" ? Number(i.value) : i.checked; if (vals[vals.length - 1] !== v) vals.push(v); }
    if ((started && performance.now() - started > 900) || performance.now() > 12000) res({ vals, keys: [...keys], max }); else requestAnimationFrame(f);
  };
  f();
}), pick);

test("Inspector: thanh trượt chạy núm từng bước tới giá trị mới, chỉ sáng đúng ô", async ({ page }) => {
  await openDoc(page);
  const b0 = await blocks(page);
  const seenP = watchHl(page, "range");
  const pr = run(page, [{ op: "style", id: b0[1].id, parts: { transform: { rotate: 40 } } }]);
  const seen = await seenP;
  expect(seen.keys).toEqual(["transform.rotate"]);
  expect(seen.max).toBe(1);
  expect(seen.vals.length).toBeGreaterThan(3); // núm đi qua nhiều giá trị, không nhảy một phát
  expect(seen.vals[seen.vals.length - 1]).toBe(40);
  expect(seen.vals.some((v) => typeof v === "number" && v > 0 && v < 40)).toBe(true);
  await pr;
  await expect(page.locator('.ecx-inspector [data-ecx-ai="hl"]')).toHaveCount(0);
  expect((await blocks(page))[1].attrs.style.transform.rotate).toBeTruthy();
});

test("Inspector: công tắc gạt từ tắt sang bật, chỉ sáng đúng ô", async ({ page }) => {
  await openDoc(page);
  const b0 = await blocks(page);
  const seenP = watchHl(page, "checkbox");
  const pr = run(page, [{ op: "style", id: b0[1].id, parts: { position: { type: "sticky", top: "0px" } } }]);
  const seen = await seenP;
  expect(seen.keys).toEqual(["position"]);
  expect(seen.max).toBe(1);
  expect(seen.vals).toEqual([true, false, true]); // công tắc về vị trí cũ (tắt) rồi gạt sang bật
  await pr;
  await expect(page.locator('.ecx-inspector [data-ecx-ai="hl"]')).toHaveCount(0);
  await expect(page.locator('.ecx-inspector [data-ecx-key="position"] input[type="checkbox"]')).toBeChecked();
});

test("Inspector: ô hover.lift — con trỏ bấm thẻ Rê chuột, bật ô, rồi trả về thẻ Thường", async ({ page }) => {
  await openDoc(page);
  const b0 = await blocks(page);
  const seenP = watchHl(page, "checkbox");
  const pr = run(page, [{ op: "style", id: b0[1].id, state: "hover", parts: { lift: true } }]);
  const seen = await seenP;
  expect(seen.keys).toEqual(["hover.lift"]);
  await pr;
  expect((await blocks(page))[1].attrs.style.hover.lift).toBeTruthy();
  const tabs = page.locator('.ecx-inspector .ecx-state-tabs [role="tab"]');
  await expect(tabs.nth(0)).toHaveAttribute("aria-selected", "true");
  await expect(tabs.nth(1)).toHaveAttribute("aria-selected", "false");
});

test("khối plugin: AI chèn + variation + ô plugin tự vẽ sáng đúng khoá; gắn dữ liệu hiện giá trị thật, hoàn tác được", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript((d) => { (window as any).__INJECT_DOC__ = d; }, DOC);
  await page.goto("/?plugin=1");
  const c = canvas(page);
  await expect(c.locator("p", { hasText: "Bếp Cỏ mở cửa" }).first()).toBeVisible({ timeout: 20_000 });
  await page.waitForFunction(() => !!(window as any).__ecx?.ai);
  const b0 = await blocks(page);
  const r = await run(page, [
    { op: "insert", index: 1, block: { type: "acme/notice", children: [{ type: "paragraph", text: "Lưu ý" }] } },
  ]);
  expect(r.applied).toBe(1);
  const nid = (await blocks(page))[1].id;
  const r2 = await run(page, [{ op: "variation", id: nid, name: "warn" }, { op: "set", id: nid, attrs: { acmeNote: "x" } }]);
  expect(r2.applied).toBeGreaterThanOrEqual(1);
  await expect(c.locator(".acme-notice.is-warn")).toBeVisible();
  // gắn dữ liệu: tiêu đề ← nguồn plugin; khung soạn hiện giá trị thật, Inspector hiện nguồn
  const h = b0[0].id;
  await run(page, [{ op: "bind", id: h, attr: "content", source: "acme/product", args: { field: "price" } }]);
  await expect(c.locator("h1[data-ecx-bound], h2[data-ecx-bound]").first()).toHaveText("199.000 ₫", { timeout: 5000 });
  await expect(page.locator('.ecx-inspector [role="tab"][aria-selected="true"]').first()).toContainText(/Cài đặt|Settings/);
  await expect(page.getByLabel("Nội dung: lấy từ")).toHaveValue("acme/product");
  await page.evaluate(() => (window as any).__ecx.store.undo());
  await expect(c.locator("[data-ecx-bound]")).toHaveCount(0);
});

import { expect, test, type Page } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { canvas } from "./helpers";
import { COMMON_DOC } from "./fixtures/themes";

/**
 * Đợt 13 — trạng thái & khung soạn: chọn / rê chuột / đang gõ / khối rỗng có placeholder (bố cục không được xê dịch),
 * thiết bị × thu nhỏ, CSS độc (chrome ngoài iframe còn dùng được, khung rỗng có cảnh báo + nút tắt CSS),
 * bài 1 khối / 300 khối (hiệu năng), khối do website vẽ (ServerBlock).
 */
const here = path.dirname(fileURLToPath(import.meta.url));
const CORE = process.env.W13_CORE ?? "/Volumes/SSD-1/Code/ecomweb/core/ecomweb/.worktrees/t_e2fdaf41";
const OUT = process.env.W13_OUT ?? path.join(CORE, "tests/hermes/w13");
const SHOTS = process.env.W13_SHOTS ?? path.join(CORE, "tests/reports/w13-shots");
const PUB = path.resolve(here, "../playground/public");
mkdirSync(path.join(OUT, "states.d"), { recursive: true });
mkdirSync(SHOTS, { recursive: true });

const write = (name: string, css: string) => { writeFileSync(path.join(PUB, name), css); return `/${name}`; };
const STATES_CSS = `body{margin:0;font:17px/1.65 system-ui,sans-serif;color:#1f2937}
h1.entry-title{font-size:34px;margin:16px 0 10px}
.entry-content{--ecx-flow:1.4em}
.entry-content>*+*{margin-top:1.4em}
.entry-content>*:first-child{border-top:3px solid #d00;padding-top:8px}
.entry-content>*:last-child{border-bottom:3px solid #00d;padding-bottom:8px}
.entry-content>*:nth-child(2n){background:#f7f7fb}
.entry-content h2{font-size:27px;color:#0b486b}
.entry-content blockquote{border-left:4px solid #94a3b8;padding-left:14px;color:#475569}
.card{padding:12px;border:1px solid #ddd}`;
write("_w13-states.css", STATES_CSS);
write("_w13-hostile-hide.css", "*{display:none!important}");
write("_w13-hostile-fixed.css", "p{position:fixed!important;top:0;left:0;width:220px;height:60px}.ecx-canvas-col{position:fixed!important;top:0;left:0}");
write("_w13-hostile-z.css", "*{z-index:2147483647!important;position:relative}html{overflow:hidden}body{overflow:hidden}");
write("_w13-hostile-overflow.css", "html{overflow:hidden}html,body{height:100%;overflow:hidden}");
// CSS @media nhiều mốc (dùng cho test thiết bị × thu nhỏ: đọc cỡ chữ để biết media query nào bật)
write("_w13-states-media.css", `body{margin:0;font:15px/1.55 system-ui,sans-serif}
.entry-content p{margin:0 0 1em;font-size:15px}
@media (min-width:480px){.entry-content p{font-size:16px}}
@media (min-width:600px){.entry-content p{font-size:17px}}
@media (min-width:768px){.entry-content p{font-size:18px}}
@media (min-width:1024px){.entry-content p{font-size:19px}}
@media (min-width:1440px){.entry-content p{font-size:20px}}`);

const T = (text: string) => ({ type: "text", text });
const P = (cls: string, text: string) => ({ type: "paragraph", attrs: { className: cls }, content: text ? [T(text)] : [] });
const STATES_DOC = { type: "doc", content: [
  P("s-open", "Đoạn mở đầu của bài viết, đủ dài để xuống dòng ở cột 760px và để thấy bố cục có xê dịch hay không khi chọn."),
  { type: "heading", attrs: { level: 2, className: "s-h2" }, content: [T("Tiêu đề cấp hai")] },
  { type: "group", attrs: { align: "wide", className: "s-wide", style: { layout: { type: "grid", columns: { base: 3, tablet: 3, mobile: 1 } }, gap: { base: "md" } } }, content: [1, 2, 3].map((n) => ({ type: "group", attrs: { className: "card" }, content: [P("", `Thẻ số ${n}: nội dung thẻ.`)] })) },
  { type: "image", attrs: { className: "s-img", src: "/sample.svg", alt: "Ảnh mẫu", align: "wide" } },
  { type: "bulletList", content: [{ type: "listItem", content: [P("", "Mục thứ nhất")] }, { type: "listItem", content: [P("", "Mục thứ hai")] }] },
  P("s-empty", ""),
  P("s-last", "Đoạn kết của bài viết."),
] };

const rects = (page: Page) => canvas(page).locator(".ecx-canvas-root").evaluate((root) => {
  const rt = root.getBoundingClientRect();
  return Array.from(root.children).map((el) => { const r = el.getBoundingClientRect(); return { cls: String(el.className).slice(0, 60), left: Math.round((r.left - rt.left) * 10) / 10, top: Math.round((r.top - rt.top) * 10) / 10, width: Math.round(r.width * 10) / 10, height: Math.round(r.height * 10) / 10 }; });
});

function diffRects(a: Array<{ cls: string; left: number; top: number; width: number; height: number }>, b: typeof a, ignoreCls?: RegExp) {
  const out: string[] = [];
  if (a.length !== b.length) out.push(`số khối: ${a.length} → ${b.length}`);
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    if (ignoreCls && ignoreCls.test(a[i].cls)) continue;
    for (const k of ["left", "top", "width", "height"] as const) {
      if (Math.abs(a[i][k] - b[i][k]) > 0.6) out.push(`#${i} ${a[i].cls.split(" ").find((c) => /^s-|ecx-block/.test(c)) ?? ""} ${k}: ${a[i][k]} → ${b[i][k]}`);
    }
  }
  return out;
}

test.describe("w13 trạng thái + khung soạn", () => {
  test("chọn / rê chuột / đang gõ / khối rỗng placeholder — bố cục không xê dịch", async ({ page }) => {
    test.setTimeout(120_000);
    const results: Record<string, string[]> = {};
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.addInitScript((doc) => { (window as unknown as { __INJECT_DOC__: unknown }).__INJECT_DOC__ = doc; }, STATES_DOC);
    await page.goto(`/?bare=1&title=1&titleText=M%C3%B4%20h%C3%ACnh%20th%E1%BB%AD&contentWidth=760px&contentClass=entry-content&titleClass=entry-title&cssUrl=/_w13-states.css`);
    await expect(canvas(page).locator(".ecx-canvas-root .s-last")).toBeVisible();
    await page.waitForTimeout(500);
    const base = await rects(page);
    results.base = base.map((r) => JSON.stringify(r));

    // rê chuột qua từng khối
    for (let i = 0; i < base.length; i++) {
      const fy = await canvas(page).locator(".ecx-canvas-root .s-last").evaluate((el) => el.getBoundingClientRect().top);
      void fy;
      await page.mouse.move(900, 300 + i * 40);
      await page.waitForTimeout(120);
    }
    await page.mouse.move(5, 400);
    results.afterHover = diffRects(base, await rects(page));
    await page.screenshot({ path: path.join(SHOTS, "states-hover.png") });

    // chọn khối h2 (bấm vào chữ)
    const h2 = canvas(page).locator(".ecx-canvas-root .s-h2");
    await h2.click();
    await page.waitForTimeout(250);
    results.afterSelectH2 = diffRects(base, await rects(page));
    await page.screenshot({ path: path.join(SHOTS, "states-select-h2.png") });
    // đang gõ: gõ thêm chữ vào đoạn mở đầu
    await canvas(page).locator(".ecx-canvas-root .s-open").click();
    await page.waitForTimeout(200);
    results.afterClickOpen = diffRects(base, await rects(page));
    await page.keyboard.type(" Thêm chữ khi đang gõ.");
    await page.waitForTimeout(250);
    const typed = await rects(page);
    results.afterType = diffRects(base, typed);
    await page.screenshot({ path: path.join(SHOTS, "states-typing.png") });

    // khối rỗng: placeholder hiện, chọn/rê không làm lệch
    const empty = canvas(page).locator(".ecx-canvas-root .s-empty");
    const phInfo = await empty.evaluate((el) => { const cs = getComputedStyle(el); const r = el.getBoundingClientRect(); return { height: r.height, placeholder: el.getAttribute("data-placeholder"), before: getComputedStyle(el, "::before").content, after: getComputedStyle(el, "::after").content, text: el.textContent }; });
    results.emptyPlaceholder = [JSON.stringify(phInfo)];
    await empty.click();
    await page.waitForTimeout(200);
    results.afterSelectEmpty = diffRects(typed, await rects(page));
    await page.mouse.move(700, 500);
    await page.waitForTimeout(150);
    results.afterHoverEmpty = diffRects(typed, await rects(page));
    await page.screenshot({ path: path.join(SHOTS, "states-empty-placeholder.png") });

    // cấu trúc con trực tiếp của gốc nội dung (UI editor không được là con trong cây khối)
    const kids = await canvas(page).locator(".ecx-canvas-root").evaluate((root) => Array.from(root.children).map((c) => ({ tag: c.tagName.toLowerCase(), cls: String(c.className).slice(0, 70), type: c.getAttribute("data-type"), ui: c.getAttribute("data-ecx-ui") !== null })));
    results.rootChildren = kids.map((k) => JSON.stringify(k));
    writeFileSync(path.join(OUT, "states.d", "cls.json"), JSON.stringify(results, null, 1));
    const bad = Object.entries(results).filter(([k]) => /^after(Select|Hover|Click|Type)/.test(k)).filter(([, v]) => v.length > 0);
    expect(bad, bad.map(([k, v]) => `${k}: ${v.join("; ")}`).join("\n")).toEqual([]);
  });

  test("thiết bị × thu nhỏ: media query theo bề rộng thật, không scale", async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.addInitScript((doc) => { (window as unknown as { __INJECT_DOC__: unknown }).__INJECT_DOC__ = doc; }, STATES_DOC);
    // CSS có @media nhiều mốc → đọc font-size của p để biết media query nào đang bật
    await page.goto(`/?bare=1&title=1&titleText=M%C3%B4%20h%C3%ACnh&contentWidth=760px&contentClass=entry-content&titleClass=entry-title&cssUrl=/_w13-states-media.css`);
    await expect(canvas(page).locator(".ecx-canvas-root .s-last")).toBeVisible();
    await page.waitForTimeout(500);
    const read = () => canvas(page).locator(".ecx-canvas-root").evaluate((root) => {
      const f = root.ownerDocument.defaultView!.frameElement as HTMLIFrameElement; const fr = f.getBoundingClientRect(); const d = root.ownerDocument;
      const p = root.querySelector(".s-open")!; const cs = getComputedStyle(p);
      return { frameLeft: Math.round(fr.left), frameWidth: Math.round(fr.width), docClientW: d.documentElement.clientWidth, pFont: cs.fontSize, pLeft: Math.round(p.getBoundingClientRect().left), rootW: Math.round(root.getBoundingClientRect().width) };
    });
    const out: Record<string, unknown> = {};
    out.desktop = await read();
    for (const [name, label] of [["tablet", "Máy tính bảng"], ["mobile", "Điện thoại"], ["desktop", "Máy tính"]] as const) {
      await page.getByRole("button", { name: label, exact: true }).first().click();
      await page.waitForTimeout(450);
      out[name] = await read();
      await page.screenshot({ path: path.join(SHOTS, `states-device-${name}.png`) });
    }
    await page.getByRole("button", { name: /Thu nhỏ/ }).first().click();
    await page.waitForTimeout(600);
    out.zoomOut = await read();
    await page.screenshot({ path: path.join(SHOTS, "states-zoom-out.png") });
    out.zoomOutIsZoomedClass = await page.locator(".ecx-canvas-wrap.is-zoomed-out").count();
    writeFileSync(path.join(OUT, "states.d", "devices.json"), JSON.stringify(out, null, 1));
    // media query phải theo bề rộng thật của iframe: 1440→20px, 1024→19px, 768→18px, 390→15px
    const expected = (w: number) => (w >= 1440 ? "20px" : w >= 1024 ? "19px" : w >= 768 ? "18px" : w >= 600 ? "17px" : w >= 480 ? "16px" : "15px");
    const wrong: string[] = [];
    for (const [k, v] of Object.entries(out)) {
      if (k === "zoomOutIsZoomedClass") continue;
      const r = v as { docClientW: number; pFont: string };
      if (r.pFont !== expected(r.docClientW)) wrong.push(`${k}: iframe rộng ${r.docClientW} → font ${r.pFont}, mong đợi ${expected(r.docClientW)}`);
    }
    expect(wrong, wrong.join("\n")).toEqual([]);
  });

  test("CSS độc: chrome ngoài iframe dùng được + cảnh báo khung rỗng + nút tắt CSS", async ({ page }) => {
    test.setTimeout(180_000);
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.addInitScript((doc) => { (window as unknown as { __INJECT_DOC__: unknown }).__INJECT_DOC__ = doc; }, STATES_DOC);
    const out: Record<string, unknown> = {};
    for (const file of ["_w13-hostile-hide.css", "_w13-hostile-fixed.css", "_w13-hostile-z.css", "_w13-hostile-overflow.css"]) {
      const key = file.replace("_w13-hostile-", "").replace(".css", "");
      await page.goto(`/?bare=1&title=1&titleText=M%C3%B4%20h%C3%ACnh&contentWidth=760px&contentClass=entry-content&titleClass=entry-title&cssUrl=/${file}`);
      await page.waitForTimeout(1200);
      const chrome: Record<string, unknown> = {};
      const box = async (sel: string, strict = true) => { const loc = page.locator(sel).first(); const n = await loc.count(); if (!n) return null; const b = await loc.boundingBox(); return b ? { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height), inView: b.width > 0 && b.height > 0 && b.x >= 0 && b.y >= 0 && b.x + b.width <= 1440 && (strict ? b.y + b.height <= 1000 : b.y < 1000) } : null; };
      chrome.topbar = await box(".ecx-topbar");
      chrome.toolbar = await box(".ecx-toolbar");
      chrome.main = await box(".ecx-main");
      chrome.notice = await box(".ecx-canvas-notice");
      chrome.noticeText = (await page.locator(".ecx-canvas-notice").count()) ? (await page.locator(".ecx-canvas-notice").first().innerText()).replace(/\n/g, " | ") : null;
      // mở bảng Thêm khối + kiểm bảng phải (ở 1440 bảng phải MỞ SẴN — bấm "Cài đặt" lần 1 đóng, lần 2 mở lại)
      chrome.rightInitially = await box(".ecx-right", false);
      await page.getByRole("button", { name: "Thêm khối" }).first().click();
      await page.waitForTimeout(300);
      chrome.left = await box(".ecx-left", false);
      await page.getByRole("button", { name: "Cài đặt", exact: true }).first().click();
      await page.waitForTimeout(300);
      chrome.rightAfterFirstClick = await page.locator(".ecx-right").count();
      await page.getByRole("button", { name: "Cài đặt", exact: true }).first().click();
      await page.waitForTimeout(300);
      chrome.right = await box(".ecx-right", false);
      await page.screenshot({ path: path.join(SHOTS, `states-hostile-${key}.png`) });
      // nút tắt CSS (ca khung rỗng)
      const btn = page.locator(".ecx-canvas-notice button");
      if (await btn.count()) {
        await btn.first().click();
        await page.waitForTimeout(600);
        chrome.afterOff = { notice: await page.locator(".ecx-canvas-notice").count(), pVisible: await canvas(page).locator(".ecx-canvas-root .s-open").isVisible(), pText: (await canvas(page).locator(".ecx-canvas-root .s-open").innerText()).slice(0, 30) };
        await page.screenshot({ path: path.join(SHOTS, `states-hostile-${key}-css-off.png`) });
      }
      out[key] = chrome;
    }
    writeFileSync(path.join(OUT, "states.d", "hostile.json"), JSON.stringify(out, null, 1));
    const problems: string[] = [];
    for (const [k, v] of Object.entries(out)) {
      const c = v as Record<string, { inView?: boolean; x?: number; w?: number } | null>;
      for (const part of ["topbar", "main"]) if (!c[part] || !c[part]!.inView) problems.push(`${k}: chrome ${part} vỡ/ra ngoài khung nhìn (${JSON.stringify(c[part])})`);
      if (!c.left || !c.left.inView) problems.push(`${k}: bảng trái không mở được`);
      if (!c.right || !c.right.inView) problems.push(`${k}: bảng phải không mở được`);
    }
    expect(problems, problems.join("\n")).toEqual([]);
  });

  test("hiệu năng: bài 1 khối & 300 khối (mở + gõ)", async ({ page }) => {
    test.setTimeout(180_000);
    await page.setViewportSize({ width: 1440, height: 1000 });
    const out: Record<string, unknown> = {};
    // 1 khối
    const one = { type: "doc", content: [P("s-open", "Chỉ một đoạn văn duy nhất.")] };
    await page.addInitScript((doc) => { (window as unknown as { __INJECT_DOC__: unknown }).__INJECT_DOC__ = doc; }, one);
    await page.goto(`/?bare=1&contentWidth=760px&contentClass=entry-content&cssUrl=/_w13-states.css`);
    await expect(canvas(page).locator(".ecx-canvas-root .s-open")).toBeVisible();
    out.oneBlock = await canvas(page).locator(".ecx-canvas-root").evaluate((root) => { const r = root.getBoundingClientRect(); const p = root.querySelector(".s-open")!.getBoundingClientRect(); return { rootW: Math.round(r.width), rootLeft: Math.round(r.left), pW: Math.round(p.width), pLeft: Math.round(p.left) }; });
    // 300 khối
    const many = { type: "doc", content: Array.from({ length: 300 }, (_, i) => P(i === 299 ? "s-last" : `s-b${i}`, `Đoạn ${i}: Tiếng Việt có dấu để đo tốc độ gõ và vẽ lại khi tài liệu rất dài.`)) };
    await page.goto("about:blank");
    await page.addInitScript((doc) => { (window as unknown as { __INJECT_DOC__: unknown }).__INJECT_DOC__ = doc; }, many);
    const t0 = Date.now();
    await page.goto(`/?bare=1&contentWidth=760px&contentClass=entry-content&cssUrl=/_w13-states.css`);
    await expect(canvas(page).locator(".ecx-canvas-root .s-last")).toBeVisible();
    out.openMs = Date.now() - t0;
    await page.waitForTimeout(400);
    // gõ 10 ký tự vào đoạn cuối, đo tổng thời gian
    await canvas(page).locator(".ecx-canvas-root .s-last").click();
    await page.waitForTimeout(150);
    const t1 = Date.now();
    await page.keyboard.type("mười ký tự", { delay: 0 });
    const typed = await canvas(page).locator(".ecx-canvas-root .s-last").innerText();
    out.typeMs = Date.now() - t1;
    out.typeChars = "mười ký tự".length;
    out.typedOk = typed.includes("mười ký tự");
    out.blockCount = await canvas(page).locator(".ecx-canvas-root > .ecx-block").count();
    writeFileSync(path.join(OUT, "states.d", "perf.json"), JSON.stringify(out, null, 1));
    expect(out.typedOk, "chữ gõ vào bài 300 khối không vào").toBe(true);
  });

  test("khối do website vẽ (ServerBlock): HTML website nằm thẳng trong cây khối, không lớp bọc thừa", async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 1440, height: 1000 });
    const doc = { type: "doc", content: [
      { type: "acme/fact", attrs: { n: "7" } },
      P("s-after", "Đoạn sau khối website vẽ."),
    ] };
    await page.addInitScript((d) => { (window as unknown as { __INJECT_DOC__: unknown }).__INJECT_DOC__ = d; }, doc);
    await page.goto(`/?bare=1&serverBlock=1&contentWidth=760px&contentClass=entry-content&titleClass=entry-title&cssUrl=/_w13-states.css`);
    await page.waitForTimeout(1500);
    const info = await canvas(page).locator(".ecx-canvas-root").evaluate((root) => {
      const fact = root.querySelector(".site-fact");
      return { html: root.innerHTML.slice(0, 600), factFound: !!fact, factParent: fact?.parentElement?.className ?? null, factIsRootChild: fact?.parentElement === root, text: fact?.textContent ?? null, hasEcxServerBlock: !!root.querySelector(".ecx-server-block"), afterVisible: !!root.querySelector(".s-after") };
    });
    writeFileSync(path.join(OUT, "states.d", "serverblock.json"), JSON.stringify(info, null, 1));
    await page.screenshot({ path: path.join(SHOTS, "states-serverblock.png") });
    expect(info.factFound, "khối website vẽ không xuất hiện").toBe(true);
    expect(info.factIsRootChild, `lớp bọc thừa: cha=${info.factParent}`).toBe(true);
  });

  test("CSS editor 404 + không tải được website: nền mặc định (không Times), không gọi ra website", async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.addInitScript((doc) => { (window as unknown as { __INJECT_DOC__: unknown }).__INJECT_DOC__ = doc; }, STATES_DOC);
    const reqs: string[] = [];
    page.on("request", (r) => { const u = new URL(r.url()); if (u.origin !== `http://localhost:${process.env.PG_PORT ?? 5199}` && u.protocol !== "data:" && u.protocol !== "blob:") reqs.push(r.url()); });
    const consoleErrors: string[] = [];
    page.on("console", (m) => { if (m.type() === "error") consoleErrors.push(m.text()); });
    // cssUrl trỏ vào file không tồn tại (link 404) + không có CSS theme nào → nền mặc định của trình soạn
    await page.goto(`/?bare=1&title=1&titleText=M%C3%B4%20h%C3%ACnh&contentWidth=760px&contentClass=entry-content&titleClass=entry-title&cssUrl=/khong-ton-tai-w13.css`);
    await expect(canvas(page).locator(".ecx-canvas-root .s-last")).toBeVisible();
    await page.waitForTimeout(900);
    const probe = await canvas(page).locator(".ecx-canvas-root").evaluate((root) => {
      const p = root.querySelector(".s-open")!, cs = getComputedStyle(p), r = p.getBoundingClientRect();
      const t = root.ownerDocument.querySelector(".ecx-doc-title") as HTMLElement | null; const ts = t ? getComputedStyle(t) : null;
      return { pFont: cs.fontFamily, pSize: cs.fontSize, pLineHeight: cs.lineHeight, pWidth: Math.round(r.width), pLeft: Math.round(r.left), titleFont: ts?.fontFamily ?? null, titleSize: ts?.fontSize ?? null, notice: root.ownerDocument.querySelector(".ecx-canvas-notice")?.textContent ?? null };
    });
    const frameLeft = await page.locator("iframe[data-ecx-canvas]").evaluate((f) => Math.round(f.getBoundingClientRect().left));
    const report = { ...probe, frameLeft, pageLeft: frameLeft + probe.pLeft, externalRequests: [...new Set(reqs)], consoleErrors: consoleErrors.slice(0, 6) };
    writeFileSync(path.join(OUT, "states.d", "nocss.json"), JSON.stringify(report, null, 1));
    await page.screenshot({ path: path.join(SHOTS, "states-css-404.png") });
    expect(/times/i.test(probe.pFont), `font rơi về Times: ${probe.pFont}`).toBe(false);
    expect(report.externalRequests, `trình soạn gọi ra ngoài website: ${report.externalRequests.join(", ")}`).toEqual([]);
    expect(Math.abs(probe.pWidth - 760) <= 1, `cột đọc mặc định ${probe.pWidth} ≠ 760`).toBe(true);
  });

  test("theme nền tối (dark): nền canvas + chữ sáng theo CSS theme", async ({ page }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.addInitScript((doc) => { (window as unknown as { __INJECT_DOC__: unknown }).__INJECT_DOC__ = doc; }, STATES_DOC);
    await page.goto(`/?bare=1&title=1&titleText=M%C3%B4%20h%C3%ACnh&contentWidth=760px&contentClass=entry-content&titleClass=entry-title&cssUrl=/_w13-dark-post-edit.css`);
    await expect(canvas(page).locator(".ecx-canvas-root .s-last")).toBeVisible();
    await page.waitForTimeout(600);
    const r = await canvas(page).locator(".ecx-canvas-root").evaluate((root) => {
      const d = root.ownerDocument; const b = getComputedStyle(d.body); const h2 = root.querySelector(".s-h2")!; const p = root.querySelector(".s-open")!;
      const html = getComputedStyle(d.documentElement);
      return { bodyBg: b.backgroundColor, bodyColor: b.color, htmlBg: html.backgroundColor, htmlScheme: html.colorScheme, h2Color: getComputedStyle(h2).color, pColor: getComputedStyle(p).color };
    });
    writeFileSync(path.join(OUT, "states.d", "dark.json"), JSON.stringify(r, null, 1));
    await page.screenshot({ path: path.join(SHOTS, "states-dark.png") });
    // website: body #0b1120 → rgb(11, 17, 32); chữ h2 #f1f5f9
    expect(r.bodyBg, `nền body trong khung soạn = ${r.bodyBg}, website rgb(11, 17, 32)`).toBe("rgb(11, 17, 32)");
  });

  test("Cmd+Z trong tiêu đề (C-09)", async ({ page }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.addInitScript((doc) => { (window as unknown as { __INJECT_DOC__: unknown }).__INJECT_DOC__ = doc; }, STATES_DOC);
    await page.goto(`/?bare=1&title=empty&contentWidth=760px&contentClass=entry-content&titleClass=entry-title&cssUrl=/_w13-states.css`);
    await expect(canvas(page).locator(".ecx-canvas-root .s-last")).toBeVisible();
    const h1 = canvas(page).locator("h1.ecx-doc-title");
    await h1.click();
    await page.keyboard.type("abc");
    await page.waitForTimeout(150);
    const typed = await h1.innerText();
    await page.keyboard.press("Meta+z");
    await page.waitForTimeout(200);
    const afterUndo = await h1.innerText();
    writeFileSync(path.join(OUT, "states.d", "title-undo.json"), JSON.stringify({ typed, afterUndo, undone: typed !== afterUndo }, null, 1));
    expect(afterUndo, `Cmd+Z không hoàn tác tiêu đề: "${afterUndo}"`).not.toBe(typed);
  });
});

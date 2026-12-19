import { expect, test, type Page } from "@playwright/test";
import { END, canvas, mod } from "./helpers";

/**
 * Hiệu năng bài 500 khối trộn (đoạn, tiêu đề, ảnh, danh sách, cột lồng, nhóm, bảng, trích dẫn).
 * Mục tiêu: mở < 1000 ms, gõ p95 < 50 ms, chọn/kéo/Cmd+Z p95 < 100 ms, heap không tăng mãi.
 * Chạy 3 lần lấy trung vị; assert nới 1,5× để máy bận không đỏ oan.
 */
const N = 500;
const median = (a: number[]) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
const p95 = (a: number[]) => { const s = [...a].sort((x, y) => x - y); return s[Math.max(0, Math.ceil(s.length * 0.95) - 1)]; };

function buildDoc(n: number) {
  const t = (text: string) => ({ type: "text", text });
  const p = (text: string) => ({ type: "paragraph", content: [t(text)] });
  const cell = (text: string, header = false) => ({ type: header ? "tableHeader" : "tableCell", content: [p(text)] });
  const out: unknown[] = [];
  for (let i = 0; i < n; i++) {
    switch (i % 8) {
      case 0: out.push(p(`Đoạn ${i}: Tiếng Việt có dấu để đo tốc độ gõ và vẽ lại khi bài rất dài.`)); break;
      case 1: out.push({ type: "heading", attrs: { level: 2 }, content: [t(`Tiêu đề ${i}`)] }); break;
      case 2: out.push({ type: "image", attrs: { src: `${"http://localhost:5199"}/sample.svg`, alt: `Ảnh ${i}`, width: 400, height: 200 } }); break;
      case 3: out.push({ type: "bulletList", content: [1, 2, 3].map((k) => ({ type: "listItem", content: [p(`Ý ${i}.${k}`)] })) }); break;
      case 4: out.push({ type: "columns", content: [1, 2].map((k) => ({ type: "column", content: [p(`Cột ${i}.${k}`), { type: "columns", content: [{ type: "column", content: [p(`Lồng ${i}.${k}`)] }, { type: "column", content: [p("Lồng phải")] }] }] })) }); break;
      case 5: out.push({ type: "group", content: [p(`Nhóm ${i}`), p("Chữ trong nhóm")] }); break;
      case 6: out.push({ type: "table", content: [{ type: "tableRow", content: [cell("A", true), cell("B", true)] }, { type: "tableRow", content: [cell(`a${i}`), cell(`b${i}`)] }] }); break;
      default: out.push({ type: "blockquote", content: [p(`Trích dẫn ${i}: nội dung trích dẫn.`)] });
    }
  }
  return { type: "doc", content: out };
}

async function openDoc(page: Page) {
  const doc = buildDoc(N);
  await page.addInitScript((d) => { (window as any).__INJECT_DOC__ = d; }, doc);
  const t0 = Date.now();
  await page.goto("/");
  const c = canvas(page);
  await expect(c.locator("[data-ecx-rich]").last()).toBeAttached({ timeout: 30_000 });
  // "gõ được": khối đầu có contenteditable và khung đã vẽ xong
  await c.locator("p", { hasText: "Đoạn 0:" }).first().waitFor();
  await page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => setTimeout(r, 0))));
  return { c, loadMs: Date.now() - t0 };
}

const installProbe = (page: Page) => page.evaluate(() => {
  const w = window as any;
  const doc = document.querySelector<HTMLIFrameElement>("iframe[data-ecx-canvas]")!.contentDocument!;
  w.__keyLat = [];
  doc.addEventListener("keydown", () => { const t0 = performance.now(); requestAnimationFrame(() => setTimeout(() => w.__keyLat.push(performance.now() - t0), 0)); }, true);
});
const frame = (page: Page, fn: () => void) => page.evaluate(async (src) => {
  const t0 = performance.now();
  new Function(`(${src})()`)();
  await new Promise<void>((r) => requestAnimationFrame(() => setTimeout(r, 0)));
  return performance.now() - t0;
}, fn.toString());

async function heapMB(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("HeapProfiler.collectGarbage"); await cdp.send("HeapProfiler.collectGarbage");
  const u = (await cdp.send("Runtime.getHeapUsage")) as { usedSize: number };
  await cdp.detach();
  return u.usedSize / 1048576;
}

async function runOnce(page: Page) {
  const { c, loadMs } = await openDoc(page);
  expect(await page.evaluate(() => (window as any).__ecx.store.getState().docs.root.blocks.length)).toBe(N);
  await installProbe(page);
  const typing: Record<string, number> = {};
  for (const [name, idx] of [["đầu", 8], ["giữa", 248], ["cuối", 496]] as const) {
    const target = c.locator("p", { hasText: `Đoạn ${idx}:` }).first();
    await target.scrollIntoViewIfNeeded();
    await target.click();
    await target.press(END);
    await page.evaluate(() => { (window as any).__keyLat = []; });
    for (let k = 0; k < 50; k++) await page.keyboard.type("a");
    await page.waitForTimeout(100);
    typing[name] = p95(await page.evaluate(() => (window as any).__keyLat));
  }
  // chọn khối / kéo đổi thứ tự (thả) / Cmd+Z
  const ids: string[] = await page.evaluate(() => (window as any).__ecx.store.getState().docs.root.blocks.map((b: any) => b.id));
  const sel: number[] = [], mv: number[] = [], undo: number[] = [];
  await page.keyboard.press("Escape");
  for (let k = 0; k < 20; k++) {
    const id = ids[100 + k * 7];
    sel.push(await page.evaluate(async (i) => { const t0 = performance.now(); (window as any).__ecx.store.select([i]); await new Promise<void>((r) => requestAnimationFrame(() => setTimeout(r, 0))); return performance.now() - t0; }, id));
  }
  for (let k = 0; k < 20; k++) {
    const id = ids[200 + k], to = 300 + k;
    mv.push(await page.evaluate(async ([i, at]) => { const t0 = performance.now(); (window as any).__ecx.store.moveTo([i], "root", null, at); await new Promise<void>((r) => requestAnimationFrame(() => setTimeout(r, 0))); return performance.now() - t0; }, [id, to] as [string, number]));
  }
  for (let k = 0; k < 20; k++) {
    await page.evaluate(() => { (window as any).__keyLat = []; });
    await page.keyboard.press(`${mod}+z`);
    await page.waitForTimeout(60);
    undo.push((await page.evaluate(() => (window as any).__keyLat))[0] ?? 0);
  }
  // heap: 3 vòng × 200 thao tác (gõ + hoàn tác)
  const heap: number[] = [await heapMB(page)];
  const target = c.locator("p", { hasText: "Đoạn 248:" }).first();
  await target.scrollIntoViewIfNeeded(); await target.click(); await target.press(END);
  for (let r = 0; r < 3; r++) {
    for (let k = 0; k < 100; k++) { await page.keyboard.type("b"); }
    for (let k = 0; k < 100; k++) { await page.keyboard.press(`${mod}+z`); }
    heap.push(await heapMB(page));
  }
  return { loadMs, typing, sel: p95(sel), mv: p95(mv), undo: p95(undo), heap };
}

test.describe("hiệu năng — 500 khối trộn", () => {
  test.skip(({ browserName }) => browserName !== "chromium", "đo trên chromium");
  test.setTimeout(300_000);

  test("mở, gõ, chọn, kéo, Cmd+Z, heap", async ({ browser }) => {
    const runs = [];
    for (let i = 0; i < 3; i++) {
      const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      const page = await ctx.newPage();
      runs.push(await runOnce(page));
      await ctx.close();
    }
    const m = (f: (r: (typeof runs)[0]) => number) => median(runs.map(f));
    const res = {
      loadMs: m((r) => r.loadMs), typeTop: m((r) => r.typing["đầu"]), typeMid: m((r) => r.typing["giữa"]), typeEnd: m((r) => r.typing["cuối"]),
      sel: m((r) => r.sel), mv: m((r) => r.mv), undo: m((r) => r.undo),
      heapStart: m((r) => r.heap[1]), heapEnd: m((r) => r.heap[3]),
    };
    console.log(`PERF500 ${JSON.stringify(Object.fromEntries(Object.entries(res).map(([k, v]) => [k, Math.round(v * 10) / 10])))} heapRuns=${JSON.stringify(runs.map((r) => r.heap.map((h) => Math.round(h))))}`);
    expect(res.loadMs).toBeLessThan(1500);
    for (const k of ["typeTop", "typeMid", "typeEnd"] as const) expect(res[k]).toBeLessThan(75);
    expect(res.sel).toBeLessThan(150);
    expect(res.mv).toBeLessThan(150);
    expect(res.undo).toBeLessThan(150);
    // heap vòng 3 không lớn hơn vòng 1 quá 25% + 5 MB
    expect(res.heapEnd).toBeLessThan(res.heapStart * 1.25 + 5);
  });
});

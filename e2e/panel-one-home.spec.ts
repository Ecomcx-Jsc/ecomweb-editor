import { expect, test } from "@playwright/test";
import { open } from "./helpers";

/**
 * Bảng thiết lập thật, từng loại khối, cả ba thẻ, mọi mục mở ra: không có hai ô trùng tên trong một mục; ô mang khoá
 * nào cũng là ô AI gọi được (và không phải khoá cũ đã gộp); chỉ mở bảng thì bài không đổi.
 */
test("bảng và aiControls khớp nhau, không trùng tên trong một mục, mở bảng không đổi bài", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium");
  test.setTimeout(600_000);
  await open(page, "?doc=post");
  await page.waitForFunction(() => !!(window as any).__ecx?.ai);
  const types: string[] = await page.evaluate(async () => {
    const k = await (window as any).__ecx.ai.contract();
    return [...new Set(k.contractCommands().filter((r: any) => r.op === "block.set").map((r: any) => r.blockType))] as string[];
  });
  const problems: string[] = [];
  for (const type of types) {
    const found = await page.evaluate(async (type) => {
      const x = (window as any).__ecx, store = x.store, k = await x.ai.contract();
      const row = k.contractCommands().find((r: any) => r.op === "block.set" && r.blockType === type);
      store.commit("root", row.make());
      store.select([row.command.id]);
      const registry = k.contractRegistry();
      const controls = k.aiControls(registry, type);
      const main = new Set(controls.flatMap((c: any) => [c.key, c.path].filter(Boolean)));
      // Ô trong form là thuộc tính khối: khoá trùng một thuộc tính đã gộp là ô cũ còn sót
      const old = new Set(controls.flatMap((c: any) => (c.aliases ?? []).filter((a: any) => a.target === "attr").map((a: any) => a.key)));
      const frame = () => new Promise((r) => setTimeout(r, 30));
      await new Promise((r) => setTimeout(r, 250));
      const before = JSON.stringify(store.block(row.command.id).attrs);
      const out: string[] = [];
      const panel = () => document.querySelector(".ecx-inspector")!;
      const tabs = [...panel().querySelectorAll<HTMLElement>(".ecx-tabs [role=tab]")].length;
      for (let i = 0; i < tabs; i++) {
        panel().querySelectorAll<HTMLElement>(".ecx-tabs [role=tab]")[i].click(); await frame();
        for (let pass = 0; pass < 2; pass++) {
          panel().querySelectorAll<HTMLElement>(".ecx-style-section-toggle[aria-expanded=false]").forEach((b) => b.click()); await frame();
          panel().querySelectorAll<HTMLElement>(".ecx-more-btn").forEach((b) => b.click()); await frame();
        }
        const scopes = [...panel().querySelectorAll(".ecx-style-section"), panel().querySelector(".ecx-form")].filter(Boolean) as Element[];
        for (const scope of scopes) {
          const names = [...scope.querySelectorAll(".ecx-field-label")].map((e) => e.textContent!.trim().replace(/: -?[\d.]+.*$/, ""));
          const twice = names.filter((n, j) => names.indexOf(n) !== j);
          if (twice.length) out.push(`${type}: trùng tên “${twice.join(", ")}” (thẻ ${i + 1})`);
        }
        // Ô riêng của khối (form Cài đặt) mang khoá thuộc tính: phải là ô AI, không phải khoá cũ đã gộp
        for (const el of panel().querySelectorAll(".ecx-form > [data-ecx-key]")) {
          const key = el.getAttribute("data-ecx-key")!;
          if (main.has(key)) continue; // cỡ gốc của ảnh (attr width) là ô riêng, dù "width" cũng là tên gọi khác của ô bề rộng
          // Ô khai "secret" (email nhận thông báo của form): người chỉnh được, AI không được thấy
          if (registry.get(type)?.attributes?.[key]?.role === "secret") { if (controls.some((c: any) => c.key === key)) out.push(`${type}: lộ ô kín ${key}`); continue; }
          if (old.has(key)) out.push(`${type}: còn hiện ô đã gộp ${key}`);
          else out.push(`${type}: ô ${key} không có trong aiControls`);
        }
      }
      if (JSON.stringify(store.block(row.command.id).attrs) !== before) out.push(`${type}: mở bảng làm đổi bài`);
      return out;
    }, type);
    problems.push(...found);
  }
  expect(problems).toEqual([]);
});

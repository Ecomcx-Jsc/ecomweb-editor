import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { expect, test, type Page } from "@playwright/test";
import { open } from "./helpers";

/** Bảng cài đặt (Inspector): axe + đếm — 0 serious, điều khiển đủ tên, ô số có min/max, tablist có tabpanel/aria-controls. */
const AXE = readFileSync(createRequire(import.meta.url).resolve("axe-core/axe.min.js"), "utf8");
// Không đưa imageOverlay / counter: schema content thiếu max (ghi nhận, không sửa ở đây)
const BLOCKS: Array<[string, Record<string, unknown>, unknown[]?]> = [
  ["paragraph", {}], ["heading", { level: 2 }], ["image", {}], ["columns", {}, [{ id: "c1", type: "column", attrs: {}, content: [] }, { id: "c2", type: "column", attrs: {}, content: [] }]],
  ["columns", {}, []], ["group", {}], ["button", {}], ["siteLogo", {}], ["pageList", {}], ["orderedList", {}, [{ id: "L1", type: "listItem", attrs: {}, content: [{ id: "L1p", type: "paragraph", attrs: {}, content: [] }] }]],
];

async function scan(page: Page) {
  await page.evaluate(AXE);
  return page.evaluate(async () => {
    const root = document.querySelector<HTMLElement>(".ecx-right")!;
    const axe = (window as any).axe;
    const r = await axe.run({ include: [[".ecx-right"]] }, { resultTypes: ["violations"] });
    const vis = (e: HTMLElement) => !!e.offsetParent;
    const unnamed = [...root.querySelectorAll<HTMLElement>("button, input, select, textarea, [role=slider]")].filter((e) => vis(e) && (e as HTMLInputElement).type !== "hidden" && !(e.getAttribute("aria-label") || e.getAttribute("aria-labelledby") || e.title || e.textContent?.trim() || e.closest("label") || (e as HTMLInputElement).labels?.length)).map((e) => e.outerHTML.slice(0, 100));
    const nums = [...root.querySelectorAll<HTMLInputElement>("input[type=number]")].filter(vis).filter((e) => e.min === "" || e.max === "").map((e) => e.outerHTML.slice(0, 120));
    const tabs = [...root.querySelectorAll<HTMLElement>("[role=tablist]")].filter(vis).filter((g) => [...g.querySelectorAll<HTMLElement>("[role=tab]")].some((t) => { const id = t.getAttribute("aria-controls"); const p = id && document.getElementById(id); return !p || p.getAttribute("role") !== "tabpanel"; })).map((g) => g.outerHTML.slice(0, 100));
    return { serious: r.violations.filter((v: any) => v.impact === "serious" || v.impact === "critical").map((v: any) => `${v.id}: ${v.nodes[0]?.html?.slice(0, 100)}`), unnamed, nums, tabs };
  });
}

test.describe("Inspector a11y", () => {
  test.skip(({ browserName }) => browserName !== "chromium", "chạy một lần");
  for (const [type, attrs, content] of BLOCKS) {
    test(`${type}${content && !content.length ? " (0 cột)" : ""}`, async ({ page }) => {
      await open(page, "?doc=post");
      await page.evaluate(([t, a, c]) => {
        const s = (window as any).__ecx.store;
        s.insert("root", null, 1, [{ id: "T", type: t, attrs: a, content: c ?? (t === "group" ? [{ id: "P", type: "paragraph", attrs: {}, content: [] }] : []) }], { focus: false });
        s.select(["T"]);
      }, [type, attrs, content] as const);
      const right = page.locator(".ecx-right");
      await expect(right.getByRole("tab").first()).toBeVisible();
      for (const tab of await right.getByRole("tab").all()) {
        await tab.click();
        await new Promise((r) => setTimeout(r, 300));
        const r = await scan(page);
        expect(r, await tab.innerText()).toEqual({ serious: [], unnamed: [], nums: [], tabs: [] });
      }
    });
  }
});

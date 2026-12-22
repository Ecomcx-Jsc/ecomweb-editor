import { writeFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

/**
 * Mọi ô × mọi loại khối, chạy trên khung soạn THẬT: ô báo "đã đổi" thì mắt người phải thấy đổi.
 * Chỉ Chromium: đo dữ liệu → CSS, không phải khác biệt trình duyệt. PARITY_OUT=<file> ghi danh sách đầy đủ.
 */
const SHARDS = 6;
test.describe.configure({ mode: "parallel" });
for (let shard = 0; shard < SHARDS; shard++) test(`ô nào báo đã đổi thì trang phải đổi (${shard + 1}/${SHARDS})`, async ({ page, browserName }) => {
  test.skip(browserName !== "chromium");
  test.setTimeout(900_000);
  await page.goto("/?doc=post");
  await page.waitForFunction(() => !!(window as any).__ecx?.ai);
  const out = await page.evaluate(async ([shard, shards]) => {
    const x = (window as any).__ecx, { ui } = x.ai, store = x.store, k = await x.ai.contract();
    const css = ui.canvasDoc.createElement("style"); css.textContent = "*,*::before,*::after{transition:none!important}"; ui.canvasDoc.head.append(css);
    const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    // Chỉ các ô đặt xong là phải thấy ngay (màu, cỡ, viền, bóng…): lịch hiện, rê chuột, chuyển động… không thấy ở đây là đúng
    const registry = k.contractRegistry();
    const rows = k.contractCommands().filter((r: any) => r.op === "block.set" && k.showsAtOnce(k.findControl(k.aiControls(registry, r.blockType), r.command.control)));
    const types = [...new Set(rows.map((r: any) => r.blockType))].filter((_, i) => i % shards === shard);
    const seen: Array<{ id: string; kind: string; value: unknown; why?: string }> = [];
    for (const row of rows.filter((r: any) => types.includes(r.blockType))) {
      store.commit("root", row.make()); await frame();
      const before = k.renderedSignature(ui.canvasDoc.body);
      const res = (await x.ai.run([row.command], { fx: false })).results?.[0]; await frame();
      const after = k.renderedSignature(ui.canvasDoc.body);
      // Trang vốn đã hiện đúng giá trị đó: lệnh đặt hẳn cho khối và nói rõ như vậy, không phải báo sai
      const kind = res?.ok ? (before !== after ? "đổi" : /vốn đã hiện/.test(res.note ?? "") ? "vốn đã đúng" : "báo sai") : "nói thật chưa thấy";
      seen.push({ id: row.id, kind, value: row.command.value, why: res?.reason });
    }
    return seen;
  }, [shard, SHARDS] as const);
  if (process.env.PARITY_OUT) writeFileSync(`${process.env.PARITY_OUT}.${shard}.json`, JSON.stringify(out));
  expect(out.length).toBeGreaterThan(0);
  expect(out.filter((r) => r.kind === "báo sai").map((r) => r.id)).toEqual([]);
});

import { writeFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

/**
 * Mỗi thứ một ô: hai ô của cùng một khối mà đặt cùng giá trị ra cùng một hình trên trang là trùng nhau, chỉ được giữ một.
 * Đo trên khung soạn thật nên không cần liệt kê tay ô nào trùng ô nào. ONE_HOME_OUT=<file> ghi danh sách.
 */
const SHARDS = 6;
test.describe.configure({ mode: "parallel" });
for (let shard = 0; shard < SHARDS; shard++) test(`không có hai ô làm cùng một việc (${shard + 1}/${SHARDS})`, async ({ page, browserName }) => {
  test.skip(browserName !== "chromium");
  test.setTimeout(900_000);
  await page.goto("/?doc=post");
  await page.waitForFunction(() => !!(window as any).__ecx?.ai);
  const out = await page.evaluate(async ([shard, shards]) => {
    const x = (window as any).__ecx, { ui } = x.ai, store = x.store, k = await x.ai.contract();
    const css = ui.canvasDoc.createElement("style"); css.textContent = "*,*::before,*::after{transition:none!important;animation:none!important}"; ui.canvasDoc.head.append(css);
    const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const registry = k.contractRegistry(), rows = k.contractCommands().filter((r: any) => r.op === "block.set");
    const types = [...new Set(rows.map((r: any) => r.blockType))].filter((_, i) => i % shards === shard) as string[];
    const VALUE: Record<string, unknown[]> = { color: ["#e53935"], length: ["37px"], gradient: ["linear-gradient(135deg, #1e88e5 0%, #e53935 100%)"], shadow: ["0 6px 18px rgba(0,0,0,.4)"], textShadow: ["2px 3px 4px #e53935"], boolean: [true] };
    const nest = (path: string, v: unknown) => path.split(".").reverse().reduce<unknown>((inner, key) => ({ [key]: inner }), v);
    const merge = (a: any, b: any): any => (a && b && typeof a === "object" && typeof b === "object" && !Array.isArray(b) ? Object.keys(b).reduce((o, key) => ({ ...o, [key]: merge(a[key], b[key]) }), { ...a }) : b);
    const heading = () => ({ ...rows.find((r: any) => r.blockType === "heading").make().find((b: any) => b.type === "heading"), id: "one-home-h" });
    const same: Array<{ type: string; value: unknown; keys: string[]; labels: string[] }> = [];
    let tried = 0;
    for (const type of types) {
      const row = rows.find((r: any) => r.blockType === type), id = row.command.id ?? row.command.ids?.[0];
      const looks = new Map<string, { value: unknown; keys: string[]; labels: string[] }>();
      for (const c of k.aiControls(registry, type)) {
        if (c.state || /^(motion|place|position|schedule|transform)\./.test(c.path ?? c.key)) continue;
        for (const value of c.kind === "enum" ? c.options ?? [] : VALUE[c.kind] ?? []) {
          // Mục lục không có tiêu đề nào thì chỉ còn mỗi tên: cả khối và "tên" trông như một
          store.commit("root", type === "tableOfContents" ? [...row.make(), heading()] : row.make());
          const attrs = store.block(id)?.attrs;
          if (!attrs) break;
          await frame();
          const before = k.renderedSignature(ui.canvasDoc.body);
          store.setAttrs([id], c.target === "attr" ? { [c.key]: value } : c.target === "style" ? { style: merge(attrs.style ?? {}, nest(c.path, value)) }
            : { parts: merge(attrs.parts ?? {}, { [c.part]: c.path === "hidden" ? { hidden: value } : { style: nest(c.path, value) } }) });
          await frame(); tried++;
          const after = k.renderedSignature(ui.canvasDoc.body);
          if (after === before) continue;
          const hit = looks.get(after) ?? { value, keys: [], labels: [] };
          if (!hit.keys.includes(c.key)) { hit.keys.push(c.key); hit.labels.push(c.label); }
          looks.set(after, hit);
        }
      }
      // Nhìn giống nhau ở khối mẫu nhưng là việc khác nhau (đệm trong / lề ngoài, rộng / rộng tối đa, chữ / liên kết): không tính là trùng
      const job = (key: string) => (/margin/i.test(key) ? "margin" : /max.?width/i.test(key) ? "maxWidth" : /^link\./.test(key) ? "link" : /direction|fill|position$/i.test(key) ? key : "");
      for (const hit of looks.values()) for (const j of new Set(hit.keys.map(job))) {
        const at = hit.keys.map((key, i) => [key, hit.labels[i]]).filter(([key]) => job(key) === j);
        if (at.length > 1) same.push({ type, value: hit.value, keys: at.map((a) => a[0]), labels: at.map((a) => a[1]) });
      }
    }
    return { tried, same };
  }, [shard, SHARDS] as const);
  if (process.env.ONE_HOME_OUT) writeFileSync(`${process.env.ONE_HOME_OUT}.${shard}.json`, JSON.stringify(out));
  expect(out.tried).toBeGreaterThan(0);
  expect(out.same.map((r) => `${r.type}: ${r.keys.join(" = ")}`)).toEqual([]);
});

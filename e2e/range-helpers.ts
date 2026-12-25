import type { FrameLocator, Page } from "@playwright/test";
import { state } from "./helpers";

/** Ô chữ của khối chữ chứa `text`. */
export const rich = (c: FrameLocator, text: string) => c.locator("[data-ecx-rich]:not([data-ecx-field])", { hasText: text }).first();

/** Toạ độ trang ngoài của vị trí ký tự `offset` trong ô chữ chứa `text` (giữa dòng). */
export async function at(c: FrameLocator, text: string, offset: number) {
  const el = rich(c, text);
  const box = (await el.boundingBox())!;
  const rel = await el.evaluate((node, n) => {
    const doc = node.ownerDocument, walk = doc.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    let left = n, t: Node | null;
    while ((t = walk.nextNode())) {
      const len = t.textContent!.length;
      if (left <= len) {
        const r = doc.createRange();
        r.setStart(t, left); r.collapse(true);
        const c = r.getBoundingClientRect(), own = node.getBoundingClientRect();
        return { x: (c.left - own.left) / own.width, y: (c.top + c.height / 2 - own.top) / own.height };
      }
      left -= len;
    }
    return { x: 1, y: 0.5 };
  }, offset);
  return { x: box.x + rel.x * box.width + 0.5, y: box.y + rel.y * box.height };
}

export async function drag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 12 });
  await page.mouse.up();
}

export async function shiftClick(page: Page, p: { x: number; y: number }) {
  await page.keyboard.down("Shift");
  await page.mouse.click(p.x, p.y);
  await page.keyboard.up("Shift");
}

/** Vùng chọn dạng [chỉ số khối chữ, vị trí] theo thứ tự tài liệu — cả khi chỉ nằm trong một khối. null = không chọn chữ. */
export async function picked(page: Page): Promise<[[number, number], [number, number]] | null> {
  const st = await state(page);
  const list = await page.evaluate(() => {
    const out: string[] = [];
    const walk = (blocks: any[]) => blocks.forEach((b) => { if (b.inline) out.push(b.id); if (b.content) walk(b.content); });
    walk((window as any).__ecx.store.getState().docs.root.blocks);
    return out;
  });
  const sel = await page.evaluate(() => (window as any).__ecx.store.selectedText() as Array<{ id: string; from: number; to: number }>);
  if (st.range) {
    const a: [number, number] = [list.indexOf(st.range.anchor.id), st.range.anchor.offset];
    const h: [number, number] = [list.indexOf(st.range.head.id), st.range.head.offset];
    return a[0] < h[0] ? [a, h] : [h, a];
  }
  if (!sel.length) return null;
  const i = list.indexOf(sel[0].id);
  return [[i, sel[0].from], [i, sel[0].to]];
}

import { expect, test, type FrameLocator, type Page } from "@playwright/test";
import { clickEnd, mod, open, shape, state } from "./helpers";

// Ca kiểm A1–A14 (plans/83/ca-excel-word.md). Sự kiện dán tạo bằng script: Firefox không cho đọc dữ liệu của nó.
test.skip(({ browserName }) => browserName === "firefox", "Firefox không cho đọc dữ liệu của sự kiện dán do script tạo");

/** HTML như Excel đặt vào clipboard: <style> theo lớp, mso-*, màu theme, <col>, hàng ẩn canh cột. */
const excel = (rows: string) => `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel">
<head><meta http-equiv=Content-Type content="text/html; charset=utf-8"><meta name=Generator content="Microsoft Excel 15">
<style>
<!--table {mso-displayed-decimal-separator:"\\.";}
td {padding-top:1px; color:black; font-size:11.0pt; font-weight:400; font-style:normal; font-family:Calibri, sans-serif;}
.xl65
	{mso-style-parent:style0;
	font-weight:700; font-size:18.0pt; color:#4472C4;}
.xl66 {mso-style-parent:style0; font-style:italic; mso-number-format:"\\@";}
.xl67 {color:#0563C1; text-decoration:underline; mso-style-parent:style0;}
.font5 {font-weight:700; font-family:"Times New Roman";}
-->
</style></head>
<body link="#0563C1">
<table border=0 cellpadding=0 cellspacing=0 width=260 style='border-collapse:collapse;width:195pt'>
<!--StartFragment-->
 <col width=65 span=4 style='width:49pt'>
 ${rows}
 <![if supportMisalignedColumns]>
 <tr height=0 style='display:none'><td width=65 style='width:49pt'></td><td width=65></td><td width=65></td><td width=65></td></tr>
 <![endif]>
<!--EndFragment-->
</table></body></html>`;

const tr = (cells: string[], cls = "") => `<tr height=20 style='height:15.0pt'>${cells.map((c) => `<td height=20 ${cls ? `class=${cls} ` : ""}style='height:15.0pt'>${c}</td>`).join("\n  ")}</tr>`;
const DATA = [["Áo", "65.000", "007", "05/03/2026"], ["Quần", "65,000 ₫", "1/2", "15%"], ["Mũ", "", "3", ""], ["Giày", "9", "10", "11"]];
const HEAD = ["Tên", "Giá", "Mã", "Ngày"];
const A1 = excel([tr(HEAD, "xl65"), ...DATA.map((r) => tr(r))].join("\n "));
const TSV = [HEAD, ...DATA].map((r) => r.join("\t")).join("\r\n") + "\r\n";

async function emptyParagraph(page: Page, c: FrameLocator) {
  await clickEnd(c, "Đoạn thứ hai.");
  await page.keyboard.press("Enter");
  const empty = c.locator("[data-ecx-rich][data-empty]:focus");
  await expect(empty).toBeVisible();
  return empty;
}
const paste = (target: ReturnType<FrameLocator["locator"]>, data: { html?: string; text?: string }) => target.evaluate((el, d) => {
  const dt = new DataTransfer();
  if (d.html !== undefined) dt.setData("text/html", d.html);
  if (d.text !== undefined) dt.setData("text/plain", d.text);
  el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
}, data);

const blocks = async (page: Page) => (await state(page)).docs.root.blocks as any[];
const cellText = (cell: any): string => cell.content.map((p: any) => (p.inline ?? []).map((n: any) => (n.type === "hardBreak" ? "\n" : n.text ?? "")).join("")).join("|");
const grid = (t: any) => t.content.map((r: any) => r.content.map(cellText));
const tables = async (page: Page) => (await blocks(page)).filter((b) => b.type === "table");

async function pasteNew(page: Page, data: { html?: string; text?: string }) {
  const c = await open(page, "?doc=post");
  await paste(await emptyParagraph(page, c), data);
  return c;
}

test("A1 + A5 + A6 + A8 + A13: HTML Excel → đúng một bảng, giữ chữ, không kéo cỡ chữ / phông", async ({ page }) => {
  await pasteNew(page, { html: A1, text: TSV });
  const all = await blocks(page);
  expect(all.map((b) => b.type)).toEqual(["heading", "paragraph", "paragraph", "table"]);
  expect(grid(all[3])).toEqual([HEAD, ...DATA]);
  expect(all[3].content.map((r: any) => r.content[0].type)).toEqual(["tableHeader", "tableCell", "tableCell", "tableCell", "tableCell"]);
  const json = JSON.stringify(all[3]);
  expect(json).not.toMatch(/mso|font|color|18\.0pt|textStyle|underline/i);
  expect(all[3].content[0].content[0].content[0].inline[0].marks).toEqual([{ type: "bold" }]);
});

test("A13: in đậm, nghiêng, link giữ (lớp trong <style>, chữ đậm một phần ô)", async ({ page }) => {
  await pasteNew(page, { html: excel([tr(["a", "b", "c", "d"]), `<tr><td class=xl66>nghiêng</td><td><font class="font5">đậm</font> thường</td><td class=xl67><a href="https://ecomcx.vn"><span style='color:#0563C1'>link</span></a></td><td>d</td></tr>`].join("")) });
  const [t] = await tables(page);
  const inline = t.content[1].content.map((c: any) => c.content[0].inline);
  expect(inline[0]).toEqual([{ type: "text", text: "nghiêng", marks: [{ type: "italic" }] }]);
  expect(inline[1]).toEqual([{ type: "text", text: "đậm", marks: [{ type: "bold" }] }, { type: "text", text: " thường" }]);
  expect(inline[2]).toEqual([{ type: "text", text: "link", marks: [{ type: "link", attrs: { href: "https://ecomcx.vn" } }] }]);
});

test("A1: HTML Google Sheets (thẻ bọc google-sheets-html-origin, đậm viết ở td)", async ({ page }) => {
  await pasteNew(page, { html: `<google-sheets-html-origin><style type="text/css">td {border:1px solid #ccc;}</style><table xmlns="http://www.w3.org/1999/xhtml" dir="ltr"><colgroup><col width="100"/></colgroup><tbody><tr><td style="font-weight:bold;">Tên</td><td style="font-weight:bold;">Màu</td></tr><tr><td>Áo</td><td>đỏ<br/>xanh</td></tr></tbody></table></google-sheets-html-origin>` });
  const [t] = await tables(page);
  expect(grid(t)).toEqual([["Tên", "Màu"], ["Áo", "đỏ\nxanh"]]);
  expect(t.content[0].content[0].type).toBe("tableHeader");
});

test("A2: chỉ có text/plain ngăn Tab → cùng bảng như A1", async ({ page }) => {
  await pasteNew(page, { text: TSV });
  const all = await blocks(page);
  expect(all.map((b) => b.type)).toEqual(["heading", "paragraph", "paragraph", "table"]);
  expect(grid(all[3])).toEqual([HEAD, ...DATA]);
});

test("A3: một ô duy nhất → chữ thường", async ({ page }) => {
  await pasteNew(page, { html: excel(`<tr><td class=xl65>Một ô</td></tr>`).replace(/<!\[if[\s\S]*endif\]>/, ""), text: "Một ô\r\n" });
  const all = await blocks(page);
  expect(all.map((b) => b.type)).toEqual(["heading", "paragraph", "paragraph", "paragraph"]);
  expect(all[3].inline.map((n: any) => n.text ?? n.type).join("")).toBe("Một ô");
});

test("A3: một ô chỉ có text/plain → không thừa dòng xuống", async ({ page }) => {
  await pasteNew(page, { text: "65.000\r\n" });
  expect((await blocks(page))[3].inline).toEqual([{ type: "text", text: "65.000" }]);
});

test("A4: ô có xuống dòng giữ trong một ô (TSV và HTML Excel)", async ({ page }) => {
  await pasteNew(page, { text: 'a\t"dòng 1\ndòng ""2"""\nb\tc' });
  expect(grid((await tables(page))[0])).toEqual([["a", 'dòng 1\ndòng "2"'], ["b", "c"]]);
});

test("A4: <br> của Excel trong ô", async ({ page }) => {
  await pasteNew(page, { html: excel(tr(["a", "dòng 1<br style='mso-data-placement:same-cell;'>\n    dòng 2", "c", "d"]) + tr(["e", "f", "g", "h"])) });
  expect(grid((await tables(page))[0])[0][1]).toBe("dòng 1\ndòng 2");
});

test("A7: ô gộp giữ colspan / rowspan, kể cả hàng bị che kín", async ({ page }) => {
  await pasteNew(page, { html: `<table><tr><td rowspan=2>A</td><td rowspan=2>B</td></tr><tr></tr><tr><td colspan=2>C</td></tr></table>` });
  const [t] = await tables(page);
  expect(grid(t)).toEqual([["A", "B"], ["C"]]);
  expect(t.content[0].content.map((c: any) => c.attrs.rowspan)).toEqual([undefined, undefined]);
  expect(t.content[1].content[0].attrs.colspan).toBe(2);
});

test("A7: ô gộp thường", async ({ page }) => {
  await pasteNew(page, { html: excel(`<tr><td colspan=2 class=xl65>Gộp ngang</td><td rowspan=2>Gộp dọc</td><td>x</td></tr><tr><td>1</td><td>2</td><td>y</td></tr>`) });
  const [t] = await tables(page);
  expect(t.content[0].content[0].attrs.colspan).toBe(2);
  expect(t.content[0].content[1].attrs.rowspan).toBe(2);
  expect(t.content).toHaveLength(2);
});

test("A9: đoạn một Tab / mã thụt Tab không thành bảng", async ({ page }) => {
  for (const text of ["Giá:\t65.000", "\ta = 1;\n\tb = 2;"]) {
    await pasteNew(page, { text });
    expect(await tables(page)).toHaveLength(0);
  }
});

test("A10: khối mã dán chữ thuần", async ({ page }) => {
  const c = await open(page, "?empty=1&content=1");
  await page.evaluate(() => (window as any).__ecx.store.insert("root", null, 0, [{ id: "code", type: "codeBlock", attrs: {}, inline: [] }]));
  await paste(c.locator('[data-ecx-block="code"][data-ecx-rich], [data-ecx-block="code"] [data-ecx-rich]').first(), { html: A1, text: TSV });
  const all = await blocks(page);
  expect(all.filter((b) => b.type === "table")).toHaveLength(0);
  expect(all[0].inline[0].text).toContain("Tên\tGiá\tMã\tNgày");
});

const RICH_PASTE = excel(tr(["1", "2", "3"]) + tr(["4", "5", "6"])).replace(/<!\[if[\s\S]*endif\]>/, "");

test("A11 + A12: con trỏ trong ô → điền từ ô đó, thêm dòng / cột; hoàn tác một lần", async ({ page }) => {
  const c = await open(page, "?doc=rich");
  const cell = c.locator('[data-type="table"] td [data-ecx-rich]', { hasText: "b1" }).first();
  await cell.click();
  const before = await blocks(page);
  await paste(cell, { html: RICH_PASTE, text: "1\t2\t3\r\n4\t5\t6\r\n" });
  expect(await tables(page)).toHaveLength(1);
  expect(grid((await tables(page))[0])).toEqual([["A", "B", "", ""], ["a1", "1", "2", "3"], ["", "4", "5", "6"]]);
  await page.keyboard.press(`${mod}+z`);
  expect(await blocks(page)).toEqual(before);
});

test("A11: đang chọn ô (không gõ) → cũng điền, không chèn bảng khác", async ({ page }) => {
  const c = await open(page, "?doc=rich");
  const id = (await tables(page))[0].content[1].content[0].id;
  await page.evaluate((i) => (window as any).__ecx.store.select([i], { editing: null }), id);
  await paste(c.locator(".ecx-canvas-root"), { text: "1\t2\n3\t4" });
  expect(await tables(page)).toHaveLength(1);
  expect(grid((await tables(page))[0])).toEqual([["A", "B"], ["1", "2"], ["3", "4"]]);
});

test("A12: dán bảng rồi hoàn tác một lần → bài như trước", async ({ page }) => {
  const c = await open(page, "?doc=post");
  const target = await emptyParagraph(page, c);
  const before = await shape(page);
  await paste(target, { html: A1, text: TSV });
  await page.keyboard.press(`${mod}+z`);
  expect(await shape(page)).toEqual(before);
});

test("A12: dán một ô ngay sau khi gõ → hoàn tác một lần chỉ bỏ phần dán", async ({ page }) => {
  const c = await open(page, "?doc=post");
  const el = await clickEnd(c, "Đoạn thứ hai.");
  await page.keyboard.type(" gõ");
  await paste(el, { text: " dán" });
  await page.keyboard.press(`${mod}+z`);
  expect((await blocks(page))[2].inline[0].text).toBe("Đoạn thứ hai. gõ");
});

test("A14: 1.000 dòng × 10 cột không treo quá 2 giây", async ({ page }) => {
  const c = await open(page, "?doc=post");
  const target = await emptyParagraph(page, c);
  const html = excel(Array.from({ length: 1000 }, (_, r) => tr(Array.from({ length: 10 }, (_, i) => `ô ${r}.${i}`))).join(""));
  const ms = await target.evaluate(async (el, h) => {
    const dt = new DataTransfer();
    dt.setData("text/html", h);
    const w = el.ownerDocument.defaultView!;
    const t = w.performance.now();
    el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
    await new Promise<void>((r) => w.requestAnimationFrame(() => w.setTimeout(r, 0)));
    return w.performance.now() - t;
  }, html);
  console.log(`A14: ${Math.round(ms)} ms`);
  expect((await tables(page))[0].content).toHaveLength(1000);
  expect(ms).toBeLessThan(2000);
});

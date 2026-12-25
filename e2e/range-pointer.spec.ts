import { expect, test } from "@playwright/test";
import { open, shape, state, texts } from "./helpers";
import { at, drag, picked, rich, shiftClick } from "./range-helpers";

/** Ca B (chuột): bôi đen bắt đầu ở đâu cũng được, bấm thường như cũ. Khối chữ của ?doc=post: 0 tiêu đề, 1 và 2 đoạn văn. */
const P1 = "Nội dung bài viết.", P2 = "Đoạn thứ hai.", H = "Tiêu đề bài";

test.describe("B15 bấm lệch ra ngoài ô chữ rồi kéo", () => {
  test("lệch trái 6px → từ đầu dòng", async ({ page }) => {
    const c = await open(page, "?doc=post");
    const box = (await rich(c, P1).boundingBox())!;
    await drag(page, { x: box.x - 6, y: box.y + box.height / 2 }, await at(c, P2, 4));
    expect(await picked(page)).toEqual([[1, 0], [2, 4]]);
  });
  test("lệch phải chữ → từ cuối dòng", async ({ page }) => {
    const c = await open(page, "?doc=post");
    const end = await at(c, P1, P1.length);
    await drag(page, { x: end.x + 40, y: end.y }, await at(c, P2, 4));
    expect(await picked(page)).toEqual([[1, P1.length], [2, 4]]);
  });
  test("lề trang", async ({ page }) => {
    const c = await open(page, "?doc=post");
    const frame = (await page.locator("iframe[data-ecx-canvas]").boundingBox())!;
    const p = await at(c, P1, 0);
    await drag(page, { x: frame.x + 12, y: p.y }, await at(c, P2, 4));
    expect(await picked(page)).toEqual([[1, 0], [2, 4]]);
  });
  test("khe giữa hai đoạn", async ({ page }) => {
    const c = await open(page, "?doc=post");
    const a = (await rich(c, P1).boundingBox())!, b = (await rich(c, P2).boundingBox())!;
    await drag(page, { x: a.x + 3, y: (a.y + a.height + b.y) / 2 }, await at(c, H, 3));
    const got = (await picked(page))!;
    expect(got[0]).toEqual([0, 3]);
    expect([[1, P1.length], [2, 0]]).toContainEqual(got[1]);
  });
  test("bấm thường ngoài ô chữ (không kéo) không bôi đen", async ({ page }) => {
    const c = await open(page, "?doc=post");
    const box = (await rich(c, P1).boundingBox())!;
    await page.mouse.click(box.x - 6, box.y + box.height / 2);
    await page.mouse.move(box.x + 100, box.y + 40);
    expect(await picked(page)).toBeNull();
    expect((await state(page)).range).toBeNull();
  });
});

test("B16 bắt đầu ở vùng trống dưới bài kéo ngược lên: từ cuối bài tới chỗ thả, không thêm đoạn mới", async ({ page }) => {
  const c = await open(page, "?doc=post");
  const last = (await rich(c, P2).boundingBox())!;
  await drag(page, { x: last.x + 200, y: last.y + last.height + 120 }, await at(c, P1, 4));
  expect(await picked(page)).toEqual([[1, 4], [2, P2.length]]);
  expect(await texts(page)).toHaveLength(3);
});

test("B16 bấm thường ở vùng trống dưới bài vẫn thêm đoạn trống và đặt con trỏ", async ({ page }) => {
  const c = await open(page, "?doc=post");
  const last = (await rich(c, P2).boundingBox())!;
  await page.mouse.click(last.x + 200, last.y + last.height + 120);
  await expect.poll(() => texts(page)).toHaveLength(4);
  await page.keyboard.type("Z");
  expect((await texts(page))[3]).toBe("paragraph:Z");
});

test.describe("B17 tiêu đề bài", () => {
  test("kéo từ tiêu đề bài xuống thân bài: chọn thân bài từ đầu tới chỗ thả", async ({ page }) => {
    const c = await open(page, "?doc=post&title=1&titleText=Tên bài");
    const title = (await c.locator(".ecx-doc-title").boundingBox())!;
    await drag(page, { x: title.x + 20, y: title.y + title.height / 2 }, await at(c, P1, 4));
    expect(await picked(page)).toEqual([[0, 0], [1, 4]]);
    await expect(c.locator(".ecx-doc-title")).toHaveText("Tên bài");
  });
  test("kéo từ thân bài lên tiêu đề bài: dừng ở đầu thân bài", async ({ page }) => {
    const c = await open(page, "?doc=post&title=1&titleText=Tên bài");
    const title = (await c.locator(".ecx-doc-title").boundingBox())!;
    await drag(page, await at(c, P1, 4), { x: title.x + 20, y: title.y + title.height / 2 });
    expect(await picked(page)).toEqual([[0, 0], [1, 4]]);
  });
});

test.describe("B19 đi qua khối đang chọn, cột, bảng, ảnh, nút", () => {
  // ?doc=rich — khối chữ: 0 Mở đầu, 1..4 ô bảng, 5 Trái, 6 Phải, 7 Kết
  test("kéo qua bảng, cột, ảnh, nút: bôi đen, cấu trúc giữ nguyên", async ({ page }) => {
    const c = await open(page, "?doc=rich");
    const before = await shape(page);
    await drag(page, await at(c, "Mở đầu", 3), await at(c, "Kết", 2));
    expect(await picked(page)).toEqual([[0, 3], [7, 2]]);
    expect(await shape(page)).toEqual(before);
  });
  test("bộ cột đang được chọn: kéo từ khe trong đó → bôi đen, không kéo thả khối", async ({ page }) => {
    const c = await open(page, "?doc=rich");
    const before = await shape(page);
    await page.evaluate(() => { const s = (window as any).__ecx.store; s.select([s.getState().docs.root.blocks[2].id], { editing: null }); });
    const right = (await rich(c, "Phải").boundingBox())!;
    await drag(page, { x: right.x - 4, y: right.y + right.height / 2 }, await at(c, "Kết", 2));
    expect((await state(page)).range).not.toBeNull();
    expect((await picked(page))![1]).toEqual([7, 2]);
    expect(await shape(page)).toEqual(before);
  });
  test("kéo trong một bảng vẫn chọn ô; kéo từ ô ra ngoài bảng thì bôi đen chữ", async ({ page }) => {
    const c = await open(page, "?doc=rich");
    await drag(page, await at(c, "a1", 1), await at(c, "b1", 1));
    let st = await state(page);
    expect(st.range).toBeNull();
    expect(st.selection.ids).toHaveLength(2);
    await page.keyboard.press("Escape");
    await drag(page, await at(c, "a1", 1), await at(c, "Trái", 2));
    st = await state(page);
    expect(st.selection.ids).toHaveLength(0);
    expect(await picked(page)).toEqual([[3, 1], [5, 2]]);
  });
});

test.describe("B6 Shift+bấm", () => {
  test("đặt con trỏ rồi Shift+bấm đoạn khác: đúng từ chỗ đó tới chỗ đó, cả ngược chiều", async ({ page }) => {
    const c = await open(page, "?doc=post");
    const a = await at(c, P1, 4);
    await page.mouse.click(a.x, a.y);
    await shiftClick(page, await at(c, P2, 6));
    expect(await picked(page)).toEqual([[1, 4], [2, 6]]);
    // Shift+bấm tiếp: điểm neo giữ nguyên, đầu chuyển
    await shiftClick(page, await at(c, H, 3));
    expect(await picked(page)).toEqual([[0, 3], [1, 4]]);
  });
  test("cùng một khối: chọn đoạn chữ, không chọn cả khối", async ({ page }) => {
    const c = await open(page, "?doc=post");
    const a = await at(c, P1, 2);
    await page.mouse.click(a.x, a.y);
    await shiftClick(page, await at(c, P1, 8));
    expect(await picked(page)).toEqual([[1, 2], [1, 8]]);
    expect((await state(page)).selection.ids).toHaveLength(0);
    await page.keyboard.type("X");
    expect((await texts(page))[1]).toBe("paragraph:NộX bài viết.");
  });
  test("đang chọn KHỐI: Shift+bấm chọn dải khối như cũ", async ({ page }) => {
    const c = await open(page, "?doc=post");
    await page.evaluate(() => { const s = (window as any).__ecx.store; s.select([s.getState().docs.root.blocks[0].id], { editing: null }); });
    await shiftClick(page, await at(c, P2, 3));
    const st = await state(page);
    expect(st.range).toBeNull();
    expect(st.selection.ids).toHaveLength(3);
  });
});

test("B14 kéo trong một đoạn: chọn chữ trong đoạn như cũ", async ({ page }) => {
  const c = await open(page, "?doc=post");
  await drag(page, await at(c, P1, 4), await at(c, P1, 8));
  expect((await state(page)).range).toBeNull();
  expect(await picked(page)).toEqual([[1, 4], [1, 8]]);
  await page.keyboard.type("X");
  expect((await texts(page))[1]).toBe(`paragraph:${P1.slice(0, 4)}X${P1.slice(8)}`);
});

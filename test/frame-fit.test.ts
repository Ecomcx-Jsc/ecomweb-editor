import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { frameFit } from "../src/v2/canvas/fit";

describe("frameFit", () => {
  it("máy tính: luôn vẽ đúng bề rộng khung (không vẽ 1440 rồi thu) → media query theo bề rộng thật", () => {
    for (const w of [1800, 1440, 1054, 800, 0]) assert.deepEqual(frameFit("desktop", w, false), { width: null, fit: 1, zoom: 1 });
  });
  it("breakpoint theme đè được: khổ không vượt breakpoint", () => {
    assert.equal(frameFit("mobile", 900, false, { mobile: 360, tablet: 700 }).width, 360);
    assert.equal(frameFit("tablet", 900, false, { mobile: 360, tablet: 700 }).width, 700);
  });
  it("tablet 768, điện thoại 390, không thu theo chỗ trống", () => {
    assert.deepEqual(frameFit("tablet", 500, false), { width: 768, fit: 1, zoom: 1 });
    assert.equal(frameFit("mobile", 300, false).width, 390);
  });
  it("thu nhỏ trang nhân thêm 0,5", () => {
    assert.equal(frameFit("tablet", 1000, true).zoom, 0.5);
    assert.equal(frameFit("desktop", 1440, true).zoom, 0.5);
    assert.equal(frameFit("desktop", 1000, true).zoom, 0.5);
  });
});

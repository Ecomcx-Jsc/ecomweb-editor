import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { frameFit } from "../src/v2/canvas/fit";

describe("frameFit", () => {
  it("máy tính: vẽ ở bề rộng cửa sổ rồi thu cho vừa chỗ trống", () => {
    assert.deepEqual(frameFit("desktop", 1054, false, undefined, 1440, true), { width: 1440, fit: 1054 / 1440, zoom: 1 });
    assert.deepEqual(frameFit("desktop", 1280, false, undefined, 1280, true), { width: 1280, fit: 1, zoom: 1 });
    assert.equal(frameFit("desktop", 1500, false, undefined, 1920, true).fit, 1500 / 1920);
    assert.equal(frameFit("desktop", 1900, false, undefined, 1280, true).fit, 1); // không phóng to
  });
  it("cột bên mở/đóng đổi tỉ lệ, không đổi bề rộng vẽ", () => {
    assert.equal(frameFit("desktop", 1440, false, undefined, 1440, true).fit, 1);
    const a = frameFit("desktop", 800, false, undefined, 1440, true);
    assert.equal(a.width, 1440); assert.equal(a.fit, 800 / 1440);
  });
  it("không nhỏ hơn breakpoint tablet + 1", () => {
    assert.equal(frameFit("desktop", 700, false, { mobile: 480, tablet: 1100 }, 1024, true).width, 1101);
    assert.equal(frameFit("desktop", 700, false, undefined, 600, true).width, 783);
  });
  it("mặc định: vẽ đúng chỗ trống, không thu; chưa đo thì 100%", () => {
    assert.deepEqual(frameFit("desktop", 900, false, undefined, 1440), { width: null, fit: 1, zoom: 1 });
    assert.deepEqual(frameFit("desktop", 900, false, undefined, 1440, false), { width: null, fit: 1, zoom: 1 });
    assert.deepEqual(frameFit("desktop", 0, false, undefined, 1440, true), { width: null, fit: 1, zoom: 1 });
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

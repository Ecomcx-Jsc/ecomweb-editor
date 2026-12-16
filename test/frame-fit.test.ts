import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { frameFit } from "../src/v2/canvas/fit";

describe("frameFit", () => {
  it("máy tính: ≥1440 phủ 100%, hẹp hơn vẽ 1440 rồi thu", () => {
    assert.deepEqual(frameFit("desktop", 1054, false), { width: 1440, fit: 1054 / 1440, zoom: 1054 / 1440 });
    assert.deepEqual(frameFit("desktop", 1800, false), { width: null, fit: 1, zoom: 1 });
    assert.deepEqual(frameFit("desktop", 1440, false), { width: null, fit: 1, zoom: 1 });
  });
  it("chỗ quá hẹp (< 0,6) thì vẽ vừa khung", () => {
    assert.deepEqual(frameFit("desktop", 800, false), { width: null, fit: 1, zoom: 1 });
  });
  it("chưa đo thì không thu", () => {
    assert.equal(frameFit("desktop", 0, false).zoom, 1);
  });
  it("tablet 768, điện thoại 390, không thu theo chỗ trống", () => {
    assert.deepEqual(frameFit("tablet", 500, false), { width: 768, fit: 1, zoom: 1 });
    assert.equal(frameFit("mobile", 300, false).width, 390);
  });
  it("thu nhỏ trang nhân thêm 0,5", () => {
    assert.equal(frameFit("tablet", 1000, true).zoom, 0.5);
    assert.equal(frameFit("desktop", 1440, true).zoom, 0.5);
    assert.equal(frameFit("desktop", 1000, true).zoom, 0.5 * 1000 / 1440);
  });
});

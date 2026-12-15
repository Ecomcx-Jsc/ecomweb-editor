import assert from "node:assert/strict";
import { test } from "node:test";
import { deviceOf, overridesOf, uiDeviceOf } from "../src/v2/ui/device-logic";

test("khổ trình soạn <-> khoá lưu", () => {
  assert.equal(deviceOf("desktop"), "base");
  assert.equal(deviceOf("mobile"), "mobile");
  assert.equal(uiDeviceOf("base"), "desktop");
  assert.equal(uiDeviceOf("tablet"), "tablet");
});

test("overridesOf: khổ khác có giá trị riêng", () => {
  assert.deepEqual(overridesOf({ base: "1rem", mobile: "2rem" }, "base"), ["mobile"]);
  assert.deepEqual(overridesOf({ base: "1rem", mobile: "2rem" }, "mobile"), ["base"]);
  assert.deepEqual(overridesOf({ tablet: 1, mobile: 2 }, "tablet"), ["mobile"]);
  assert.deepEqual(overridesOf("1rem", "mobile"), ["base"]);
  assert.deepEqual(overridesOf("1rem", "base"), []);
  assert.deepEqual(overridesOf(undefined, "base"), []);
  assert.deepEqual(overridesOf({ mobile: "" }, "base"), []);
});

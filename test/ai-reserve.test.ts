import assert from "node:assert/strict";
import { test } from "node:test";
import { reserveSpace } from "../src/v2/ui/ai-reserve";

test("hộp AI nổi chừa chỗ dưới khối rồi trả lại margin cũ (không đè đoạn kế)", () => {
  const el = { style: { marginBottom: "4px", marginTop: "" } } as unknown as HTMLElement;
  const undo = reserveSpace(el, 120.2, "bottom");
  assert.equal(el.style.marginBottom, "121px");
  undo();
  assert.equal(el.style.marginBottom, "4px");
});

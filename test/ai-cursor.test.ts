import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { AiCursor, cursorSpot } from "../src/v2/ai/fx";

/** Plan 81 A9: con trỏ AI không che chữ của khối đang sửa và tự ẩn khi xong. */
const covers = (s: ReturnType<typeof cursorSpot>, r: { left: number; right: number; top: number; bottom: number }) => {
  const w = s.compact ? 18 : 56, h = s.compact ? 22 : 36;
  return s.x < r.right && s.x + w > r.left && s.y < r.bottom && s.y + h > r.top;
};

test("con trỏ đứng ngoài khung khối: lề phải, lề trái, hoặc chỉ mũi tên phía trên", () => {
  for (const [rect, width] of [
    [{ left: 200, right: 800, top: 100, bottom: 130 }, 1200],
    [{ left: 200, right: 1180, top: 100, bottom: 400 }, 1200],
    [{ left: 0, right: 375, top: 100, bottom: 400 }, 375],
  ] as const) {
    const spot = cursorSpot(rect, width);
    assert.ok(!covers(spot, rect), JSON.stringify({ rect, spot }));
    assert.ok(spot.x >= 0 && spot.x <= width - 18, JSON.stringify(spot));
  }
});

test("con trỏ tự ẩn khi đứng yên (việc đã xong)", () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const el = () => ({ style: {} as Record<string, string>, classList: { toggle() {}, add() {}, remove() {} }, setAttribute() {}, appendChild() {}, remove() {}, className: "", innerHTML: "" });
    const doc = { getElementById: () => null, createElement: el, body: el(), defaultView: null };
    const cursor = new AiCursor(doc as never, {} as never);
    cursor.place(10, 10);
    cursor.show();
    assert.equal(cursor.visible, true);
    mock.timers.tick(1000);
    cursor.place(20, 20);
    mock.timers.tick(1500);
    assert.equal(cursor.visible, true, "còn đang di chuyển thì chưa ẩn");
    mock.timers.tick(3000);
    assert.equal(cursor.visible, false);
  } finally { mock.timers.reset(); }
});

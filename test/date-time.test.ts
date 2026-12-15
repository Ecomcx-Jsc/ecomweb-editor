import assert from "node:assert/strict";
import { test } from "node:test";
import { isoToParts, partsToIso, partsToWall, quickIso, quickWall, wallToParts } from "../src/v2/ui/date-time-logic";

test("ISO ↔ ngày + giờ giữ nguyên thời điểm", () => {
  const iso = "2026-03-05T08:30:00.000Z";
  const { date, time } = isoToParts(iso);
  assert.match(date, /^\d{4}-\d{2}-\d{2}$/);
  assert.match(time, /^\d{2}:\d{2}$/);
  assert.equal(partsToIso(date, time), iso);
});
test("rỗng / sai → rỗng; thiếu ngày → undefined; thiếu giờ → 00:00", () => {
  assert.deepEqual(isoToParts(undefined), { date: "", time: "" });
  assert.deepEqual(isoToParts("xx"), { date: "", time: "" });
  assert.equal(partsToIso("", "10:00"), undefined);
  assert.equal(partsToIso("2026-03-05", ""), new Date("2026-03-05T00:00").toISOString());
});
test("nút nhanh", () => {
  const now = new Date(2026, 0, 31, 15, 0);
  assert.equal(quickIso("clear", "2026-01-01T00:00:00.000Z", now), undefined);
  assert.equal(quickIso("today", undefined, now), new Date(2026, 0, 31, 0, 0).toISOString());
  const cur = new Date(2026, 0, 10, 9, 15).toISOString();
  assert.equal(quickIso("today", cur, now), new Date(2026, 0, 31, 9, 15).toISOString());
  assert.equal(quickIso("plus7", cur, now), new Date(2026, 0, 17, 9, 15).toISOString());
  assert.equal(quickIso("plus7", undefined, now), new Date(2026, 1, 7, 0, 0).toISOString());
});
test("giờ tường (có múi giờ): giữ đúng định dạng YYYY-MM-DDTHH:mm, không đổi theo giờ máy", () => {
  assert.deepEqual(wallToParts("2026-03-05T14:30"), { date: "2026-03-05", time: "14:30" });
  assert.deepEqual(wallToParts(undefined), { date: "", time: "" });
  assert.equal(partsToWall("2026-03-05", "14:30"), "2026-03-05T14:30");
  assert.equal(partsToWall("2026-03-05", ""), "2026-03-05T00:00");
  assert.equal(partsToWall("", "14:30"), undefined);
  const now = new Date(2026, 0, 31, 12, 0);
  assert.equal(quickWall("plus7", "2026-01-10T09:15", now), "2026-01-17T09:15");
  assert.equal(quickWall("today", "2026-01-10T09:15", now), "2026-01-31T09:15");
  assert.equal(quickWall("clear", "2026-01-10T09:15", now), undefined);
});

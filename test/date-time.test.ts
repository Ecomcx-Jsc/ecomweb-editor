import assert from "node:assert/strict";
import { test } from "node:test";
import { isoToParts, partsToIso, quickIso } from "../src/v2/ui/date-time-logic";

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

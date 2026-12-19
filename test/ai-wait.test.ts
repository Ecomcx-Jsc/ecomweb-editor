import assert from "node:assert/strict";
import { test } from "node:test";
import { aiWaitText } from "../src/v2/ui/ai-wait";

const l = { aiWorking: "AI đang viết…", aiThinking: "AI đang suy nghĩ… {n}s" };
test("chờ chữ đầu: hiện 'đang suy nghĩ' đếm giây; có chữ rồi: 'đang viết'", () => {
  assert.equal(aiWaitText(l, 0, false), "AI đang suy nghĩ… 0s");
  assert.equal(aiWaitText(l, 7.9, false), "AI đang suy nghĩ… 7s");
  assert.equal(aiWaitText(l, 7.9, true), "AI đang viết…");
});

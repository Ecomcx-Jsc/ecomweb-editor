import assert from "node:assert/strict";
import test from "node:test";
import { inlineMarks } from "../src/v2/ai/chat/inline-marks";

test("AI is told about the links and marked text of a block", () => {
  const out = inlineMarks([
    { type: "text", text: "Xem " },
    { type: "text", text: "trang giá", marks: [{ type: "link", attrs: { href: "/gia" } }] },
    { type: "text", text: "quan trọng", marks: [{ type: "bold" }, { type: "italic" }] },
  ]);
  assert.deepEqual(out.links, [{ text: "trang giá", href: "/gia" }]);
  assert.deepEqual(out.marks, [{ text: "quan trọng", marks: ["bold", "italic"] }]);
  assert.deepEqual(inlineMarks([{ type: "text", text: "plain" }]), {});
  assert.deepEqual(inlineMarks(undefined), {});
});

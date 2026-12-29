import { test } from "node:test";
import assert from "node:assert/strict";
import { contractRegistry } from "../src/v2/ai/contract";
import { readInline } from "../src/v2/ai/commands";

const read = (md: string) => readInline(contractRegistry(), md, (reason) => { throw new Error(reason); })
  .map((n) => (n.type === "hardBreak" ? "⏎" : n.text)).join("");

test("a line break the AI writes stays a line of the block", () => {
  assert.equal(read("Một \r\n  hai\nba\n"), "Một⏎hai⏎ba");
  assert.equal(read("**đậm\nđậm**\n\n\n\nsau"), "đậm⏎đậm⏎⏎sau");
});

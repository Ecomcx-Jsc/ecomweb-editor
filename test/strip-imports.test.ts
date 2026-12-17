import assert from "node:assert/strict";
import { test } from "node:test";
import { stripForeignImports } from "../src/v2/canvas/strip-imports";

test("E16: @import chỉ cho cùng nguồn, nguồn ngoài bị bỏ", () => {
  const o = "http://localhost:5199";
  const r = stripForeignImports(`@import url("https://evil.example/x.css");@import "/theme/own.css";@import url(//evil.example/y.css);p{color:red}`, o);
  assert.equal(r.blocked, true);
  assert.ok(r.css.includes('@import "/theme/own.css";'));
  assert.ok(!r.css.includes("evil.example"));
  assert.ok(r.css.includes("p{color:red}"));
  assert.equal(stripForeignImports("p{a:b}", o).blocked, false);
});

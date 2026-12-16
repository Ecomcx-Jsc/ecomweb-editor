import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { scopeThemeCss, absolutizeUrls } from "../src/v2/canvas/scope-css";

describe("scopeThemeCss", () => {
  it("viết lại main/article/.site và bỏ bố cục của vỏ", () => {
    const out = scopeThemeCss("body{margin:0;display:flex;color:red;font-family:var(--f)}main{max-width:900px;color:blue}.site a{color:green}.prose h2{margin-top:2em}");
    assert.ok(out.includes("body{color:red;font-family:var(--f)}"));
    assert.ok(out.includes(".ecx-canvas-root{color:blue}"));
    assert.ok(out.includes(".ecx-canvas-root a{color:green}"));
    assert.ok(out.includes(".prose h2{margin-top:2em}"));
  });
  it("đệ quy @media, giữ @keyframes", () => {
    const out = scopeThemeCss("@media (min-width:600px){article{padding:3rem;color:#111}}@keyframes x{from{margin:0}to{margin:1px}}");
    assert.ok(out.includes("@media (min-width:600px){.ecx-canvas-root{color:#111}}"));
    assert.ok(out.includes("@keyframes x{from{margin:0}to{margin:1px}}"));
  });
  it("absolutizeUrls", () => {
    assert.ok(absolutizeUrls("a{background:url(../i.png)}", "https://s.x/css/a.css").includes("https://s.x/i.png"));
  });
});

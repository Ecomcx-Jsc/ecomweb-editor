import test from "node:test";
import assert from "node:assert/strict";
import { buttonIconFx, BUTTON_ICON_FX_CSS } from "../src/v2/core/button-icon-fx";

test("mặc định / không icon: không class, không style", () => {
  assert.deepEqual(buttonIconFx({ icon: "arrow-right" }), { className: "", style: {} });
  assert.deepEqual(buttonIconFx({ iconRotate: "90", iconHoverFx: "spin" }), { className: "", style: {} });
  assert.equal(buttonIconFx({ icon: "x", iconRotate: "0", iconHoverFx: "none", iconLoopFx: "none", iconFlip: false }).className, "");
});
test("sinh class + gap, chặn giá trị lạ", () => {
  const r = buttonIconFx({ icon: "x", iconRotate: "180", iconFlip: true, iconHoverFx: "bounce", iconLoopFx: "pulse", iconGap: 99 });
  assert.equal(r.className, "ecx-ifx-r180 ecx-ifx-flip ecx-ifx-h-bounce ecx-ifx-l-pulse ecx-ifx-gap");
  assert.equal(r.style["--ecx-ifx-gap"], "32px");
  assert.equal(buttonIconFx({ icon: "x", iconRotate: "45", iconHoverFx: "evil" }).className, "");
});
test("CSS: chỉ transform/opacity trong keyframes, có reduced-motion", () => {
  assert.match(BUTTON_ICON_FX_CSS, /prefers-reduced-motion: reduce/);
  const frames = [...BUTTON_ICON_FX_CSS.matchAll(/@keyframes[^{]+\{((?:[^{}]|\{[^}]*\})*)\}/g)].map((m) => m[1]);
  assert.ok(frames.length >= 5);
  for (const f of frames) for (const prop of f.matchAll(/([a-z-]+):/g)) assert.ok(["transform", "opacity"].includes(prop[1]), prop[1]);
});

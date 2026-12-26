import assert from "node:assert/strict";
import { test } from "node:test";
import { registerCoreBlocks } from "../src/v2/blocks";
import { BlockTypeRegistry } from "../src/v2/core/registry";
import { labelsV2 } from "../src/v2/labels";
import { aiControls, findControl, type AiControl } from "../src/v2/ai/controls";
import { ONE_HOME, locOfControl, readLoc, type OneHome } from "../src/v2/core/one-home";
import { commitAttrs, projectAttrs } from "../src/v2/ui/one-home";

/** Mỗi thứ một ô (plan 81): nơi lưu cũ vẫn đọc được ở ô chính, sửa ô chính thì gỡ nơi cũ, mở bảng không đổi bài. */
const registry = new BlockTypeRegistry();
registerCoreBlocks(registry, labelsV2("vi"));
const groups = Object.entries(ONE_HOME).flatMap(([type, list]) => list.map((g) => [type, g] as [string, OneHome]));
const SAMPLE = (loc: string): unknown => (/textAlign|listAlign|quoteAlign|triggerAlign|HeadAlign/.test(loc) ? "center"
  : /[Ww]eight/.test(loc) ? "700" : /fontFamily/.test(loc) ? "mono" : /fontStyle/.test(loc) ? "italic" : /textTransform/.test(loc) ? "uppercase"
  : /textDecoration|Underline/.test(loc) ? "underline" : /[Ss]hadow/.test(loc) ? "lg" : /border\.style/.test(loc) ? "dashed"
  : /gradient|Gradient/.test(loc) ? "linear-gradient(90deg, #111111 0%, #222222 100%)" : /[Cc]olor|Bg$|background\.color/.test(loc) ? "#123456" : "37px");
const put = (loc: string, value: unknown): Record<string, unknown> => {
  const [kind, ...rest] = loc.split(":");
  const nest = (path: string, v: unknown) => path.split(".").reverse().reduce<unknown>((inner, key) => ({ [key]: inner }), v);
  if (kind === "attr") return { [rest[0]]: value };
  if (kind === "style") return { style: nest(rest[0], value) };
  const [state, path] = /^(hover|active)\./.test(rest[1]) ? [rest[1].split(".")[0], rest[1].replace(/^\w+\./, "")] : ["style", rest[1]];
  return { parts: { [rest[0]]: { [state]: nest(path, value) } } };
};
const pruned = (attrs: unknown) => JSON.parse(JSON.stringify(attrs));

test("có đủ nhóm để gộp", () => assert.ok(groups.length > 100, String(groups.length)));

test("aiControls chỉ còn ô chính; khoá và nhãn của ô cũ vẫn gọi tới ô chính", () => {
  const problems: string[] = [];
  for (const [type, g] of groups) {
    const list = aiControls(registry, type);
    const main = list.filter((c) => locOfControl(c) === g.at);
    if (main.length !== 1) { problems.push(`${type}: thiếu ô chính ${g.at}`); continue; }
    const hidden = new Set(g.also);
    for (const c of list) if (hidden.has(locOfControl(c))) problems.push(`${type}: còn hiện ${c.key}`);
    for (const old of main[0].aliases ?? []) {
      const found = findControl(list, old.key, old.state);
      if ("error" in found || found !== main[0]) problems.push(`${type}: khoá cũ ${old.key} → ${"error" in found ? found.error : found.key}`);
    }
  }
  assert.deepEqual(problems, []);
});

test("giá trị đặt ở nơi cũ hiện ở ô chính; sửa ô chính thì nơi cũ được gỡ; về mặc định thì gỡ hết", () => {
  const problems: string[] = [];
  for (const [type, g] of groups) for (const old of g.also) {
    if (old.startsWith("style:_")) continue;
    const real = put(old, SAMPLE(old));
    const before = JSON.stringify(real);
    const view = projectAttrs(type, real);
    if (readLoc(view, g.at) === undefined) { problems.push(`${type}: ${old} không hiện ở ${g.at}`); continue; }
    if (readLoc(view, old) !== undefined) problems.push(`${type}: ${old} vẫn còn trong bảng`);
    // Mở bảng rồi không sửa gì (ghi lại y nguyên) → bài không đổi
    if (JSON.stringify(commitAttrs(type, real, view, {})) !== before || JSON.stringify(real) !== before) problems.push(`${type}: mở bảng làm đổi bài (${old})`);
    const next = SAMPLE(g.at) === "#123456" ? "#654321" : SAMPLE(g.at) === "37px" ? "41px" : undefined;
    const patch = next === undefined ? undefined : put(g.at, next);
    if (patch) {
      const top = Object.keys(patch)[0];
      const merged = { [top]: top === g.at.split(":")[1] ? patch[top] : deep((view as Record<string, unknown>)[top], patch[top]) };
      const out = commitAttrs(type, real, view, merged);
      if (readLoc(out, old) !== undefined) problems.push(`${type}: sửa ${g.at} chưa gỡ ${old}`);
      if (readLoc(out, g.at) !== next) problems.push(`${type}: sửa ${g.at} chưa ghi (${JSON.stringify(pruned(out))})`);
    }
    const gone = commitAttrs(type, real, view, { [g.at.startsWith("attr:") ? g.at.slice(5) : g.at.startsWith("style:") ? "style" : "parts"]: undefined });
    if (readLoc(gone, old) !== undefined || readLoc(gone, g.at) !== undefined) problems.push(`${type}: về mặc định ${g.at} còn ${old}`);
  }
  assert.deepEqual(problems, []);
});

test("không có hai ô trùng tên trong một mục", () => {
  const problems: string[] = [];
  for (const t of registry.all()) for (const lang of ["vi", "en"]) {
    const seen = new Map<string, AiControl>();
    for (const c of aiControls(registry, t.name, lang)) {
      const id = `${c.section}|${c.state ?? ""}|${c.label}`;
      const other = seen.get(id);
      if (other) problems.push(`${t.name}/${lang}: “${c.label}” = ${other.key} + ${c.key}`);
      seen.set(id, c);
    }
  }
  assert.deepEqual(problems, []);
});

function deep(a: any, b: any): any {
  return a && b && typeof a === "object" && typeof b === "object" && !Array.isArray(b) ? Object.keys(b).reduce((o, k) => ({ ...o, [k]: deep(a[k], b[k]) }), { ...a }) : b;
}

test("bản vá xoá hẳn ô cũ (đổi bố cục Icon Box) → căn chữ về mặc định, dù đang lưu ở đâu", () => {
  for (const attrs of [{ textAlign: "center" }, { style: { textAlign: { base: "center" } } }]) {
    const next = commitAttrs("iconBox", attrs, projectAttrs("iconBox", attrs), { position: "left", textAlign: undefined });
    assert.deepEqual(pruned(next), { position: "left" });
  }
  const kept = { style: { textAlign: { base: "center" } } };
  assert.deepEqual(pruned(commitAttrs("iconBox", kept, projectAttrs("iconBox", kept), { position: "left" })), { ...kept, position: "left" });
});

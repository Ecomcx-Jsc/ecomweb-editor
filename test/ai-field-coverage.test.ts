import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { test } from "node:test";
import ts from "typescript";
import { coreControlsFor, partsFor } from "@ecomcx/ecomweb-content";
import { registerCoreBlocks } from "../src/v2/blocks";
import { BlockTypeRegistry } from "../src/v2/core/registry";
import { labelsV2 } from "../src/v2/labels";
import { registerCoreBindingSources } from "../src/v2/core/bindings";
import { blockControls } from "../src/shared/panel-store";
import { STYLE_FIELD_IDS, styleGroups } from "../src/v2/ui/style-supports";
import { aiControls } from "../src/v2/ai/controls";
import { PART_HOVER, PART_PATHS, STYLE_FIELDS, STYLE_FIELD_EXCEPTIONS } from "../src/v2/ai/fields";
import { checkContract, contractCommands } from "../src/v2/ai/contract";

/** Lớp 1 (plan 81): ô nào Inspector có mà AI không có → đỏ. Lớp 2 phía trình soạn: mọi ô đặt được, bài đổi, trả về được. */
const registry = new BlockTypeRegistry();
registerCoreBlocks(registry, labelsV2("vi"));
registerCoreBindingSources("vi");

/** Lá của `BlockStyle` đọc từ khai báo kiểu thật của @ecomcx/ecomweb-content. */
function styleLeafPaths(): string[] {
  const root = path.dirname(createRequire(import.meta.url).resolve("@ecomcx/ecomweb-content/package.json"));
  const file = ts.createSourceFile("style.d.ts", readFileSync(path.join(root, "dist/style.d.ts"), "utf8"), ts.ScriptTarget.Latest, true);
  const interfaces = new Map(file.statements.filter(ts.isInterfaceDeclaration).map((d) => [d.name.text, d.members]));
  const out = new Set<string>();
  const walk = (members: ts.NodeArray<ts.TypeElement>, prefix: string) => {
    for (const m of members) if (ts.isPropertySignature(m) && m.type) visit(m.type, prefix + (m.name as ts.Identifier).text);
  };
  const visit = (node: ts.TypeNode, at: string): void => {
    if (ts.isTypeReferenceNode(node)) {
      const name = (node.typeName as ts.Identifier).text;
      if ((name === "Dev" || name === "Responsive") && node.typeArguments) return visit(node.typeArguments[0], at);
      const members = interfaces.get(name);
      if (members && name !== "TextShadow") return walk(members, `${at}.`);
    } else if (ts.isTypeLiteralNode(node)) return walk(node.members, `${at}.`);
    out.add(at);
  };
  walk(interfaces.get("BlockStyle")!, "");
  return [...out];
}

test("phủ tính năng: mọi lá của BlockStyle có ô AI (ngoại lệ phải ghi lý do)", () => {
  const leaves = styleLeafPaths();
  assert.ok(leaves.length > 60, `đọc kiểu hỏng: ${leaves.length}`);
  const have = new Set(STYLE_FIELDS.flatMap((f) => [f.path, ...(f.hover ? [`hover.${f.path}`] : [])]));
  assert.deepEqual(leaves.filter((x) => !have.has(x) && !STYLE_FIELD_EXCEPTIONS[x]), []);
  assert.deepEqual(Object.entries(STYLE_FIELD_EXCEPTIONS).filter(([, why]) => why.length < 10), []);
});

/** Mã ô của Inspector → đường dẫn trong style (anchor / className là thuộc tính khối). */
const INSPECTOR: Record<string, string[]> = {
  appearance: ["fontWeight", "fontStyle"], link: ["link.color"], linkHover: ["link.hover"], borderWidth: ["border.width"], borderStyle: ["border.style"], borderColor: ["border.color"],
};
const CONTAINER_ONLY = new Set(["gap", "zIndex", "grow", "order"]);
const GROUP: Record<string, string[]> = {
  typography: ["fontFamily", "fontSize", "appearance", "lineHeight", "textAlign", "letterSpacing", "textDecoration", "textTransform", "writingMode", "textShadow"],
  color: ["textGradient", "link"], spacing: ["padding", "margin", "width", "maxWidth", "minHeight"], border: ["borderWidth", "borderStyle", "borderColor", "radius"], effects: ["shadow", "aspectRatio"],
};

test("phủ tính năng: ô của Inspector, ô riêng của khối và từng phần có tên đều có cho AI, từng loại khối", () => {
  const missing: string[] = [];
  for (const t of registry.all()) {
    // Ô đã gộp (mỗi thứ một ô) vẫn gọi được bằng khoá cũ: tính cả bí danh
    const keys = new Set(aiControls(registry, t.name).flatMap((c) => [c.key, ...(c.aliases ?? []).map((a) => a.key)]));
    const need = (key: string) => { if (!keys.has(key)) missing.push(`${t.name}: ${key}`); };
    if (t.supports?.style !== false) {
      const groups = styleGroups(t.name, t) as Set<string>;
      for (const id of STYLE_FIELD_IDS) {
        if (t.name === "column" && id === "grow") continue; // Width is stored on the column and rendered by its row.
        const group = Object.keys(GROUP).find((g) => GROUP[g].includes(id));
        if (group ? !groups.has(group) : CONTAINER_ONLY.has(id) && t.kind !== "container") continue;
        if (id === "gradient" && !groups.has("color") && !groups.has("background")) continue;
        if (id === "linkHover" && !(t.kind === "container" && groups.has("color"))) continue;
        if (id === "anchor" || id === "className") { if (t.supports?.[id] !== false) need(id); continue; }
        for (const p of INSPECTOR[id] ?? [id]) need(p);
      }
      need("customCss");
      for (const [name, spec] of partsFor(blockControls(), t.name)) {
        for (const prop of spec.props) for (const p of PART_PATHS[prop]) {
          need(`parts.${name}.${p}`);
          if (spec.hover && PART_HOVER.has(p)) need(`parts.${name}.hover.${p}`);
        }
        if (spec.toggle) need(`parts.${name}.hidden`);
      }
    }
    for (const key of Object.keys(coreControlsFor(t.name))) need(key);
  }
  assert.deepEqual(missing, []);
});

test("hợp đồng: mỗi loại khối × mỗi ô chạy được, bài đổi thật, đặt lại mặc định thì về như cũ", async () => {
  const commands = contractCommands(registry);
  assert.ok(commands.length > 1500, String(commands.length));
  assert.deepEqual(await checkContract(registry, commands), []);
});

test("ai-contract.json trong repo khớp trình soạn hiện tại (chạy: node scripts/ai-contract.mjs)", () => {
  const saved = JSON.parse(readFileSync("ai-contract.json", "utf8"));
  assert.equal(saved.version, 1);
  assert.deepEqual(saved.commands, JSON.parse(JSON.stringify(contractCommands(registry))));
});

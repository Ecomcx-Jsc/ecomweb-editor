import assert from "node:assert/strict";
import { test } from "node:test";
import { defineBlock, TEXT_SIZES } from "@ecomcx/ecomweb-content";
import { makeBlock, kindOf, type BNode } from "../src/v2/core/model";
import { EditorStore } from "../src/v2/core/store";
import { BlockTypeRegistry } from "../src/v2/core/registry";
import { registerCoreBlocks } from "../src/v2/blocks";
import { labelsV2 } from "../src/v2/labels";
import { registerCoreBindingSources } from "../src/v2/core/bindings";
import { canContain } from "../src/v2/core/structure";
import { STYLE_CONTROL_IDS } from "../src/v2/ui/style-supports";
import { aiControls } from "../src/v2/ai/commands";
import { AI_OP_NAMES, runAiOps } from "../src/v2/ai/run-ops";
import { CORE_BINDABLE } from "../src/v2/core/bindings";

/**
 * Plan 72 · A2 — "người làm được gì thì AI làm được đúng cái đó": duyệt MỌI khối trong registry; mỗi điều khiển của bảng Thuộc tính /
 * thanh công cụ phải có đường op. Thêm điều khiển / khối mới mà không có đường op → test đỏ.
 */
const registry = new BlockTypeRegistry();
registerCoreBlocks(registry, labelsV2("vi"), { dynamic: true });
registerCoreBindingSources("vi");

/** Mỗi mã điều khiển của tab Kiểu dáng / Nâng cao → phần `parts` của op `style` (hoặc `set`) làm đúng việc đó. */
const STYLE_OPS: Record<string, { op: "style" | "set"; parts: Record<string, unknown> }> = {
  typography: { op: "style", parts: { fontSize: "18px" } }, color: { op: "style", parts: { "color.text": "#112233" } },
  background: { op: "style", parts: { background: { color: "#eeeeee" } } }, overlay: { op: "style", parts: { background: { overlay: "#000000", overlayOpacity: 40 } } },
  spacing: { op: "style", parts: { padding: "8px", margin: "8px" } }, structure: { op: "style", parts: { width: "50%", minHeight: "100px" } },
  border: { op: "style", parts: { "border.width": "1px", "border.style": "solid", "border.color": "#cccccc", radius: "6px" } },
  place: { op: "style", parts: { place: { type: "relative", top: "4px" } } }, transform: { op: "style", parts: { transform: { rotate: 3 } } },
  backdrop: { op: "style", parts: { backdropBlur: "8px" } }, sticky: { op: "style", parts: { position: { type: "sticky", top: "0px" } } },
  audience: { op: "style", parts: { audience: "guest" } }, schedule: { op: "style", parts: { schedule: { from: "2030-01-01T00:00:00Z" } } },
  customCss: { op: "style", parts: { customCss: "selector { opacity: .9 }" } }, motion: { op: "style", parts: { motion: { in: "fade-up" } } },
  visibility: { op: "style", parts: { hide: ["mobile"] } }, advanced: { op: "set", parts: { anchor: "a1", className: "c1" } },
  fontFamily: { op: "style", parts: { fontFamily: "serif" } }, fontSize: { op: "style", parts: { fontSize: "20px" } }, appearance: { op: "style", parts: { fontWeight: "700", fontStyle: "italic" } },
  lineHeight: { op: "style", parts: { lineHeight: 1.5 } }, textAlign: { op: "style", parts: { textAlign: "center" } }, letterSpacing: { op: "style", parts: { letterSpacing: "1px" } },
  textDecoration: { op: "style", parts: { textDecoration: "underline" } }, textTransform: { op: "style", parts: { textTransform: "uppercase" } }, writingMode: { op: "style", parts: { writingMode: "vertical" } },
  textShadow: { op: "style", parts: { textShadow: { x: 1, y: 1, blur: 2, color: "#000000" } } }, textGradient: { op: "style", parts: { textGradient: "linear-gradient(90deg,#f00,#00f)" } },
  gradient: { op: "style", parts: { gradient: "linear-gradient(90deg,#f00,#00f)" } }, link: { op: "style", parts: { "link.color": "#0000ff" } }, linkHover: { op: "style", parts: { "link.hover": "#ff0000" } },
  padding: { op: "style", parts: { padding: "12px" } }, margin: { op: "style", parts: { margin: "12px" } }, width: { op: "style", parts: { width: "80%" } }, maxWidth: { op: "style", parts: { maxWidth: "640px" } },
  minHeight: { op: "style", parts: { minHeight: "120px" } }, gap: { op: "style", parts: { gap: "16px" } }, zIndex: { op: "style", parts: { zIndex: 3 } }, grow: { op: "style", parts: { grow: 1 } },
  order: { op: "style", parts: { order: 2 } }, aspectRatio: { op: "style", parts: { aspectRatio: "16/9" } },
  borderWidth: { op: "style", parts: { "border.width": "2px" } }, borderStyle: { op: "style", parts: { "border.style": "dashed" } }, borderColor: { op: "style", parts: { "border.color": "#336699" } },
  radius: { op: "style", parts: { radius: "8px" } }, shadow: { op: "style", parts: { shadow: "md" } }, anchor: { op: "set", parts: { anchor: "neo" } }, className: { op: "set", parts: { className: "mau" } },
};
/** Mỗi nút của thanh công cụ / menu khối → loại op. */
const TOOLBAR_OPS: Record<string, (typeof AI_OP_NAMES)[number]> = {
  moveUp: "move", moveDown: "move", dragDrop: "move", insertBefore: "insert", insertAfter: "insert", delete: "remove", duplicate: "duplicate", group: "wrap", columns: "wrap",
  transform: "transform", variation: "variation", blockStyle: "blockStyle", layout: "layout", align: "set", link: "set", bind: "bind", editText: "text", styles: "style", settings: "set",
};

test("mọi mã điều khiển của tab Kiểu dáng / Nâng cao có đường op", async () => {
  const missing = STYLE_CONTROL_IDS.filter((id) => !STYLE_OPS[id]);
  assert.deepEqual(missing, [], `điều khiển chưa có đường op cho AI: ${missing.join(", ")} — thêm vào STYLE_OPS (và danh mục admin)`);
  const bad: string[] = [];
  for (const [id, m] of Object.entries(STYLE_OPS)) {
    const store = new EditorStore({ blocks: [{ ...makeBlock("group", {}, [makeBlock("paragraph", {}, "x")]), id: "g" }] });
    const op = m.op === "style" ? { op: "style", id: "g", parts: m.parts } : { op: "set", id: "g", attrs: m.parts };
    const r = await runAiOps({ store, registry }, [op]);
    if (r.applied !== 1) bad.push(`${id}: ${r.skipped.map((s) => s.reason).join(";")}`);
  }
  assert.deepEqual(bad, []);
});

test("toolbar: mỗi nút có loại op hợp lệ", () => {
  for (const [btn, op] of Object.entries(TOOLBAR_OPS)) assert.ok(AI_OP_NAMES.includes(op), `${btn} → ${op}`);
});

/** Giá trị mẫu hợp lệ cho một thuộc tính theo lược đồ. */
const sampleOf = (spec: any): unknown => {
  if (spec.enum?.length) return spec.enum[spec.enum.length - 1];
  switch (spec.type) {
    case "boolean": return !spec.default;
    case "number": case "integer": return Math.min(spec.max ?? 5, Math.max(spec.min ?? 0, 3));
    case "url": return "https://example.com/x";
    case "json": return spec.default ?? {};
    default: return spec.pattern ? undefined : "mẫu";
  }
};

/** Lệnh được nhận: đã làm, hoặc không có gì để đổi (giá trị mẫu trùng mặc định / dữ liệu không hiện trên trang). */
const accepted = (r: { results?: Array<{ ok: boolean; code?: string }> }) => { const x = r.results?.[0]; return !!x && (x.ok || x.code === "no_change" || x.code === "covered"); };

test("duyệt mọi khối trong registry: thuộc tính, biến thể, bố cục, đổi loại, gắn dữ liệu đều đặt được bằng op", async () => {
  const problems: string[] = [];
  let blocks = 0;
  for (const t of registry.all()) {
    blocks++;
    // Khối con (tab, hàng bảng, ô biểu mẫu…) đặt trong cha hợp lệ của nó; "t" là khối đang thử
    const mount = (): BNode[] => {
      let node: BNode = { ...registry.create(t.name), id: "t" };
      for (let guard = 0; guard < 4; guard++) {
        if (canContain(null, node.type)) break;
        const pname = registry.all().find((x) => x.kind === "container" && canContain(x.name, node.type))?.name;
        if (!pname) break;
        const par = registry.create(pname);
        node = { ...par, content: [node] };
      }
      return [node];
    };
    const mk = () => mount()[0];
    // 1) thuộc tính
    for (const [k, spec] of Object.entries(t.attributes ?? {})) {
      const v = sampleOf(spec);
      if (v === undefined) continue;
      const store = new EditorStore({ blocks: mount() });
      const r = await runAiOps({ store, registry }, [{ op: "set", id: "t", attrs: { [k]: v } }]);
      if (!accepted(r)) problems.push(`${t.name}.${k}: ${r.skipped[0]?.reason}`);
    }
    // 2) biến thể có attrs, bố cục
    for (const v of t.variations ?? []) if (v.attrs) {
      const store = new EditorStore({ blocks: mount() });
      const r = await runAiOps({ store, registry }, [{ op: "variation", id: "t", name: v.name }]);
      if (!accepted(r)) problems.push(`${t.name} biến thể ${v.name}: ${r.skipped[0]?.reason}`);
    }
    for (const l of t.layouts ?? []) {
      // Mẫu dựng sẵn kèm nội dung: chỉ có lúc chèn, như người dùng
      const store = new EditorStore({ blocks: l.create ? [] : mount() });
      const r = await runAiOps({ store, registry }, [l.create ? { op: "block.insert", type: t.name, preset: l.id, title: "A", items: [{ title: "A" }], to: "end" } as never : { op: "layout", id: "t", name: l.id }]);
      if (!accepted(r)) problems.push(`${t.name} bố cục ${l.id}: ${r.skipped[0]?.reason}`);
    }
    // 3) đổi loại: op phải nhận (không được báo "không đổi … thành")
    for (const tr of t.transforms ?? []) {
      const store = new EditorStore({ blocks: mount() });
      const r = await runAiOps({ store, registry }, [{ op: "transform", id: "t", to: tr.to }]);
      if (r.skipped[0]?.reason?.includes("thành")) problems.push(`${t.name} → ${tr.to}: ${r.skipped[0].reason}`);
    }
    // 4) gắn dữ liệu
    for (const attr of (t.bindable ?? CORE_BINDABLE[t.name] ?? [])) {
      const store = new EditorStore({ blocks: mount() });
      const r = await runAiOps({ store, registry }, [{ op: "bind", id: "t", attr, source: "core/post", args: { field: "title" } }]);
      if (!accepted(r)) problems.push(`${t.name} gắn ${attr}: ${r.skipped[0]?.reason}`);
    }
    // 5) Kiểu dáng + kiểu khối + anchor / className
    if (t.supports?.style !== false && !t.hidden) {
      const store = new EditorStore({ blocks: mount() });
      const r = await runAiOps({ store, registry }, [{ op: "style", id: "t", parts: { "color.text": "#112233" } }]);
      if (!accepted(r)) problems.push(`${t.name} style: ${r.skipped[0]?.reason}`);
    }
    // 6) chèn được ở cấp trang hoặc trong cha hợp lệ
    if (!t.hidden && !t.templateOnly && !t.structure?.parents) {
      const store = new EditorStore({ blocks: [] });
      const r = await runAiOps({ store, registry }, [{ op: "insert", block: { type: t.name } }]);
      if (!accepted(r)) problems.push(`${t.name} chèn: ${r.skipped[0]?.reason}`);
    }
    void kindOf;
  }
  assert.ok(blocks > 30, "registry phải có đủ khối lõi");
  assert.deepEqual(problems, []);
});

/** Mọi điều khiển của Inspector phải gắn data-ecx-key để AI tìm ô, sáng ô, chạy giá trị: mỗi <Row>/<Checkbox> trong các bảng đều phải có k= / data-ecx-key=. */
test("mọi điều khiển Inspector có data-ecx-key", async () => {
  const { readFileSync, readdirSync } = await import("node:fs");
  const dirs = ["src/v2/ui", "src/v2/blocks"], skip = new Set(["attr-form.tsx" /* đã bọc data-ecx-key={k} */, "ai.tsx", "toolbar.tsx", "options.tsx", "unit-controls.tsx", "command-palette.tsx", "inserter.tsx"]);
  const bad: string[] = [];
  for (const d of dirs) for (const f of readdirSync(d).filter((x) => x.endsWith(".tsx") && !skip.has(x))) {
    readFileSync(`${d}/${f}`, "utf8").split("\n").forEach((line, i) => {
      for (const m of line.matchAll(/<(Row|Checkbox)\b/g)) {
        if (m[1] === "Row" && !/<Row\b[^>]*\blabel=/.test(line)) continue;
        if (!/\bk=|data-ecx-key=/.test(line.slice(m.index))) bad.push(`${d}/${f}:${i + 1}`);
      }
    });
  }
  assert.deepEqual(bad, [], "điều khiển Inspector thiếu data-ecx-key");
});

test("mọi định dạng chữ của schema trình soạn áp được lên đoạn chọn", async () => {
  const { inlineSchema } = await import("../src/v2/text/rich-schema");
  const parameters: Record<string, unknown> = {
    link: "/menu",
    highlight: "#ffe500",
    footnote: "Ghi chú",
    color: "#112233",
    size: Object.keys(TEXT_SIZES)[0],
    transform: "uppercase",
  };
  for (const [name, type] of Object.entries(inlineSchema.marks)) {
    if (name === "unknownMark") continue; // định dạng do plugin quản lý và được lưu nguyên dạng
    const fields = name === "textStyle" ? Object.keys(type.spec.attrs ?? {}) : [name];
    for (const field of fields) {
      const store = new EditorStore({ blocks: [{ ...makeBlock("paragraph", {}, "ABC DEF"), id: "p" }] });
      const result = await runAiOps({ store, registry }, [{ op: "mark.apply", id: "p", range: { from: 0, to: 3 }, marks: {
        [field]: parameters[field] ?? true,
      } }]);
      assert.equal(result.applied, 1, `${name}.${field}: ${JSON.stringify(result.results)}`);
      const inline = store.block("p")?.inline ?? [];
      assert.equal(inline[0]?.text, "ABC", field);
      assert.ok(inline[0]?.marks?.some((mark) => mark.type === name), field);
      assert.equal(inline.at(-1)?.marks?.length ?? 0, 0, field);
    }
  }
});

test("điều khiển mới của khối plugin xuất hiện và thực thi qua cùng lược đồ", async () => {
  const plugins = new BlockTypeRegistry();
  const definition = defineBlock({
    name: "trial/promo", title: "Khuyến mãi", content: "none",
    attributes: {
      offer: { type: "string", label: "Ưu đãi" },
      theme: { type: "string", enum: ["warm", "fresh"], enumLabels: ["Ấm", "Mát"], label: "Tông" },
    },
  });
  plugins.registerDefinition(definition as never);
  const node = plugins.create(definition.name);
  const store = new EditorStore({ blocks: [node] });
  const controls = aiControls(plugins, definition.name);
  assert.deepEqual(controls.filter((field) => field.target === "attr" && !["anchor", "className"].includes(field.key)).map((field) => field.key), Object.keys(definition.attributes!));
  const run = await runAiOps({ store, registry: plugins }, [
    { op: "block.set", id: node.id, control: "Ưu đãi", value: "Giảm 20%" },
    { op: "block.set", id: node.id, control: "Tông", value: "Mát" },
  ]);
  assert.equal(run.applied, 2, JSON.stringify(run.results));
  assert.equal(store.block(node.id)?.attrs.theme, "fresh");
  assert.equal(store.block(node.id)?.attrs.offer, "Giảm 20%");
});

test("mỗi nút sửa tài liệu trong thanh công cụ có lệnh AI", async () => {
  const { readFileSync } = await import("node:fs");
  const routes: Record<string, (typeof AI_OP_NAMES)[number]> = {
    moveUp: "block.move", moveDown: "block.move", drag: "block.move",
    locked: "block.lock", lock: "block.lock", rename: "block.rename", group: "wrap", ungroup: "block.unwrap",
    insertBefore: "block.insert", insertAfter: "block.insert", duplicate: "block.duplicate", remove: "block.remove",
    pasteStyle: "block.copy_style", cut: "block.move",
    mergeCells: "table.merge", mergeRight: "table.merge", mergeDown: "table.merge", splitCell: "table.split",
    clearCells: "table.clear_cells", rowBefore: "table.add_row", rowAfter: "table.add_row",
    colBefore: "table.add_column", colAfter: "table.add_column", headerRow: "table.header_row",
    deleteRow: "table.remove_row", deleteColumn: "table.remove_column",
    outdent: "list.outdent", indent: "list.indent", inlineImageRemove: "text.image", inlineImage: "text.image",
    clearFormats: "mark.apply", link: "mark.apply", removeColumn: "block.remove", addColumn: "block.insert", addButton: "block.insert",
    hide: "block.set", show: "block.set", insertPattern: "pattern.insert", createPattern: "pattern.create", pluginBlockAction: "block.action",
  };
  const presentation = new Set(["selectParent", "selectNextText", "selectRow", "selectColumn", "selectAllCells", "editOriginal", "copy", "copyStyle"]);
  const toolbar = readFileSync("src/v2/ui/toolbar.tsx", "utf8");
  const tools = readFileSync("src/v2/blocks/tools.tsx", "utf8");
  const inserter = readFileSync("src/v2/ui/inserter.tsx", "utf8");
  const actions = new Set([...`${toolbar}\n${tools}`.matchAll(/<(?:MenuItem|ToolButton)\b[^\n]*?label=\{(?:`\$\{)?labels\.(\w+)/g)].map(match => match[1]));
  if (/toggleHidden\(store, ordered\)/.test(toolbar)) { actions.add("hide"); actions.add("show"); }
  if (/blockActionsFor\(nodes\.map/.test(toolbar)) actions.add("pluginBlockAction");
  if (/const nodes = patternBlocks\(p\)/.test(inserter)) actions.add("insertPattern");
  const missing = [...actions].filter(action => !presentation.has(action) && !AI_OP_NAMES.includes(routes[action]));
  assert.deepEqual(missing, [], `Thiếu lệnh cho ${missing.length}/${actions.size - presentation.size} thao tác: ${missing.join(", ")}`);
});

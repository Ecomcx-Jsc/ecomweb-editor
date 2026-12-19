import assert from "node:assert/strict";
import { test } from "node:test";
import { makeBlock, kindOf, type BNode } from "../src/v2/core/model";
import { EditorStore } from "../src/v2/core/store";
import { BlockTypeRegistry } from "../src/v2/core/registry";
import { registerCoreBlocks } from "../src/v2/blocks";
import { labelsV2 } from "../src/v2/labels";
import { registerCoreBindingSources } from "../src/v2/core/bindings";
import { canContain } from "../src/v2/core/structure";
import { STYLE_CONTROL_IDS } from "../src/v2/ui/style-supports";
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
      if (r.applied !== 1) problems.push(`${t.name}.${k}: ${r.skipped[0]?.reason}`);
    }
    // 2) biến thể có attrs, bố cục
    for (const v of t.variations ?? []) if (v.attrs) {
      const store = new EditorStore({ blocks: mount() });
      const r = await runAiOps({ store, registry }, [{ op: "variation", id: "t", name: v.name }]);
      if (r.applied !== 1) problems.push(`${t.name} biến thể ${v.name}: ${r.skipped[0]?.reason}`);
    }
    for (const l of t.layouts ?? []) {
      const store = new EditorStore({ blocks: mount() });
      const r = await runAiOps({ store, registry }, [{ op: "layout", id: "t", name: l.id }]);
      if (r.applied !== 1) problems.push(`${t.name} bố cục ${l.id}: ${r.skipped[0]?.reason}`);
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
      if (r.applied !== 1) problems.push(`${t.name} gắn ${attr}: ${r.skipped[0]?.reason}`);
    }
    // 5) Kiểu dáng + kiểu khối + anchor / className
    if (t.supports?.style !== false && !t.hidden) {
      const store = new EditorStore({ blocks: mount() });
      const r = await runAiOps({ store, registry }, [{ op: "style", id: "t", parts: { "color.text": "#112233" } }]);
      if (r.applied !== 1) problems.push(`${t.name} style: ${r.skipped[0]?.reason}`);
    }
    // 6) chèn được ở cấp trang hoặc trong cha hợp lệ
    if (!t.hidden && !t.templateOnly && !t.structure?.parents) {
      const store = new EditorStore({ blocks: [] });
      const r = await runAiOps({ store, registry }, [{ op: "insert", block: { type: t.name } }]);
      if (r.applied !== 1) problems.push(`${t.name} chèn: ${r.skipped[0]?.reason}`);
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

import { coreControlsFor } from "@ecomcx/ecomweb-content";
import { registerCoreBlocks } from "../blocks";
import { registerCoreBindingSources } from "../core/bindings";
import { kindOf, makeBlock, type BNode } from "../core/model";
import { canContain } from "../core/structure";
import { BlockTypeRegistry } from "../core/registry";
import { EditorStore } from "../core/store";
import { labelsV2 } from "../labels";
import { pathGet } from "../ui/device-style";
import { aiControls, needsOptionalIcon, type AiControl } from "./controls";
import { visibleSignature } from "./effective";
import { runAiOps } from "./run-ops";

/**
 * Hợp đồng hai lớp (plan 81): mỗi loại khối × mỗi ô × giá trị mẫu + mọi lệnh. `ai-contract.json` sinh từ đây
 * (node scripts/ai-contract.mjs); máy chủ phải nhận từng dòng, trình soạn phải chạy được từng dòng (test/ai-field-coverage).
 */
export interface ContractRow {
  id: string;
  op: string;
  blockType: string;
  command: Record<string, unknown>;
  blocks: Array<Record<string, unknown>>;
  catalog: Record<string, unknown>;
  /** Bài mẫu để chạy thử ở trình soạn (hàm nên không vào file JSON). */
  make?: () => BNode[];
}

const NUMBERS: Record<string, number> = {
  lineHeight: 2, zIndex: 5, grow: 2, order: 3, "layout.columns": 4, "motion.durationMs": 450, "motion.delay": 200, "motion.staggerStep": 120,
  "transform.rotate": 15, "transform.scale": 1.2, "transform.skewX": 10, "transform.skewY": 10, "divider.top.height": 120, "divider.bottom.height": 120,
  "background.overlayOpacity": 30, "background.imageOpacity": 60, "background.imageBlur": 5,
};
const TEXTS: Record<string, string> = {
  customCss: "selector { outline: 2px solid #e91e63 }", "background.position": "20% 30%", "schedule.from": "2026-01-01T00:00:00.000Z", "schedule.until": "2027-01-01T00:00:00.000Z",
};
const PLAIN = new Set(["none", "default", "normal", "horizontal", "smooth", ""]);
const GRADIENT = "linear-gradient(135deg, #e53935 0%, #1e88e5 100%)";

function sample(c: AiControl, current: unknown, spec: any): unknown {
  const path = c.path ?? c.key;
  if (c.key === "widths") return [2, 1];
  switch (c.kind) {
    case "color": return "#e91e63";
    case "length": return path === "backdropBlur" ? "8px" : path === "fontSize" ? "30px" : path === "letterSpacing" ? "2px" : "24px";
    case "enum": { const opts = c.options ?? [], now = String(current ?? spec?.default ?? ""); return opts.find((o) => !PLAIN.has(o) && o !== now) ?? opts.find((o) => o !== now); }
    case "number": {
      if (NUMBERS[path] !== undefined) return NUMBERS[path];
      const min = spec?.min ?? 0, max = spec?.max ?? 10, mid = Math.round((min + max) / 2);
      return mid === (current ?? spec?.default) ? Math.min(max, mid + 1) : mid || 1;
    }
    case "boolean": return (current ?? spec?.default) !== true;
    case "url": return path === "background.video" ? "/uploads/mau.mp4" : c.target === "attr" ? "https://example.com/mau.jpg" : "/uploads/mau.jpg";
    case "devices": return ["mobile"];
    case "gradient": return GRADIENT;
    case "shadow": return "lg";
    case "textShadow": return { x: 1, y: 2, blur: 4, color: "#e91e63" };
    case "icon": return (current ?? spec?.default) === "heart" ? "star" : "heart";
    default: {
      if (TEXTS[path]) return TEXTS[path];
      if (spec?.pattern) return ["24px", "50%", "16/9", "#e91e63", "1", "mau", "https://example.com/mau", "2026-01-01"].find((v) => new RegExp(spec.pattern).test(v));
      return "Mẫu thử";
    }
  }
}

/** Giá trị cần có sẵn để ô mẫu có nghĩa (ảnh nền trước khi chỉnh ảnh nền, lưới trước khi chỉnh số cột, hiệu ứng trước khi chỉnh tốc độ). */
function setupStyle(path: string): Record<string, unknown> | undefined {
  if (/^background\.(size|position|repeat|fixed|imageOpacity|imageBlur|imageBlend)$/.test(path)) return { background: { image: "/uploads/nen.jpg" } };
  if (/^background\.(overlayOpacity|overlayBlend)$/.test(path)) return { background: { overlay: "#000000" } };
  if (/^layout\.(columns|minColumnWidth)$/.test(path)) return { layout: { type: "grid" } };
  if (/^layout\.(direction|justify|align|wrap)$/.test(path)) return { layout: { type: "flex" } };
  if (path === "position.top") return { position: { type: "sticky" } };
  if (/^place\.(?!type)/.test(path)) return { place: { type: "relative" } };
  if (path === "motion.staggerStep") return { motion: { in: "fade", stagger: true } };
  if (/^motion\.(duration|durationMs|delay|repeat|stagger|ease)$/.test(path)) return { motion: { in: "fade" } };
  const side = /^divider\.(top|bottom)\.(?!shape)/.exec(path)?.[1] ?? /^divider\.(top|bottom)\.shape/.exec(path)?.[1];
  if (side && !path.endsWith(".shape")) return { divider: { [side]: { shape: "wave", color: "#e5e7eb" } } };
  return undefined;
}

export function contractRegistry(): BlockTypeRegistry {
  const registry = new BlockTypeRegistry();
  registerCoreBlocks(registry, labelsV2("vi"));
  registerCoreBindingSources("vi");
  return registry;
}

/** Khối loại `type` (id "t") đặt trong cha hợp lệ, id ổn định. */
function mount(registry: BlockTypeRegistry, type: string, style?: Record<string, unknown>): BNode[] {
  let n = 0;
  const fix = (b: BNode, id: string): BNode => ({ ...b, id, ...(b.content ? { content: b.content.map((c) => fix(c, `${id}-${++n}`)) } : {}) });
  let node = fix(registry.create(type), "t");
  if (type === "columns" && node.content?.length !== 2) node = { ...node, content: [fix(makeBlock("column"), "left"), fix(makeBlock("column"), "right")] };
  if (kindOf(type) === "text" && !node.inline?.length) node = { ...node, inline: [{ type: "text", text: "Chữ mẫu" }] };
  if (style) node = { ...node, attrs: { ...node.attrs, style } };
  for (let depth = 0; depth < 4 && !canContain(null, node.type); depth++) {
    const parent = registry.all().find((x) => x.kind === "container" && canContain(x.name, node.type))?.name;
    if (!parent) break;
    node = { id: `p${depth}`, type: parent, attrs: {}, content: [node] };
  }
  return [node];
}

const P = (id: string, text: string): BNode => ({ ...makeBlock("paragraph", {}, text), id });
const cell = (id: string, header: boolean, text: string): BNode => ({ ...makeBlock(header ? "tableHeader" : "tableCell", {}, [P(`${id}p`, text)]), id });
const item = (id: string, text: string): BNode => ({ ...makeBlock("listItem", {}, [P(`${id}p`, text)]), id });
/** Bài chung cho các lệnh không phải block.set. */
export function sampleDoc(): BNode[] {
  return [
    { ...makeBlock("heading", { level: 2 }, "Thực đơn"), id: "h" },
    P("p", "Cà phê pha phin thơm ngon"),
    { ...makeBlock("table", {}, [["Món", "Giá", ""], ["Trà đào", "35.000", ""], ["Bạc xỉu", "30.000", ""]].map((row, r) => ({ ...makeBlock("tableRow", {}, row.map((x, c) => cell(`c${r}${c}`, r === 0, x))), id: `r${r}` }))), id: "tb" },
    { ...makeBlock("bulletList", {}, [item("i1", "Một"), item("i2", "Hai"), item("i3", "Ba")]), id: "l" },
    { ...makeBlock("group", {}, [P("g1", "Trong nhóm")]), id: "g" },
    { ...makeBlock("buttons", {}, [{ ...makeBlock("button", { text: "Đặt bàn" }), id: "bt" }]), id: "bs" },
    { ...makeBlock("image", { src: "/uploads/mau.jpg" }), id: "img" },
  ];
}

const rows = (blocks: BNode[], path: number[] = []): Array<Record<string, unknown>> => blocks.flatMap((b, i) => [{
  id: b.id, type: b.type, path: [...path, i],
  ...(b.inline ? { text: b.inline.map((c) => c.text ?? "").join("").slice(0, 80) } : typeof b.attrs.text === "string" ? { text: b.attrs.text } : {}),
}, ...rows(b.content ?? [], [...path, i])]);

function catalogFor(registry: BlockTypeRegistry, blocks: BNode[], extraTypes: string[], control?: AiControl, controlType?: string) {
  const types = new Set([...rows(blocks).map((r) => r.type as string), ...extraTypes]);
  return {
    blocks: [...types].sort().map((name) => {
      const t = registry.get(name)!;
      return {
        name, title: t.title, kind: t.kind,
        ...(t.structure?.parents ? { parents: t.structure.parents } : {}),
        controls: control && name === controlType ? [{ key: control.key, label: control.label, target: control.target, ...(control.state ? { state: control.state } : {}) }] : [],
      };
    }),
    patterns: [], colors: [],
  };
}

const DESTRUCTIVE: Record<string, string> = {
  "block.content": "This group is a photo", "block.remove": "Remove this block", remove: "Remove this block", "block.unwrap": "Unwrap this group",
  "block.lock": "Lock this block", "doc.write": "Rewrite the article", "section.write": "Rewrite this section",
  "table.merge": "Merge these cells", "table.split": "Split these cells", "table.remove_row": "Remove this row",
  "table.remove_column": "Remove this column", "table.clear_cells": "Clear these cells", "list.remove_item": "Remove this item",
};

/** Mọi lệnh không phải "đặt một ô": [mã, lệnh, loại khối chính]. */
const COMMANDS: Array<[string, Record<string, unknown>, string]> = [
  ["block.insert", { op: "block.insert", type: "paragraph", text: "Đoạn mới", after: "h" }, "paragraph"],
  ["block.insert/tree-widths-as", { op: "block.insert", type: "columns", as: "pricing", widths: [2, 1], children: [
    { type: "column", children: [{ type: "group", children: [{ type: "paragraph", text: "Nội dung" }] }] },
    { type: "column", children: [{ type: "buttons", children: [{ type: "button", text: "Đăng ký" }] }] },
  ] }, "columns"],
  ["block.insert/tree-shorthand-attrs", { op: "block.insert", type: "columns", attrs: { widths: "2:1", children: [
    { type: "column", attrs: { children: [{ type: "heading", attrs: { text: "Thực đơn", level: 3 } }] } },
    { type: "column", attrs: { color: { background: "blue" }, children: [{ type: "bulletList", attrs: { items: ["Trà"] } }] } },
  ] } }, "columns"],
  ["block.insert/inside", { op: "block.insert", type: "paragraph", inside: "g", at: "start", text: "Trong nhóm" }, "paragraph"],
  ["block.move/inside", { op: "block.move", id: "p", inside: "g", after: "g1" }, "paragraph"],
  ["block.wrap/tree-as", { op: "block.wrap", as: "frame", block: { type: "group", children: [{ type: "group", children: [{ id: "p" }] }] } }, "group"],
  ["block.insert/columns", { op: "block.insert", type: "columns", count: 3, to: "end" }, "columns"],
  ["block.content", { op: "block.content", id: "g", children: [{ type: "image" }] }, "group"],
  ["block.remove", { op: "block.remove", id: "p" }, "paragraph"],
  ["block.move", { op: "block.move", id: "p", to: "end" }, "paragraph"],
  ["block.duplicate", { op: "block.duplicate", id: "p" }, "paragraph"],
  ["block.duplicate/place", { op: "block.duplicate", id: "p", to: "end" }, "paragraph"],
  ["block.transform", { op: "block.transform", id: "p", to: "heading" }, "paragraph"],
  ["block.rename", { op: "block.rename", id: "p", name: "Mở đầu" }, "paragraph"],
  ["block.lock", { op: "block.lock", id: "p", move: true }, "paragraph"],
  ["block.lock/unlock", { op: "block.lock", id: "p", unlock: true }, "paragraph"],
  ["block.wrap", { op: "block.wrap", ids: ["l", "img"], block: "columns" }, "bulletList"],
  ["block.unwrap", { op: "block.unwrap", id: "g" }, "group"],
  ["text.set", { op: "text.set", id: "p", text: "Chữ mới" }, "paragraph"],
  ["text.replace/range", { op: "text.replace", id: "p", find: "phin", range: { from: 11, to: 15 }, with: "máy" }, "paragraph"],
  ["text.replace", { op: "text.replace", id: "p", find: "phin", with: "máy" }, "paragraph"],
  ["text.image", { op: "text.image", id: "p", at: 0, attrs: { src: "/uploads/mau.jpg" } }, "paragraph"],
  ["mark.apply/range", { op: "mark.apply", id: "p", find: "phin", range: { from: 11, to: 15 }, marks: { bold: true } }, "paragraph"],
  ["mark.apply", { op: "mark.apply", id: "p", marks: { bold: true } }, "paragraph"],
  ["table.mark", { op: "table.mark", table: "tb", column: 2, marks: { color: "#e53935" } }, "table"],
  ["doc.write", { op: "doc.write", markdown: "## Mới\n\nNội dung mới." }, "paragraph"],
  ["section.write", { op: "section.write", heading: "Ưu đãi", markdown: "## Ưu đãi\n\nGiảm 10%." }, "paragraph"],
  ["table.add_row", { op: "table.add_row", table: "tb" }, "table"],
  ["table.remove_row", { op: "table.remove_row", table: "tb", row: 3 }, "table"],
  ["table.sort", { op: "table.sort", table: "tb", column: 2 }, "table"],
  ["table.add_column", { op: "table.add_column", table: "tb", header: "Ghi chú" }, "table"],
  ["table.rename_column", { op: "table.rename_column", table: "tb", column: 2, text: "Giá bán" }, "table"],
  ["table.remove_column", { op: "table.remove_column", table: "tb", column: 3 }, "table"],
  ["table.set_cell", { op: "table.set_cell", table: "tb", row: 2, column: 3, text: "Mới" }, "table"],
  ["table.clear_cells", { op: "table.clear_cells", table: "tb", row: 2, column: 1 }, "table"],
  ["table.merge", { op: "table.merge", table: "tb", columns: [2, 3] }, "table"],
  ["table.split", { op: "table.split", table: "tb" }, "table"],
  ["table.header_row", { op: "table.header_row", table: "tb", on: false }, "table"],
  ["block.insert_all", { op: "block.insert_all" }, "paragraph"],
  ["block.wrap/columns", { op: "block.wrap", block: "columns", columns: [["l"], ["img"]], after: "tb" }, "columns"],
  ["block.set/hover-lift", { op: "block.set", id: "p", control: "hover.lift", state: "hover", value: true }, "paragraph"],
  ["list.set_item/color", { op: "list.set_item", list: "l", item: 1, textColor: "#112233" }, "bulletList"],
  ["table.paint/cells", { op: "table.paint", table: "tb", cells: ["c11", "c12"], background: ["#ffffff"] }, "table"],
  ["table.paint", { op: "table.paint", table: "tb", by: "cell", background: "auto" }, "table"],
  ["table.paint/rules", { op: "table.paint", table: "tb", columns: ["Giá"], rules: [{ op: "gte", value: 35000, background: "#43a047" }] }, "table"],
  ["table.row_height", { op: "table.row_height", table: "tb", row: 2 }, "table"],
  ["table.fill_empty", { op: "table.fill_empty", table: "tb", text: "Mẫu" }, "table"],
  ["table.insert", { op: "table.insert", table: "tb", type: "bulletList", items: ["Một"] }, "table"],
  ["list.add_item", { op: "list.add_item", list: "l", text: "Bốn" }, "bulletList"],
  ["list.add_item/under", { op: "list.add_item", list: "l", under: "Hai", text: "Con của Hai" }, "bulletList"],
  ["list.remove_item", { op: "list.remove_item", list: "l", item: 1 }, "bulletList"],
  ["list.set_item", { op: "list.set_item", list: "l", item: 1, text: "Số một" }, "bulletList"],
  ["list.paint", { op: "list.paint", list: "l", colors: "auto" }, "bulletList"],
  ["list.indent", { op: "list.indent", list: "l", item: 2 }, "bulletList"],
  ["list.outdent", { op: "list.outdent", list: "l", item: "1.1" }, "bulletList"],
  ["change.undo/turn", { op: "change.undo", scope: "turn" }, "paragraph"],
  ["change.undo/block", { op: "change.undo", scope: "block", id: "tb" }, "table"],
  ["change.undo/session-block", { op: "change.undo", scope: "session", id: "tb" }, "table"],
  ["change.undo/session", { op: "change.undo", scope: "session" }, "paragraph"],
  ["view/go", { op: "view", do: "go", ids: ["p"] }, "paragraph"],
  ["insert", { op: "insert", index: 0, block: { type: "paragraph", text: "Đầu bài" } }, "paragraph"],
  ["move", { op: "move", ids: ["p"], index: 0 }, "paragraph"],
  ["remove", { op: "remove", ids: ["p"] }, "paragraph"],
  ["set", { op: "set", id: "h", attrs: { level: 3 } }, "heading"],
  ["style", { op: "style", id: "p", parts: { "color.text": "#e91e63" } }, "paragraph"],
  ["text", { op: "text", id: "p", markdown: "Chữ **đậm**" }, "paragraph"],
  ["wrap", { op: "wrap", ids: ["p"], block: "group" }, "paragraph"],
  ["duplicate", { op: "duplicate", id: "p" }, "paragraph"],
  ["transform", { op: "transform", id: "p", to: "heading" }, "paragraph"],
  ["bind", { op: "bind", id: "p", attr: "content", source: "core/post", args: { field: "title" } }, "paragraph"],
];

export function contractCommands(registry: BlockTypeRegistry = contractRegistry()): ContractRow[] {
  const out: ContractRow[] = [];
  for (const t of [...registry.all()].sort((a, b) => a.name.localeCompare(b.name))) {
    for (const c of aiControls(registry, t.name)) {
      const style = c.target === "attr" ? undefined : setupStyle(c.path!);
      const make = () => {
        const blocks = mount(registry, t.name, style);
        const target = find(blocks, "t")!;
        if (c.part === "highlight" && target.inline) target.inline = [...target.inline, { type: "text", text: " mới", marks: [{ type: "highlight" }] }] as typeof target.inline;
        if (needsOptionalIcon(t.name, c, target.attrs)) target.attrs = { ...target.attrs, icon: "heart" };
        return blocks;
      };
      const blocks = make();
      const target = find(blocks, "t")!;
      const spec = c.target === "attr" ? t.attributes?.[c.path ?? c.key] ?? coreControlsFor(t.name)[c.key] : undefined;
      const current = c.target === "attr" ? target.attrs[c.path ?? c.key] : c.target === "style" ? pathGet(target.attrs.style, c.path!) : undefined;
      const value = sample(c, current, spec);
      if (value === undefined) continue;
      out.push({
        id: `block.set/${t.name}/${c.key}`, op: "block.set", blockType: t.name, command: { op: "block.set", id: "t", control: c.key, value },
        blocks: rows(blocks), catalog: catalogFor(registry, blocks, [], c, t.name), make,
      });
    }
  }
  for (const [id, command, blockType] of COMMANDS) {
    const make = sampleDoc;
    const blocks = make();
    const type = typeof command.type === "string" ? command.type : typeof command.to === "string" && registry.get(command.to) ? command.to : undefined;
    out.push({
      id, op: String(command.op), blockType,
      command: DESTRUCTIVE[String(command.op)] ? { ...command, because: DESTRUCTIVE[String(command.op)] } : command,
      blocks: rows(blocks), catalog: catalogFor(registry, blocks, [...(type ? [type] : []), "column", "listItem"]), make,
    });
  }
  return out;
}

const find = (blocks: BNode[], id: string): BNode | undefined => {
  for (const b of blocks) { if (b.id === id) return b; const hit = find(b.content ?? [], id); if (hit) return hit; }
  return undefined;
};

export function contractFile(): string {
  const rowsOut = contractCommands().map((r) => JSON.stringify(r));
  return `{"version":1,"commands":[\n${rowsOut.join(",\n")}\n]}\n`;
}

/** Lệnh cần bài đã được sửa trước (mới có gì để tách / trả lại / thụt ra). */
const PREPARE: Record<string, Array<Record<string, unknown>>> = {
  "table.split": [{ op: "table.merge", table: "tb", columns: [2, 3] }],
  "block.lock/unlock": [{ op: "block.lock", id: "p", move: true }],
  "list.outdent": [{ op: "list.indent", list: "l", item: 2 }],
  "change.undo/turn": [{ op: "text.set", id: "p", text: "Đổi" }],
  "change.undo/block": [{ op: "table.add_row", table: "tb" }],
  "change.undo/session-block": [{ op: "table.add_row", table: "tb" }, { op: "table.add_column", table: "tb" }],
  "change.undo/session": [{ op: "text.set", id: "p", text: "Đổi" }],
};

/** Chạy từng dòng trên trình soạn: phải đổi được; ô đặt xong đặt lại mặc định thì bài về như cũ. */
export async function checkContract(registry: BlockTypeRegistry, list: ContractRow[]): Promise<string[]> {
  const problems: string[] = [];
  const specs = (type: string) => registry.get(type)?.attributes;
  for (const row of list) {
    const store = new EditorStore({ blocks: row.make!() });
    const ctx = { store, registry };
    for (const op of PREPARE[row.id] ?? []) await runAiOps(ctx, [op]);
    const id = typeof row.command.id === "string" ? row.command.id : "t";
    const made = find(store.getState().docs.root.blocks, id);
    const before = visibleSignature(store.getState().docs.root.blocks, specs);
    const run = await runAiOps(ctx, [row.command]);
    const result = run.results?.[0];
    if (!result?.ok || !result.changed) { problems.push(`${row.id} = ${JSON.stringify(row.command.value)}: ${result?.code} ${result?.reason}`); continue; }
    if (row.op !== "block.set" || !made) continue;
    // Ô khối mẫu đã có giá trị (chữ mẫu của khối): trả về giá trị đó; còn lại là đặt về mặc định
    const control = aiControls(registry, made.type).find((c) => c.key === row.command.control)!;
    const partStyle = control.part && !control.state ? (made.attrs.parts as any)?.[control.part]?.style : undefined;
    const had = control.target === "attr" ? made.attrs[control.path ?? control.key] : control.target === "style" ? pathGet(made.attrs.style, control.path!) : pathGet(partStyle, control.path!);
    const was = (had as { base?: unknown } | undefined)?.base ?? had; // giá trị theo khổ: lệnh nhận bản máy tính
    const reset = await runAiOps(ctx, [{ ...row.command, value: was ?? null }]);
    // Nền chuyển màu thay màu nền có sẵn của khối mẫu: trả lại cả màu nền
    if (control.path === "gradient" && partStyle?.color?.background) await runAiOps(ctx, [{ ...row.command, control: String(row.command.control).replace(/gradient$/, "color.background"), value: partStyle.color.background }]);
    if (!reset.results?.[0]?.ok) problems.push(`${row.id} đặt lại: ${reset.results?.[0]?.reason}`);
    else if (visibleSignature(store.getState().docs.root.blocks, specs) !== before) problems.push(`${row.id}: đặt lại mặc định không về như cũ: ${JSON.stringify(find(store.getState().docs.root.blocks, id)?.attrs)}`);
  }
  return problems;
}

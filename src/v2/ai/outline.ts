import type { BNode } from "../core/model";
import { inlineNodeText, kindOf } from "../core/model";
import type { EditorStore } from "../core/store";
import type { BlockTypeRegistry } from "../core/registry";
import { aiControls, aiStyleFields, mainTextKey } from "./commands";
import { aiSafeAttrs } from "./controls";
import { marksAt } from "./groups";
import { pluginAnimations } from "../../shared/animation-store";
import { blockActionsFor } from "../../shared/panel-store";

/**
 * Dàn bài cho AI: đủ thông tin, ít chữ. Mỗi khối một dòng (id, loại, chữ ngắn); bảng = lưới chữ đánh số dòng,
 * danh sách = mục đánh số, nút = chữ → liên kết. Khối đang chọn / được nhắc: giá trị đang đặt + các ô dùng được (nhãn = khoá).
 */
export interface OutlineOptions { lang?: string; selection?: string[]; message?: string; maxDetail?: number; maxChars?: number }

const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "d").toLowerCase();
const plain = (b: BNode): string => {
  if (b.inline) return b.inline.map((c) => inlineNodeText(c, " ")).join("");
  if (typeof b.attrs.text === "string") return b.attrs.text;
  return (b.content ?? []).map(plain).filter(Boolean).join(" ");
};
const cut = (s: string, n: number) => { const t = s.replace(/\s+/g, " ").trim(); return t.length > n ? t.slice(0, n - 1) + "…" : t; };
const q = (s: string) => JSON.stringify(s);
/** Chữ kèm định dạng, viết như Markdown mà lệnh sửa chữ nhận. */
const marked = (inline: NonNullable<BNode["inline"]>): string => inline.map((n) => (n.marks ?? []).reduce((text, m) =>
  m.type === "link" ? `[${text}](${m.attrs?.href ?? ""})` : m.type === "bold" ? `**${text}**` : m.type === "italic" ? `*${text}*` : m.type === "strike" ? `~~${text}~~` : text, inlineNodeText(n, " ") || " ")).join("");
const LISTS = new Set(["bulletList", "orderedList"]);
/** Màu đang có ở từng ô của dòng ("{text #e53935 | -; bg #000000}"): AI đối chiếu bài thật, không dựa vào lời của lệnh cũ. */
function rowLook(row: BNode): string {
  const leaves = (b: BNode): BNode[] => b.inline ? [b] : (b.content ?? []).flatMap(leaves);
  const style = (b: BNode, key: string) => (b.attrs.style as { color?: Record<string, unknown> } | undefined)?.color?.[key];
  const cells = row.content ?? [];
  const show = (name: string, values: unknown[]) => {
    const list = values.map((v) => (typeof v === "string" && v ? v : "-"));
    return list.every((v) => v === "-") ? [] : [`${name} ${new Set(list).size === 1 ? list[0] : list.join(" | ")}`];
  };
  const text = cells.map((c) => {
    const seen = new Set(leaves(c).flatMap((b) => marksAt(b.inline).map((m) => m.color ?? style(b, "text") ?? style(c, "text"))));
    return seen.size > 1 ? "mixed" : [...seen][0] ?? style(c, "text");
  });
  const look = [...show("text", text), ...show("bg", cells.map((c) => style(c, "background")))];
  return look.length ? ` {${look.join("; ")}}` : "";
}

function valueText(v: unknown): string {
  if (v && typeof v === "object" && !Array.isArray(v)) {
    const o = v as Record<string, unknown>;
    if (Object.keys(o).every((k) => ["base", "tablet", "mobile"].includes(k)))
      return Object.entries(o).map(([d, x]) => (d === "base" ? valueText(x) : `${d}:${valueText(x)}`)).join(" ");
    return JSON.stringify(v);
  }
  return typeof v === "string" ? v : JSON.stringify(v);
}

function flatStyle(o: unknown, prefix = "", out: Array<[string, unknown]> = []): Array<[string, unknown]> {
  if (!o || typeof o !== "object" || Array.isArray(o)) return out;
  for (const [k, v] of Object.entries(o)) {
    const path = prefix ? `${prefix}.${k}` : k;
    const isDev = v && typeof v === "object" && !Array.isArray(v) && Object.keys(v).length > 0 && Object.keys(v).every((d) => ["base", "tablet", "mobile"].includes(d));
    if (v && typeof v === "object" && !Array.isArray(v) && !isDev && ["color", "border", "link", "hover", "background"].includes(k.split(".")[0])) flatStyle(v, path, out);
    else out.push([path, v]);
  }
  return out;
}

export function aiOutline(store: EditorStore, registry: BlockTypeRegistry, opts: OutlineOptions = {}): string {
  const lang = opts.lang ?? "vi";
  const role = (b: BNode) => registry.roleOf(b.type);
  const doc = store.getState().docs[store.activeDocId];
  const selected = new Set(opts.selection ?? []);
  const msg = fold(opts.message ?? "");
  const lines: string[] = [];
  const paragraphCount = (nodes: BNode[]): number => nodes.reduce((count, node) =>
    count + Number(role(node) === "paragraph") + paragraphCount(node.content ?? []), 0);
  const detail: BNode[] = [];
  // Cụm người dùng trích ('…', "…", “…”): khối có cụm đó nằm ngoài phần cắt ngắn vẫn hiện đoạn quanh cụm, để AI không tưởng là không có
  const quoted = [...(opts.message ?? "").matchAll(/['"“‘]([^'"”’]{2,80})['"”’]/g)].map((m) => m[1].trim().toLowerCase()).filter(Boolean);
  const shown = (text: string, n: number) => {
    const flat = text.replace(/\s+/g, " ").trim();
    if (flat.length <= n) return flat;
    const low = flat.toLowerCase();
    const at = quoted.map((x) => low.indexOf(x)).find((k) => k >= n - 20);
    if (at === undefined || at < 0) return cut(flat, n);
    const from = Math.max(0, at - 30);
    return `${flat.slice(0, Math.min(40, n)).trim()} … ${flat.slice(from, Math.min(flat.length, at + 90)).trim()}${at + 90 < flat.length ? "…" : ""}`;
  };
  const wantType = (b: BNode) => {
    const t = registry.get(b.type);
    const names = [b.type, t?.title ?? ""].map(fold).filter((x) => x.length > 2);
    // "khối 2 cột" = cả hàng cột, không phải từng cột con
    const manyCols = /\b(\d+|hai|ba|bon|nhieu) cot\b|\bcolumns\b/.test(msg);
    if (role(b) === "columns" && manyCols) return true;
    if (role(b) === "column" && manyCols) return false;
    // Khớp theo ranh giới từ: "thanh" không phải "ảnh", "cotton" không phải "cột"
    const said = (n: string) => new RegExp(`(^|[^a-z0-9])${n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^a-z0-9])`).test(msg);
    return names.some(said) || (b.type === "table" && /\bbang\b|\btable\b/.test(msg)) || (LISTS.has(b.type) && /danh sach|\blist\b|muc\b/.test(msg))
      || (role(b) === "buttons" && /\bnut\b|button/.test(msg)) || (role(b) === "image" && /\banh\b|hinh|image/.test(msg)) || (role(b) === "heading" && /tieu de|heading/.test(msg));
  };
  const typeCount = new Map<string, number>();
  const consider = (b: BNode, inSelection: boolean) => {
    if (detail.includes(b)) return;
    if (inSelection || selected.has(b.id) || msg.includes(fold(b.id))) { detail.unshift(b); return; }
    // Khối được gọi bằng chữ của nó ("nút Đặt bàn", "đoạn Hẹn gặp lại")
    const own = fold(kindOf(b.type) === "text" ? plain(b) : String(b.attrs.text ?? b.attrs.heading ?? b.attrs.title ?? "")).trim();
    if (own.length >= 4 && own.length <= 80 && msg.includes(own.slice(0, 40))) { detail.unshift(b); return; }
    // Khối chứa đúng cụm chữ người dùng trích
    if (kindOf(b.type) === "text" && quoted.some((x) => plain(b).toLowerCase().includes(x))) { detail.push(b); return; }
    if (wantType(b)) { const n = typeCount.get(b.type) ?? 0; if (n < 2) { typeCount.set(b.type, n + 1); detail.push(b); } }
  };
  const flags = (b: BNode) => {
    const f: string[] = [];
    if (store.modeOf(b.id) === "disabled") f.push("locked");
    else {
      if (!store.canRemove(b.id)) f.push("no remove");
      if (!store.canMove(b.id)) f.push("no move");
      if (store.isContentOnly(b.id)) f.push("text only");
    }
    const hide = (b.attrs.style as { hide?: string[] } | undefined)?.hide;
    if (hide?.length) f.push(`hidden on ${hide.join(",")}`);
    return f.length ? ` [${f.join("; ")}]` : "";
  };
  const walk = (list: BNode[], depth: number, inSel: boolean, parent?: BNode) => {
    for (const [index, b] of list.entries()) {
      const pad = "  ".repeat(depth);
      const sel = selected.has(b.id) ? "*" : "";
      const hasSel = (n: BNode): boolean => selected.has(n.id) || (n.content ?? []).some(hasSel);
      const containsSel = hasSel(b);
      if (b.type === "table") {
        const rows = b.content ?? [];
        const header = rows[0]?.content?.length && rows[0].content.every((c) => c.type === "tableHeader");
        lines.push(`${pad}${sel}${b.id} table (${rows.length} rows${header ? ", row 1 = header" : ""})${flags(b)}`);
        rows.slice(0, 40).forEach((r, n) => lines.push(`${pad}  ${n + 1}: ${(r.content ?? []).map((c) => cut(plain(c), 40) + (Number(c.attrs.colspan) > 1 ? `{spans ${c.attrs.colspan} cols}` : "") + (Number(c.attrs.rowspan) > 1 ? `{spans ${c.attrs.rowspan} rows}` : "")).join(" | ")}${rowLook(r)}`));
        if (rows.length > 40) lines.push(`${pad}  … ${rows.length - 40} more rows`);
        consider(b, containsSel);
        continue;
      }
      if (LISTS.has(b.type)) {
        lines.push(`${pad}${sel}${b.id} ${b.type}${flags(b)}`);
        const items = (it: BNode[], prefix: string, d: number) => it.forEach((x, n) => {
          const num = `${prefix}${n + 1}`;
          lines.push(`${pad}${"  ".repeat(d)}${num}. ${cut(plain({ ...x, content: (x.content ?? []).filter((c) => !LISTS.has(c.type)) }), 80)}`);
          const sub = (x.content ?? []).find((c) => LISTS.has(c.type));
          if (sub) items(sub.content ?? [], `${num}.`, d + 1);
        });
        items(b.content ?? [], "", 1);
        consider(b, containsSel);
        continue;
      }
      if (b.type === "iconList") {
        lines.push(`${pad}${sel}${b.id} iconList${flags(b)}`);
        (Array.isArray(b.attrs.items) ? b.attrs.items as Array<{ text?: string }> : []).forEach((x, n) => lines.push(`${pad}  ${n + 1}. ${cut(String(x.text ?? ""), 80)}`));
        consider(b, containsSel);
        continue;
      }
      const t = registry.get(b.type);
      const siblings = parent && role(parent) === "columns" && role(b) === "column" ? parent.content?.length ?? 0 : 0;
      const side = siblings < 2 ? "" : index === 0 ? (lang === "en" ? "left" : "trái")
        : index === siblings - 1 ? (lang === "en" ? "right" : "phải")
        : siblings % 2 && index === Math.floor(siblings / 2) ? (lang === "en" ? "middle" : "giữa") : "";
      const extra = role(b) === "heading" ? `(h${b.attrs.level ?? 2})` : siblings
        ? lang === "en" ? ` (${side ? side + " column" : "column " + (index + 1)} of row ${parent!.id})`
          : ` (${side ? "cột " + side : "cột " + (index + 1)} của hàng ${parent!.id})`
        : "";
      let text = "";
      if (kindOf(b.type) === "text") text = ` ${q(shown(plain(b), selected.has(b.id) ? 300 : 90))}`;
      else if (role(b) === "button") text = ` ${q(cut(String(b.attrs.text ?? ""), 60))}${b.attrs.href ? ` → ${b.attrs.href}` : ""}`;
      else if (role(b) === "image") text = ` ${String(b.attrs.src ?? "").split("/").pop() ?? ""}${b.attrs.alt ? ` alt=${q(cut(String(b.attrs.alt), 60))}` : ""}`;
      else if (kindOf(b.type) === "atom" && !t) text = " (plugin block)";
      else if (kindOf(b.type) === "atom") { const s = [mainTextKey(registry, b.type), "title", "text", "heading", "label", "summary"].map((k) => k && b.attrs[k]).find((v) => typeof v === "string" && v); if (s) text = ` ${q(cut(String(s), 60))}`; }
      else if (b.type === "details" && b.attrs.summary) text = ` ${q(cut(String(b.attrs.summary), 60))}`;
      // Khối màu / ảnh nền không có gì bên trong là hình trang trí: nói rõ, không thì AI tưởng ô trống mà điền chữ vào
      else if (b.type === "group" && !b.content?.length) {
        const style = b.attrs.style as any;
        if (style?.background?.image) text = " (a picture; no text goes here)";
        else if (style?.color?.background || style?.gradient) text = " (decorative shape; no text goes here)";
      }
      lines.push(`${pad}${sel}${b.id} ${b.type}${extra}${text}${flags(b)}`);
      consider(b, false);
      if (b.content?.length && kindOf(b.type) === "container") walk(b.content, depth + 1, inSel || selected.has(b.id), b);
    }
  };
  walk(doc?.blocks ?? [], 0, false);

  const batchHint = `block.set: all:"paragraph" targets ${paragraphCount(doc?.blocks ?? [])} paragraphs in document order. Use range:{from,to,type?} (inclusive) or ids:[…] for a subset. Use ramp:{from,to,step?}, values:[…] or cycle:[…] for differing values.`;
  // Lệnh làm một lần thay cho nhiều lệnh nhỏ (AI đọc từ dàn bài, không phải đoán)
  const commandHint = [
    'table.paint {table, by:"cell"|"row"|"column", background:"auto"|colour|[colours], color?, rows?, columns?}',
    "table.row_height {table, row, height?px}", "table.fill_empty {table, cells:[{row, column, text}]} (only empty cells)",
    "table.insert {table, row?, column?, type, items?|attrs?} (into a cell; default first empty cell)",
    "table.merge {table, columns:[2,3]} merges in every row; table.split {table} splits all",
    "block.insert/block.wrap children: recursive {type,attrs?,text?,children?}; wrap uses {id} leaves. block.insert/block.move inside with at:start/end or before/after. insert/wrap as:name; columns widths:[2,1]",
    "block.insert_all {after?} one of every block type with sample content",
    'change.undo {scope:"turn"|"block"|"session", id?} restores exactly (block = before its last AI edit; session = entire article since this chat began, only if requested)',
    "list.set_item {list, item, icon?, color?, textColor?} converts flat lists when setting an icon",
    'list.paint {list, colors:"auto"|[colours]} gives each item a distinct readable text color',
    "Use motion.loop / motion.in for the whole block. Icon effects require an icon.",
    'block.transform {id, to:"heading"} targets the sole text child of a wrapper and returns its id',
    "gradients: control textGradient / gradient, value e.g. \"red blue\" or linear-gradient(...); lengths accept cm/mm/pt",
  ].join("; ");
  const out: string[] = [batchHint, `COMMANDS: ${commandHint}`, "OUTLINE (id type \"text\"; * = selected):", ...lines];
  const picked = detail.slice(0, opts.maxDetail ?? 4);
  for (const b of picked) {
    const t = registry.get(b.type);
    const controls = aiControls(registry, b.type, lang).filter((c) => c.target === "attr");
    const set: string[] = [];
    for (const [k, v] of Object.entries(aiSafeAttrs(registry, b.type, b.attrs))) {
      if (["style", "bindings", "metadata", "items", "text", "lock", "templateLock"].includes(k) || v === undefined || v === "") continue;
      const spec = t?.attributes?.[k];
      if (spec && JSON.stringify(spec.default) === JSON.stringify(v)) continue;
      const c = controls.find((x) => x.key === k);
      set.push(`${c?.label ?? k}=${cut(valueText(v), 60)}`);
    }
    for (const [k, v] of flatStyle(b.attrs.style)) set.push(`${k}=${cut(valueText(v), 60)}`);
    out.push(`DETAIL ${b.id} (${t?.title ?? b.type}):`);
    // Dòng dàn bài cắt chữ dài và không nói chỗ nào có link / định dạng: khối đang nhắm tới thì cho thấy đủ
    if (b.inline?.some((n) => n.marks?.length) || plain(b).length > 60) out.push(`  full text: ${q(cut(marked(b.inline ?? []), 1200))}`);
    const looks = (b.inline ?? []).flatMap((n) => {
      const look = Object.assign({}, ...(n.marks ?? []).map((m) => (m.type === "textStyle" ? m.attrs : m.type === "highlight" ? { highlight: m.attrs?.color } : {}))) as Record<string, unknown>;
      const said = Object.entries(look).filter(([, v]) => v).map(([k, v]) => `${k}=${v}`);
      return n.type === "text" && said.length ? [`${q(cut(n.text ?? "", 60))} ${said.join(" ")}`] : [];
    });
    if (looks.length) out.push(`  words with their own look: ${looks.slice(0, 12).join("; ")}`);
    out.push(`  set now: ${set.length ? set.join("; ") : "(defaults)"}`);
    const parts = new Map<string, string[]>();
    for (const c of aiControls(registry, b.type, lang)) if (c.target === "part" && !c.state) parts.set(c.part!, [...(parts.get(c.part!) ?? []), c.path!]);
    if (parts.size) out.push(`  named parts (control = parts.<part>.<field>, add hover. before the field for hover): ${[...parts].map(([name, paths]) => paths.map((x) => `parts.${name}.${x}`).join(" ")).join("; ")}`);
    if (controls.length)
      out.push(`  own controls (label=key:kind, *=per device): ${controls.map((c) => `${c.label}${c.state === "hover" ? " (hover)" : ""}=${c.key}:${c.kind}${c.kind === "enum" && c.options ? `[${c.options.slice(0, 12).join("|")}]` : ""}${c.perDevice ? "*" : ""}`).join("; ")}`);
    out.push(`  ${t?.supports?.style === false ? "no common style fields" : "common style fields: yes"}`);    const actions = blockActionsFor([b.type]);
    if (actions.length) out.push(`  menu actions (block.action): ${actions.map((a) => `${a.label}=${a.id}`).join("; ")}`);
  }
  // Hành động plugin trong menu khối (registerBlockAction): AI chạy bằng block.action như người bấm menu
  const types = new Set<string>();
  const seen = (l: BNode[]) => l.forEach((b) => { types.add(b.type); if (b.content) seen(b.content); });
  seen(doc?.blocks ?? []);
  const motion = pluginAnimations();
  if (motion.length) out.push(`MORE ENTRANCE EFFECTS (motion.in): ${motion.slice(0, 40).map((x) => `${x.label}=${x.id}`).join(", ")}`);
  const actions = [...types].flatMap((type) => blockActionsFor([type]).map((a) => ({ a, type })));
  const byId = new Map<string, { label: string; types: string[] }>();
  for (const { a, type } of actions) { const e = byId.get(a.id) ?? { label: a.label, types: [] }; e.types.push(type); byId.set(a.id, e); }
  if (byId.size) out.push(`MENU ACTIONS (block.action; label=action for block types): ${[...byId].map(([id, e]) => `${e.label}=${id} (${e.types.join(", ")})`).join("; ")}`);
  // Gọn: khoá tự nói nghĩa; ô cùng nhóm gộp "nhóm.{a,b}" (nhãn tiếng Việt vẫn gọi được, xem core.editor-blocks)
  const families = new Map<string, string[]>();
  for (const f of aiStyleFields(lang)) {
    const cut = f.key.lastIndexOf(".");
    const family = cut < 0 ? "" : f.key.slice(0, cut);
    families.set(family, [...(families.get(family) ?? []), `${f.key.slice(cut + 1)}${f.perDevice ? "*" : ""}${f.hover ? "^" : ""}`]);
  }
  out.push(`COMMON STYLE FIELDS (control keys, *=per device, ^=hover): ${[...families].map(([family, keys]) => (!family ? keys.join(", ") : `${family}.{${keys.join(",")}}`)).join(", ")}`);
  let text = out.join("\n");
  const max = opts.maxChars ?? 24_000;
  if (text.length > max) text = text.slice(0, max) + "\n… (outline cut; read more blocks with core.editor-blocks)";
  return text;
}

import { FORM_FIELD_NAME, coreControlsFor, isSafeUrl, normalizeParts, normalizeStyle, partsFor, scopeCustomCss, withDevice, type RichNode } from "@ecomcx/ecomweb-content";
import { blockControls } from "../../shared/panel-store";
import { fieldNameFrom } from "../core/field-name";
import { changedKeys, commitAttrs, projectAttrs } from "../ui/one-home";
import type { BlockAttrSpec } from "@ecomcx/ecomweb-content";
import { cloneBlock, inlineText, kindOf, makeBlock, type BNode } from "../core/model";
import { findBlock, flatten, insertBlocks, mapBlock, moveBlocks, removeBlocks, topLevelOrdered } from "../core/ops";
import { canContain, leavesItem, ruleOf } from "../core/structure";
import type { EditorStore } from "../core/store";
import { styleLayouts, type BlockTypeRegistry } from "../core/registry";
import { RESPONSIVE, pathGet, pathSet } from "../ui/device-style";
import { bindingSources, CORE_BINDABLE } from "../core/bindings";
import { AI_COMMAND_NAMES, attrNames, blockSetTargets, colorAttrPath, commandHandlers, commandTargets, resolveCommandRefs, validCommandAlias, readInline, textOfBlock } from "./commands";
import { normalizeValue } from "./values";
import { aiControls, findControl, panelAttrs, showsAtOnce } from "./controls";
import { overwritten, whatChanged, type RanCommand } from "./overwritten";
import { showOnPage } from "./view";
import { coveredBy, layoutSignature, visibleSignature } from "./effective";
import { CSS_PROPS } from "./fields";
import { renderedSignature, settled, forceOverTheme, themeOverride } from "../canvas/rendered";
import { aiHistory, revertBlock, revertEdit, revertTurn, snapshot, type AiEdit } from "./history";

/** Điều khiển nằm ở tab Kiểu dáng: chữ, màu, nền, viền (+ hover); còn lại (khoảng cách, bố cục, biến đổi, dính, chuyển động, ẩn hiện…) ở tab Nâng cao. Theo khoá đầu tiên. */
const STYLE_TAB_HEADS = new Set(["fontFamily", "fontSize", "lineHeight", "letterSpacing", "fontWeight", "fontStyle", "textDecoration", "textTransform", "textAlign", "textShadow", "writingMode", "textGradient", "textIconColor", "textIconSize", "textIconGap", "textStrokeWidth", "textStrokeColor", "textBlend", "color", "link", "gradient", "background", "border", "radius", "shadow", "hover"]);
export const styleTabOf = (keys: string[]): "style" | "advanced" => (STYLE_TAB_HEADS.has((keys[0] ?? "").split(".")[0]) ? "style" : "advanced");

/** Giá trị px vừa đặt trùng cái trang đang hiện sẵn (vd đoạn văn vốn cách nhau 16px): đã đúng ý, không phải bị đè. */
function alreadyShows(blockEl: ((id: string) => HTMLElement | null) | undefined, op: Record<string, unknown>, ids: string[]): boolean {
  const prop = ({ margin: "margin", padding: "padding", fontSize: "font-size" } as Record<string, string>)[String(op.control)];
  if (op.op !== "block.set" || !prop || !blockEl || !ids.length || op.state) return false;
  const sides = isObj(op.value) ? Object.entries(op.value).map(([side, v]) => [`${prop}-${side}`, v]) : [[prop, op.value]];
  return sides.length > 0 && sides.every(([, v]) => /^\d+(\.\d+)?px$/.test(String(v))) && ids.every((id) => {
    const el = blockEl(id), css = el?.ownerDocument.defaultView?.getComputedStyle(el);
    return !!css && sides.every(([name, v]) => css.getPropertyValue(String(name)) === String(v));
  });
}

/**
 * Bộ chạy thao tác khối do AI đề xuất (plan 72). Mỗi op đi đúng đường người dùng đi: ops.ts + store.commit, kiểm theo registry
 * (cha / con, thuộc tính, supports, khoá). Op sai → bỏ + báo, op khác vẫn chạy. Cả đợt = MỘT bước hoàn tác.
 */
export interface AiBlockSpec { type: string; attrs?: Record<string, unknown>; text?: string; children?: AiTreeSpec[]; ref?: never }
export type AiTreeSpec = AiBlockSpec | { ref: string; type?: never; children?: never; attrs?: never; text?: never };
type Base = { label?: string };
export type AiOp = Base & (
  | { op: "insert"; parent?: string | null; index?: number; block: AiBlockSpec }
  | { op: "move"; ids: string[]; parent?: string | null; index: number }
  | { op: "remove"; ids: string[] }
  | { op: "set"; id: string; attrs: Record<string, unknown> }
  | { op: "style"; id: string; device?: "base" | "desktop" | "tablet" | "mobile"; state?: "normal" | "hover"; parts: Record<string, unknown> }
  | { op: "text"; id: string; markdown: string }
  | { op: "wrap"; ids: string[]; block: "columns" | "group"; attrs?: Record<string, unknown> }
  | { op: "duplicate"; id: string }
  | { op: "transform"; id: string; to: string }
  | { op: "variation"; id: string; name: string }
  | { op: "blockStyle"; id: string; name: string }
  | { op: "layout"; id: string; name: string }
  | { op: "bind"; id: string; attr: string; source: string; args?: Record<string, string | number | boolean> }
);
export const AI_OP_NAMES = ["insert", "move", "remove", "set", "style", "text", "wrap", "duplicate", "transform", "variation", "blockStyle", "layout", "bind", ...AI_COMMAND_NAMES] as const;
export const AI_MAX_OPS = 30;
/** Thuộc tính chung mọi khối (không cần khai trong attributes). */
const COMMON_ATTRS = ["anchor", "className", "blockStyle", "align", "customName"];

export type AiChangeKind = "insert" | "move" | "attrs" | "remove";
export interface AiChange {
  key: string;
  kind: AiChangeKind;
  /** Khối bị đổi (khối xoá: khối cũ). */
  blockId: string;
  docId: string;
  label: string;
  opIndex: number;
  /** Bản chụp khối trước khi đổi (attrs / xoá). */
  before?: BNode;
  /** Vị trí gốc (di chuyển / xoá). */
  from?: { parentId: string | null; index: number; prevId: string | null; nextId: string | null };
  /** Khối cũ được đưa vào vỏ vừa chèn, cần trả lại khi bỏ vỏ. */
  wrapped?: Array<{ id: string; from: NonNullable<AiChange["from"]> }>;
  /** Tên các thuộc tính đổi (để mở đúng ô / tab). */
  keys: string[];
  status: "pending" | "kept" | "discarded";
  /** Lần chạy (mỗi lần gọi runAiOps của phiên) đã tạo thay đổi này — "change.undo" trả lại đúng lần trước. */
  run?: number;
  /** Tin nhắn gần nhất chạm vào chỗ này (lọc "Lần vừa rồi"). */
  turn?: string;
}

export interface AiStepEvent { index: number; total: number; label: string; status: "doing" | "done" | "skipped" | "paused"; reason?: string }
/** Kết quả thật của từng op / lệnh (trả lại cho AI trong cùng vòng). */
export interface AiOpResult { index: number; ok: boolean; /** Mã lý do khi không được: no_change, covered, unsupported_field, invalid_value, nothing_to_undo, failed. */ code?: string; reason?: string; note?: string; warnings?: string[]; ids?: string[]; appliedCount?: number; /** Bài có đổi nhìn thấy được không. */ changed: boolean; createdIds?: string[]; columnCount?: number }
export interface AiRunResult { applied: number; skipped: Array<{ index: number; label: string; reason: string }>; changes: AiChange[]; aborted: boolean; warnings: string[]; results?: AiOpResult[] }
export interface AiRunOptions { onStep?(e: AiStepEvent): void; signal?: AbortSignal; fx?: AiFx | false; /** Mã cuộc chat: đổi mã → mốc "về ban đầu" mới. */ conversation?: string; /** Một tin nhắn có thể chia thành nhiều đợt lệnh. */ revision?: string }
export interface AiRunContext { store: EditorStore; registry: BlockTypeRegistry; labels?: Record<string, any>; ui?: any; /** Hình ảnh thật của các khối khi khung soạn nằm ở nơi khác (bộ chấm chạy ngoài trình duyệt); mặc định đọc từ `ui`. */ picture?(ids: string[]): Promise<string>; /** Màu của website (tên → mã) cho "màu thương hiệu". */ colors?: Record<string, string>; /** Lưu khối thành mẫu (như menu khối → Tạo mẫu: mở hộp đặt tên của ứng dụng). */ createPattern?: (blocks: BNode[]) => Promise<{ ref: number; synced: boolean } | null> }

/** Kết quả áp một op (cho hiệu ứng). */
export interface AiApplied {
  ids: string[];
  partialReason?: string;
  previousId?: string;
  columnCount?: number;
  kind: AiChangeKind;
  /** Khối chữ vừa chèn / sửa: chữ đầy đủ để chạy chữ. */
  typeText?: boolean;
  keys?: string[];
  tab?: "settings" | "style" | "advanced";
  before?: Record<string, unknown>;
  after?: Record<string, unknown>;
  /** Khối đã xoá: rect cần để vẽ vạch. */
  removed?: BNode[];
  parentId?: string | null;
  index?: number;
  warnings?: string[];
  /** Tóm tắt kết quả cho AI (vd "dòng 5: Trà gừng | 35.000 ₫"). */
  note?: string;
}
/** Hiệu ứng bao quanh từng op. `apply` chỉ gọi một lần; trả null = op bị bỏ. */
export interface AiFx {
  begin?(total: number, session?: AiSession, signal?: AbortSignal): void;
  perform(op: AiOp, index: number, total: number, apply: () => AiApplied | null, ctx: { store: EditorStore }): Promise<AiApplied | null>;
  /** Cổng tạm dừng: chờ người dùng chọn tiếp / dừng. */
  gate?(): Promise<"go" | "stop">;
  /** Chat nhận tin tạm dừng / chạy tiếp (pill "AI tạm dừng"). */
  onPausedChange?: ((paused: boolean) => void) | null;
  /** Khối người vừa sửa (bỏ op nhắm tới). */
  touched?(): ReadonlySet<string>;
  end?(): void;
}

/** Danh sách khối người dùng vừa sửa trong lúc AI chạy. */
export class AiSession {
  changes: AiChange[] = [];
  private listeners = new Set<() => void>();
  mark = 0;
  /** Số lần chạy lệnh AI trong phiên (đánh dấu thay đổi theo lần). */
  runs = 0;
  /** Tin nhắn đang / vừa chạy. */
  turn = "";
  skipped: AiRunResult["skipped"] = [];
  /** Khối / ô đã có chữ lúc tin nhắn bắt đầu: lệnh "chỉ điền chỗ trống" không được ghi vào (chữ mẫu AI vừa điền trong chính tin đó thì được sửa tiếp). */
  filled: { revision?: string; ids: Set<string> } = { ids: new Set() };
  /** Khôi phục một thay đổi (vạch "Đã xoá · Khôi phục"); duyệt gán. */
  restore?: (ch: AiChange) => void;
  subscribe = (l: () => void) => { this.listeners.add(l); return () => { this.listeners.delete(l); }; };
  emit() { this.version++; this.listeners.forEach((l) => l()); }
  version = 0;
  /** Khối do AI tạo trong phiên này (không có trong bài lúc đầu). */
  readonly born = new Set<string>();
  get pending() { return this.changes.filter((c) => c.status === "pending"); }
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** Kiểm một giá trị theo lược đồ thuộc tính; trả [giá trị chuẩn] hoặc chuỗi lỗi. */
export function checkAttr(spec: BlockAttrSpec, v: unknown): { value: unknown } | { error: string } {
  if (v === null || v === undefined || v === "") return { value: undefined };
  switch (spec.type) {
    case "boolean": { if (typeof v === "boolean") return { value: v }; if (v === "true" || v === "false") return { value: v === "true" }; return { error: "cần true/false" }; }
    case "number": case "integer": {
      const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
      if (!Number.isFinite(n)) return { error: "cần là số" };
      let x = spec.type === "integer" ? Math.round(n) : n;
      if (spec.min != null) x = Math.max(spec.min, x);
      if (spec.max != null) x = Math.min(spec.max, x);
      if (spec.enum && !spec.enum.includes(x)) return { error: "ngoài danh sách cho phép" };
      return { value: x };
    }
    case "url": if (typeof v !== "string" || (v && !isSafeUrl(v))) return { error: "địa chỉ không an toàn" }; return { value: v };
    case "json": return { value: v };
    default: {
      if (typeof v !== "string" && typeof v !== "number") return { error: "cần là chữ" };
      const s = String(v);
      if (spec.enum && !spec.enum.includes(s)) return { error: `chỉ nhận: ${spec.enum.join(", ")}` };
      if (spec.pattern) { try { if (!new RegExp(spec.pattern).test(s)) return { error: "không đúng định dạng" }; } catch { /* mẫu hỏng: bỏ qua */ } }
      return { value: s };
    }
  }
}

export function createRunner(ctx: AiRunContext, session = new AiSession()) {
  const { store, registry } = ctx;
  const inlineOf = (md: string): RichNode[] => readInline(registry, md.replace(/\s*\n+\s*/g, " ").trim(), (reason, code) => err(reason, code));
  let seq = 0;
  const err = (reason: string, code?: string): never => { throw Object.assign(new Error(reason), code ? { code } : {}); };

  const docOf = (id: string) => { const loc = store.locate(id); return loc ?? err("không tìm thấy khối"); };
  const editable = (id: string, structural: boolean) => {
    const loc = docOf(id);
    if (store.modeOf(id) === "disabled") err("khối không sửa được");
    if (structural && store.isContentOnly(id)) err("khối chỉ cho sửa chữ");
    return loc;
  };
  const commit = (docId: string, blocks: BNode[], structural = true) => store.commit(docId, blocks, { structural: structural ? undefined : false, select: undefined });

  /** Khối bao ngoài do AI vừa chèn, chưa duyệt. */
  const newHost = (id?: string | null): AiChange | undefined => {
    for (let at = id; at; at = store.locate(at)?.parent?.id) { const hit = session.changes.find((x) => x.kind === "insert" && session.born.has(at!) && x.blockId === at && x.status === "pending"); if (hit) return hit; }
  };
  const record = (c: Omit<AiChange, "key" | "status" | "keys"> & { keys?: string[] }, opIndex: number) => {
    const key = `${c.kind}:${c.blockId}`;
    // Sửa / thêm / xoá bên trong khối AI vừa dựng còn chờ duyệt: vẫn là một "khối mới", không tách thành từng dòng
    const inNew = !c.wrapped && (c.kind === "insert" || (c.kind !== "move" && session.born.has(c.blockId))) && newHost(c.kind === "remove" ? c.from?.parentId : store.locate(c.blockId)?.parent?.id);
    if (inNew) { inNew.turn = session.turn; return null; }
    const hit = session.changes.find((x) => x.key === key && x.status === "pending");
    if (hit) { hit.keys = [...new Set([...hit.keys, ...(c.keys ?? [])])]; hit.label = c.label || hit.label; hit.turn = session.turn; return hit; }
    const ch: AiChange = { ...c, key, keys: c.keys ?? [], status: "pending", opIndex, run: session.runs, turn: session.turn };
    // Khối do AI vừa chèn rồi sửa tiếp: vẫn là "thêm", không thêm dấu "thuộc tính"
    const born = c.kind === "attrs" && session.changes.find((x) => x.kind === "insert" && x.blockId === c.blockId && x.status === "pending");
    if (born) { born.turn = session.turn; return null; }
    session.changes.push(ch);
    return ch;
  };

  const typeOf = (b: BNode) => registry.get(b.type);
  const attrSpecs = (b: BNode) => registry.get(b.type)?.attributes;

  const acceptsChild = (parent: string | null, type: string): boolean => {
    if (!canContain(parent, type) || leavesItem(parent, type) || (parent && kindOf(parent) !== "container")) return false;
    if (!parent || ruleOf(parent)?.allowedChildren) return true;
    // A single registered, hidden core child dedicated to this container defines its item slots.
    const dedicated = registry.all().filter((candidate) => candidate.source !== "plugin"
      && candidate.structure?.parents?.length === 1 && candidate.structure.parents[0] === parent);
    return dedicated.length !== 1 || !dedicated[0].hidden || dedicated[0].name === type;
  };

  /** Hai ô trùng tên trong một biểu mẫu thì chỉ một ô được gửi đi: ô sau lấy tên khác. */
  const distinctFields = (form: BNode): BNode => {
    const taken: string[] = [];
    const walk = (b: BNode): BNode => {
      if (b.type === "formField") {
        const own = typeof b.attrs.name === "string" ? b.attrs.name : "", name = own && !taken.includes(own) ? own : fieldNameFrom(own || String(b.attrs.label ?? ""), taken);
        taken.push(name);
        return name === own ? b : { ...b, attrs: { ...b.attrs, name } };
      }
      return b.content?.length ? { ...b, content: b.content.map(walk) } : b;
    };
    return walk(form);
  };

  /** Dựng khối từ mô tả (đệ quy), kiểm cha / con + thuộc tính. */
  const build = (spec: AiTreeSpec, parentType: string | null, warnings: string[], existing?: (id: string) => BNode, path = spec?.type ?? "block"): BNode => {
    const accepts = (type: string) => acceptsChild(parentType, type);
    if (spec?.ref !== undefined) {
      if (!existing) return err(`${path}: không dùng được tham chiếu khối`);
      const node = existing(spec.ref);
      if (!accepts(node.type)) err(`${path}: ${node.type} không đặt được trong ${parentType ?? "trang"}`);
      return node;
    }
    if (!isObj(spec) || typeof spec.type !== "string") err("thiếu loại khối");
    const t = registry.get(spec.type);
    if (!t) err(`khối "${spec.type}" không có`);
    if (!accepts(spec.type)) err(`${path}: khối "${spec.type}" không đặt được trong "${parentType ?? "trang"}"`);
    for (const key of Object.keys(spec)) if (!["type", "attrs", "text", "children"].includes(key)) warnings.push(`${path}.${key}: trường không dùng được`);
    const localWarnings: string[] = [];
    const attrs = cleanAttrs(spec.type, spec.attrs ?? {}, localWarnings);
    warnings.push(...localWarnings.map((warning) => path === spec.type ? warning : `${path}: ${warning}`));
    let node = registry.create(spec.type, attrs);
    node = { ...node, attrs: { ...node.attrs, ...attrs, ...(isObj(attrs.style) && isObj(node.attrs.style) ? { style: { ...node.attrs.style, ...attrs.style } } : {}) } };
    const kind = kindOf(spec.type);
    if (kind === "text" && typeof spec.text === "string") node = { ...node, inline: inlineOf(spec.text) };
    if (spec.text !== undefined && (kind !== "text" || typeof spec.text !== "string")) err(`${path}.text: khối này không nhận chữ trực tiếp`);
    if (spec.children !== undefined) {
      if (!Array.isArray(spec.children) || kind !== "container") err(`${path}.children: cần danh sách khối con của khối chứa`);
      node = { ...node, content: spec.children.map((c, i) => build(c, spec.type, warnings, existing, `${path}.children[${i}]`)) };
    }
    if (spec.type === "form") node = distinctFields(node);
    return node;
  };

  /** Viền / bo góc / đệm / bóng… viết gộp trong attrs khi dựng khối: đưa về đúng ô Kiểu dáng, cùng cách đọc giá trị với block.set. */
  const styleAttr = (type: string, k: string, v: unknown, out: Record<string, unknown>, priorStyle: unknown): boolean => {
    if (registry.get(type)?.supports?.style === false) return false;
    const controls = aiControls(registry, type, ctx.labels?.lang);
    const found = findControl(controls, k);
    const ctl = controls.find((c) => c.target === "style" && c.path === k && !c.state) ?? ("error" in found ? undefined : found);
    if (ctl?.target === "style" && ctl.path) {
      const one = normalizeValue(ctl, v, ctx.colors);
      if (!("error" in one)) { out.style = pathSet(out.style ?? priorStyle, ctl.path, one.value); return true; }
    }
    if (!isObj(v) || !Object.keys(v).length) return false;
    const draft = { ...out };
    if (!Object.entries(v).every(([field, x]) => styleAttr(type, `${k}.${field}`, x, draft, priorStyle))) return false;
    out.style = draft.style;
    return true;
  };

  /** Lọc thuộc tính theo lược đồ của loại khối; khoá sai bỏ + cảnh báo. */
  const cleanAttrs = (type: string, input: Record<string, unknown>, warnings: string[], priorStyle?: unknown) => {
    const added = panelAttrs(type, registry);
    const specs = { ...added, ...registry.get(type)?.attributes } as Record<string, BlockAttrSpec>;
    const out: Record<string, unknown> = {};
    if (!isObj(input)) return out;
    for (const [k, given] of Object.entries(input)) {
      // Tên ô sai dạng ("ho-ten") thì website bỏ cả ô: đổi về dạng hợp lệ, điều kiện hiện ô đổi theo
      const v = type === "formField" && typeof given === "string" && given && (k === "name" || k === "showIf")
        ? given.replace(/^[^=!]+/, (name) => FORM_FIELD_NAME.test(name) ? name : fieldNameFrom(name)) : given;
      // Kiểu dáng viết gộp ({padding, layout, color…}): từng nhóm được làm sạch; nhóm không đọc được thì thử như ô rời rồi mới báo
      if (k === "style" && isObj(v) && registry.get(type)?.supports?.style !== false) {
        const clean = normalizeStyle(v as never) as Record<string, unknown> | undefined;
        for (const [group, value] of Object.entries(v)) {
          if (clean?.[group] !== undefined) out.style = { ...(isObj(out.style) ? out.style : isObj(priorStyle) ? priorStyle : {}), [group]: clean[group] };
          else if (!styleAttr(type, group, value, out, priorStyle)) warnings.push(`${type}.style.${group}: giá trị không hợp lệ`);
        }
        continue;
      }
      // Kiểu của từng phần trong khối (hộp, nút, tiêu đề…): chỉ nhận ở khối có khai phần, qua cùng bộ lọc với bảng phải
      if (k === "parts" && partsFor(blockControls(), type).length) {
        const parts = normalizeParts(v);
        if (parts && Object.keys(parts).length) out.parts = parts; else warnings.push(`${type}.parts: giá trị không hợp lệ`);
        continue;
      }
      if (k === "style" || k === "bindings" || k === "lock" || k === "templateLock") { warnings.push(`${type}.${k}: dùng op riêng`); continue; }
      const spec = specs?.[k];
      if (!spec) {
        const path = colorAttrPath(type, k, registry);
        if (path) {
          const grouped = isObj(v) && (k === "color" || k === "background");
          const colors = grouped ? Object.entries(v) : [[path, v] as const];
          for (const [field, value] of colors) {
            const target = !grouped ? path : k === "background" && field === "color" ? "color.background"
              : k === "color" && (field === "text" || field === "background") ? "color." + field : undefined;
            if (!target) {
              warnings.push(type + "." + k + "." + field + ": thuộc tính không có");
              continue;
            }
            const result = normalizeValue({ key: target, label: k, kind: "color", tab: "style", target: "style" }, value, ctx.colors);
            if ("error" in result) warnings.push(type + "." + target + ": " + result.error);
            else out.style = pathSet(out.style ?? priorStyle, target, result.value);
          }
          continue;
        }
        if (COMMON_ATTRS.includes(k) && (typeof v === "string" || v === null)) { out[k] = v || undefined; continue; }
        if (styleAttr(type, k, v, out, priorStyle)) continue;
        warnings.push(`${type}.${k}: thuộc tính không có; khối nhận: ${attrNames(registry, type)}`); continue;
      }
      // Ô theo khổ của khối (resp): { base, tablet, mobile } — mỗi khổ kiểm như giá trị thường
      if (isObj(v) && (coreControlsFor(type)[k]?.responsive || added[k]?.responsive) && Object.keys(v).length > 0 && Object.keys(v).every((d) => d === "base" || d === "tablet" || d === "mobile")) {
        const perDevice: Record<string, unknown> = {};
        let bad = "";
        for (const [d, x] of Object.entries(v)) {
          const one = checkAttr(spec, x);
          if ("error" in one) { bad = `${d}: ${one.error}`; break; }
          if (one.value !== undefined) perDevice[d] = one.value;
        }
        if (bad) { warnings.push(`${type}.${k}: ${bad}`); continue; }
        out[k] = Object.keys(perDevice).length === 1 && "base" in perDevice ? perDevice.base : perDevice;
        continue;
      }
      const r = checkAttr(spec, v);
      if ("error" in r) { if (!styleAttr(type, k, v, out, priorStyle)) warnings.push(`${type}.${k}: ${r.error}`); continue; }
      out[k] = r.value;
      // Số vượt giới hạn được kéo về mức gần nhất: phải nói ra, không thì AI báo là đã đặt đúng số người dùng bảo
      if (typeof r.value === "number" && Math.abs(Number(v) - r.value) >= 1) warnings.push(`${type}.${k}: ${v} ngoài giới hạn ${spec.min ?? "…"}–${spec.max ?? "…"}, đã đặt ${r.value}`);
    }
    return out;
  };

  const siblingsInfo = (id: string) => {
    const loc = docOf(id);
    const list = loc.parent ? loc.parent.content! : store.getState().docs[loc.docId].blocks;
    return { parentId: loc.parent?.id ?? null, index: loc.index, prevId: list[loc.index - 1]?.id ?? null, nextId: list[loc.index + 1]?.id ?? null };
  };

  const tabOf = (keys: string[]): "settings" | "style" | "advanced" =>
    keys.every((k) => ["anchor", "className"].includes(k)) ? "advanced" : "settings";

  const setBlockAttrs = (id: string, patch: Record<string, unknown>) => {
    const loc = editable(id, true);
    const next = { ...loc.block.attrs };
    for (const [k, v] of Object.entries(patch)) { if (v === undefined) delete next[k]; else next[k] = v; }
    commit(loc.docId, mapBlock(store.getState().docs[loc.docId].blocks, id, (b) => ({ ...b, attrs: next })), false);
  };

  const attrsChange = (id: string, before: BNode, keys: string[], label: string, opIndex: number) => {
    const loc = docOf(id);
    record({ kind: "attrs", blockId: id, docId: loc.docId, label, opIndex, before, keys }, opIndex);
  };

  const needBlock = (id: unknown): BNode => (typeof id === "string" ? docOf(id).block : err("thiếu id khối"));

  const insert = (o: any, i: number, label: string, pattern?: BNode[]): AiApplied => {
    const warnings: string[] = [];
    const parentId: string | null = o.parent ?? null;
    let docId = store.activeDocId;
    let parentType: string | null = null;
    if (parentId) {
      const p = docOf(parentId); docId = p.docId; parentType = p.block.type;
      if (store.modeOf(parentId) === "disabled") err("khối cha không sửa được");
    } else if (store.getState().docs[docId].mode === "disabled") err("tài liệu không sửa được");
    if (!store.canInsertInto(parentId)) err("khối chứa đang khoá: không cho thêm khối vào");
    const list = parentId ? store.block(parentId)!.content ?? [] : store.getState().docs[docId].blocks;
    const index = Math.max(0, Math.min(Number.isInteger(o.index) ? o.index : list.length, list.length));
    const checkPattern = (node: BNode, parent: string | null): boolean => !!registry.get(node.type)
      && canContain(parent, node.type) && (node.content ?? []).every((child) => checkPattern(child, node.type));
    if (pattern && !pattern.every((node) => checkPattern(node, parentType))) err("mẫu có khối không khả dụng tại vị trí này");
    const moves = new Map<string, ReturnType<typeof siblingsInfo>>();
    const existing = o.allowRefs ? (id: string) => {
      const loc = editable(id, true);
      if (loc.docId !== docId || !store.canMove(id) || !store.canRemove(id)) err("khối không chuyển được hoặc đang khoá", "locked");
      if (moves.has(id)) err("mỗi khối chỉ được xuất hiện một lần trong cây");
      if (parentId === id || (parentId && docOf(parentId).ancestors.includes(id))) err("không thể bọc khối vào chính nó");
      moves.set(id, siblingsInfo(id));
      return loc.block;
    } : undefined;
    const nodes = pattern ?? [build(o.block, parentType, warnings, existing)];
    const moved = [...moves.keys()];
    if (moved.some((id) => docOf(id).ancestors.some((ancestor) => moves.has(ancestor)))) err("cây chứa cả khối cha và khối con của nó");
    const doc = store.getState().docs[docId];
    const insertionIndex = index - [...moves.values()].filter((old) => old.parentId === parentId && old.index < index).length;
    commit(docId, insertBlocks(removeBlocks(doc.blocks, moved), parentId, insertionIndex, nodes));
    const wrapped = moves.size ? flatten(doc.blocks).flatMap(({ id }) => {
      const from = moves.get(id);
      return from ? [{ id, from }] : [];
    }) : undefined;
    for (const node of nodes) record({ kind: "insert", blockId: node.id, docId, label, opIndex: i, wrapped }, i);
    return { ids: nodes.map((node) => node.id), kind: "insert", typeText: !pattern && kindOf(nodes[0].type) === "text" && !!nodes[0].inline?.length, parentId, index, warnings };
  };

  // ---------------------------------------------------------------- từng loại op
  const handlers: Record<string, (o: any, i: number, label: string) => AiApplied> = {
    insert(o, i, label) { return insert(o, i, label); },
    insertPattern(o, i, label) { return insert(o, i, label, o.nodes); },
    move(o, i, label) {
      const ids: string[] = Array.isArray(o.ids) ? o.ids : err("thiếu ids");
      if (!ids.length) err("thiếu ids");
      const first = docOf(ids[0]);
      const parentId: string | null = o.parent ?? null;
      // Khối chỉ sống trong khung của nó (nút, mục danh sách, tab…) được đưa tới nơi chỉ nhận cái khung: mang khung theo, cả khung nếu nó chỉ chứa các khối này
      const target = parentId ? docOf(parentId).block.type : null;
      const shell = first.parent;
      const fits = (type: string) => (parentId ? acceptsChild(target, type) : canContain(null, type));
      if (shell && shell.id !== parentId && !ids.every((id) => fits(docOf(id).block.type)) && fits(shell.type) && ids.every((id) => docOf(id).parent?.id === shell.id)) {
        if (shell.content!.every((child) => ids.includes(child.id))) return handlers.move({ ...o, ids: [shell.id] }, i, label);
        const { lock: _lock, templateLock: _template, anchor: _anchor, ...attrs } = shell.attrs;
        return insert({ parent: parentId, index: o.index, allowRefs: true, block: { type: shell.type, attrs, children: ids.map((ref) => ({ ref })) } }, i, label);
      }
      let docId = first.docId;
      if (parentId) {
        const p = docOf(parentId);
        if (p.docId !== first.docId) err("không chuyển giữa các tài liệu");
        if (!ids.every((id) => acceptsChild(p.block.type, docOf(id).block.type))) err("khối con không hợp lệ với khối cha");
      } else if (!ids.every((id) => canContain(null, docOf(id).block.type))) err("khối không đặt được ở cấp trang");
      for (const id of ids) if (!store.canMove(id)) err("khối đang khoá: không cho di chuyển");
      const leaving = ids.some((id) => (docOf(id).parent?.id ?? null) !== parentId);
      if (leaving && (!store.canInsertInto(parentId) || !ids.every((id) => store.canRemove(id)))) err("khối đang khoá: không cho chuyển hay xoá");
      const doc = store.getState().docs[docId];
      const ordered = topLevelOrdered(doc.blocks, ids);
      const infos = ordered.map((id) => ({ id, ...siblingsInfo(id) }));
      const next = moveBlocks(doc.blocks, ordered, parentId, Number.isInteger(o.index) ? o.index : 0);
      if (next === doc.blocks) err("không di chuyển được");
      commit(docId, next);
      for (const f of infos) record({ kind: "move", blockId: f.id, docId, label, opIndex: i, from: { parentId: f.parentId, index: f.index, prevId: f.prevId, nextId: f.nextId } }, i);
      const at = siblingsInfo(ordered[0]);
      return { ids: ordered, kind: "move", parentId, index: at.index };
    },
    remove(o, i, label) {
      const ids: string[] = Array.isArray(o.ids) ? o.ids : err("thiếu ids");
      if (!ids.length) err("thiếu ids");
      const first = docOf(ids[0]);
      for (const id of ids) { docOf(id); if (!store.canRemove(id)) err("khối đang khoá: không cho xoá"); if (store.modeOf(id) === "disabled") err("khối không sửa được"); }
      const doc = store.getState().docs[first.docId];
      const ordered = topLevelOrdered(doc.blocks, ids);
      const removed = ordered.map((id) => ({ id, node: docOf(id).block, ...siblingsInfo(id) }));
      commit(first.docId, removeBlocks(doc.blocks, ordered));
      for (const r of removed) {
        // Khối do AI chèn trong đợt này rồi xoá: không để lại dấu
        const ins = session.changes.findIndex((x) => x.kind === "insert" && x.blockId === r.id && x.status === "pending");
        if (ins >= 0) { session.changes.splice(ins, 1); continue; }
        session.changes = session.changes.filter((x) => !(x.blockId === r.id && x.status === "pending" && x.kind !== "remove"));
        record({ kind: "remove", blockId: r.id, docId: first.docId, label, opIndex: i, before: r.node, from: { parentId: r.parentId, index: r.index, prevId: r.prevId, nextId: r.nextId } }, i);
      }
      return { ids: ordered, kind: "remove", removed: removed.map((r) => r.node), parentId: removed[0].parentId, index: removed[0].index };
    },
    set(o, i, label) {
      const b = needBlock(o.id);
      editable(b.id, true);
      if (!isObj(o.attrs)) err("thiếu attrs");
      const warnings: string[] = [];
      const patch = cleanAttrs(b.type, o.attrs, warnings, b.attrs.style);
      const keys = Object.keys(patch);
      if (!keys.length) err(warnings.join("; ") || "không có thuộc tính hợp lệ");
      const before = { ...b.attrs };
      setBlockAttrs(b.id, Object.fromEntries(keys.map((k) => [k, patch[k]])));
      attrsChange(b.id, b, keys, label, i);
      return { ids: [b.id], kind: "attrs", keys, tab: tabOf(keys), before: Object.fromEntries(keys.map((k) => [k, before[k]])), after: patch, warnings };
    },
    style(o, i, label) {
      const b = needBlock(o.id);
      editable(b.id, true);
      const t = typeOf(b);
      if (t?.supports?.style === false) err("khối không có Kiểu dáng");
      if (!isObj(o.parts)) err("thiếu parts");
      const device = o.device === "tablet" || o.device === "mobile" ? o.device : "base";
      const hover = o.state === "hover";
      // parts: khoá có dấu chấm ("color.background") hoặc nhóm lồng một cấp ({color:{background}})
      const flat: Array<[string, unknown]> = [];
      for (const [k, v] of Object.entries(o.parts)) {
        if (["color", "border", "link", "hover"].includes(k) && isObj(v) && !("base" in v || "tablet" in v || "mobile" in v)) {
          for (const [s, sv] of Object.entries(v)) flat.push([`${k}.${s}`, sv]);
        } else flat.push([k, v]);
      }
      const warnings: string[] = [];
      let style: Record<string, unknown> = isObj(b.attrs.style) ? { ...b.attrs.style } : {};
      const keys: string[] = [];
      for (const [k0, v] of flat) {
        const k = hover && !k0.startsWith("hover.") ? `hover.${k0}` : k0;
        if (k === "customCss") {
          const css = typeof v === "string" ? v : "";
          const rep = scopeCustomCss(css, ".x");
          for (const d of rep.dropped) warnings.push(`customCss: ${d}`);
          if (css && !rep.css) { warnings.push("customCss: bị lọc hết"); continue; }
          style = pathSet(style, k, css || undefined) ?? {};
          keys.push(k);
          continue;
        }
        const resp = RESPONSIVE.has(k);
        if (device !== "base" && !resp) { warnings.push(`${k}: dùng chung mọi khổ, không đặt theo khổ`); continue; }
        const probe = pathSet({}, k, v);
        const norm = v == null || v === "" ? probe : normalizeStyle(probe as never);
        if (v != null && v !== "" && !pathGet(norm, k)) { warnings.push(`${k}: giá trị không hợp lệ`); continue; }
        // Giá trị đã chuẩn hoá (vd màu / cỡ) thay giá trị thô
        let clean = v == null || v === "" ? undefined : pathGet(norm, k);
        // Giá trị chuẩn hoá của ô theo khổ có dạng {base}: lấy phần giá trị
        if (resp && isObj(clean) && "base" in clean && Object.keys(clean).length === 1) clean = clean.base;
        style = pathSet(style, k, resp ? withDevice(pathGet(style, k), device, clean as never) : clean) ?? {};
        keys.push(k);
      }
      if (!keys.length) err(warnings.join("; ") || "không có giá trị hợp lệ");
      const before = isObj(b.attrs.style) ? b.attrs.style : undefined;
      setBlockAttrs(b.id, { style: Object.keys(style).length ? style : undefined });
      attrsChange(b.id, b, ["style", ...keys], label, i);
      return { ids: [b.id], kind: "attrs", keys: ["style", ...keys], tab: styleTabOf(keys), before: { style: before }, after: { style }, warnings };
    },
    text(o, i, label) {
      const b = needBlock(o.id);
      editable(b.id, false);
      if (kindOf(b.type) !== "text") err("khối không phải khối chữ");
      if (typeof o.markdown !== "string") err("thiếu markdown");
      const inline = inlineOf(o.markdown);
      const loc = docOf(b.id);
      commit(loc.docId, mapBlock(store.getState().docs[loc.docId].blocks, b.id, (x) => ({ ...x, inline })), false);
      attrsChange(b.id, b, ["text"], label, i);
      return { ids: [b.id], kind: "attrs", typeText: true, keys: ["text"], after: { text: o.markdown } };
    },
    wrap(o, i, label) {
      const ids: string[] = Array.isArray(o.ids) ? o.ids : err("thiếu ids");
      if (!ids.length) err("thiếu ids");
      if (o.block !== "columns" && o.block !== "group") err("chỉ bọc bằng columns hoặc group");
      const loc = docOf(ids[0]);
      const doc = store.getState().docs[loc.docId];
      const ordered = topLevelOrdered(doc.blocks, ids);
      const first = docOf(ordered[0]);
      const parentType = first.parent?.type ?? null;
      if (!canContain(parentType, registry.typeFor(o.block))) err("không bọc được ở đây");
      for (const id of ordered) { if (!store.canMove(id) || !store.canRemove(id)) err("khối đang khoá: không cho chuyển hay xoá"); if (store.modeOf(id) === "disabled") err("khối không sửa được"); }
      if (!store.canInsertInto(first.parent?.id ?? null)) err("khối chứa đang khoá: không cho thêm khối vào");
      const warnings: string[] = [];
      const shell = registry.typeFor(o.block);
      const attrs = cleanAttrs(shell, o.attrs ?? {}, warnings);
      const nodes = ordered.map((id) => docOf(id).block);
      let wrapper: BNode;
      if (o.block === "columns") {
        const n = Math.min(nodes.length, 6);
        const cols: BNode[] = Array.from({ length: n }, () => makeBlock(registry.typeFor("column"), {}, []));
        nodes.forEach((nd, k) => { const c = cols[Math.min(k, n - 1)]; cols[Math.min(k, n - 1)] = { ...c, content: [...(c.content ?? []), nd] }; });
        wrapper = makeBlock(shell, attrs, cols);
      } else wrapper = makeBlock(shell, attrs, nodes);
      commit(loc.docId, insertBlocks(removeBlocks(doc.blocks, ordered), first.parent?.id ?? null, first.index, [wrapper]));
      record({ kind: "insert", blockId: wrapper.id, docId: loc.docId, label, opIndex: i }, i);
      return { ids: [wrapper.id], kind: "insert", parentId: first.parent?.id ?? null, index: first.index, warnings };
    },
    unwrap(o, i, label) {
      const b = needBlock(o.id);
      const { docId, parent } = editable(b.id, true);
      if (!b.content || b.type === "table") err("chỉ bỏ vỏ được với khối chứa khối khác (nhóm, hàng cột…)");
      const outer = parent?.type ?? null;
      // Lớp con chỉ sống trong vỏ này (cột, mục…) thì mở luôn, đưa nội dung bên trong ra đúng thứ tự
      const open = (list: BNode[]): BNode[] => list.flatMap((child) => canContain(outer, child.type) ? [child]
        : !child.content || Object.keys(child.attrs).some((key) => ["title", "summary"].includes(key) && child.attrs[key]) ? err("phần bên trong có tiêu đề riêng, bỏ vỏ sẽ mất chữ", "explained") : open(child.content));
      const inner = open(b.content!);
      if (!store.canRemove(b.id) || !store.canInsertInto(parent?.id ?? null) || !inner.every((child) => store.canMove(child.id))) err("nhóm hoặc khối bên trong đang khoá");
      const from = siblingsInfo(b.id);
      commit(docId, mapBlock(store.getState().docs[docId].blocks, b.id, () => inner));
      if (store.block(b.id)) err("không bỏ nhóm được");
      record({ kind: "remove", blockId: b.id, docId, label, opIndex: i, from, before: b, keys: ["unwrap"] }, i);
      return { ids: inner.map((child) => child.id), kind: "remove", removed: [b], parentId: from.parentId, index: from.index };
    },
    duplicate(o, i, label) {
      const b = needBlock(o.id);
      const loc = docOf(b.id);
      if (store.modeOf(b.id) === "disabled" || !store.canInsertInto(loc.parent?.id ?? null)) err("không nhân bản được");
      const copy = cloneBlock(b);
      const doc = store.getState().docs[loc.docId];
      commit(loc.docId, insertBlocks(doc.blocks, loc.parent?.id ?? null, loc.index + 1, [copy]));
      record({ kind: "insert", blockId: copy.id, docId: loc.docId, label, opIndex: i }, i);
      return { ids: [copy.id], kind: "insert", parentId: loc.parent?.id ?? null, index: loc.index + 1 };
    },
    transform(o, i, label) {
      const wrapper = needBlock(o.id);
      const heading = registry.roleOf(o.to) === "heading";
      const inside = heading && wrapper.content?.length === 1 && kindOf(wrapper.content[0].type) === "text"
        ? wrapper.content[0] : undefined;
      const b = inside ?? wrapper;
      editable(b.id, true);
      const t = typeOf(b);
      // Tiêu đề: đúng cấp được nhờ; không nói cấp = H2 (H1 là tiêu đề trang)
      const level = heading ? Number((o as { level?: number }).level) || 2 : 0;
      if (b.type === o.to && !(o as { level?: number }).level) err("khối đã là loại này", "no_change");
      const options = t?.transforms?.filter((x) => x.to === o.to) ?? [];
      const words = (type: string) => kindOf(type) === "text" && ["paragraph", "heading"].includes(registry.roleOf(type));
      // Đoạn văn ↔ tiêu đề của tài liệu có bộ khối riêng: giữ chữ và kiểu dáng, không cần khối tự khai cách đổi
      const tr = options.find((x) => level && x.title === `H${level}`) ?? options[0] ?? (words(b.type) && words(o.to) ? { to: o.to, convert: ([from]: BNode[]) => {
        const made = registry.create(o.to, level ? { level } : {});
        return [{ ...made, attrs: { ...made.attrs, ...(from.attrs.style ? { style: from.attrs.style } : {}) }, inline: from.inline }];
      } } : undefined);
      if (!tr) err(`không đổi "${b.type}" thành "${o.to}" được — thêm khối ${o.to} mới ngay sau nó bằng block.insert, rồi bỏ khối này nếu trống`);
      const out = tr!.convert([b]);
      // Một khối đổi thành một khối: vẫn là chỗ đó, giữ id để lệnh và tin nhắn sau còn trỏ đúng
      if (out?.length === 1) out[0] = { ...out[0], id: b.id, attrs: inside ? { ...b.attrs, ...out[0].attrs } : out[0].attrs };
      if (!out?.length) return err("không đổi được");
      const text = (nodes: BNode[]) => flatten(nodes)
        .flatMap((node) => [inlineText(node.inline), ...["text", "title", "heading", "summary", "caption", "label", "content"]
          .map((key) => node.attrs[key]).filter((value): value is string => typeof value === "string")])
        .join(" ").replace(/\s+/g, " ").trim();
      if (text([b]) !== text(out)) err(ctx.labels?.lang === "en"
        ? "This transform changes existing text. Pick a transform that preserves it."
        : "Cách đổi loại này làm thay đổi chữ có sẵn. Hãy chọn cách giữ nguyên chữ.", "unsupported_structure");
      const loc = docOf(b.id);
      const parentType = loc.parent?.type ?? null;
      if (!out!.every((n) => canContain(parentType, n.type))) err("khối mới không hợp lệ ở đây");
      commit(loc.docId, mapBlock(store.getState().docs[loc.docId].blocks, b.id, () => out!));
      attrsChange(out![0].id, b, ["type"], label, i);
      // Khối mới có thể mang id mới: chuyển dấu theo
      return { ids: [out![0].id], kind: "attrs", keys: ["type"], tab: "settings", ...(level ? { note: `thành tiêu đề cấp ${out![0].attrs.level}` } : {}) };
    },
    variation(o, i, label) {
      const b = needBlock(o.id);
      editable(b.id, true);
      const v = typeOf(b)?.variations?.find((x) => x.name === o.name);
      if (!v?.attrs) err(`biến thể "${o.name}" không có`);
      const keys = Object.keys(v!.attrs!);
      const before = { ...b.attrs };
      setBlockAttrs(b.id, v!.attrs!);
      attrsChange(b.id, b, keys, label, i);
      return { ids: [b.id], kind: "attrs", keys, tab: "settings", before: Object.fromEntries(keys.map((k) => [k, before[k]])), after: v!.attrs };
    },
    blockStyle(o, i, label) {
      const b = needBlock(o.id);
      editable(b.id, true);
      if (typeOf(b)?.supports?.blockStyle === false) err("khối không có kiểu khối");
      if (typeof o.name !== "string" || !/^[\w-]{1,40}$/.test(o.name)) err("tên kiểu khối sai");
      const before = b.attrs.blockStyle;
      setBlockAttrs(b.id, { blockStyle: o.name === "default" ? undefined : o.name });
      attrsChange(b.id, b, ["blockStyle"], label, i);
      return { ids: [b.id], kind: "attrs", keys: ["blockStyle"], tab: "style", before: { blockStyle: before }, after: { blockStyle: o.name } };
    },
    layout(o, i, label) {
      const b = needBlock(o.id);
      editable(b.id, true);
      const l = styleLayouts(typeOf(b)).find((x) => x.id === o.name);
      if (!l) err(`bố cục "${o.name}" không có`);
      // Written like the panel does: a value the block keeps in another place (text alignment) is replaced there
      const patch = changedKeys(b.attrs, commitAttrs(b.type, b.attrs, projectAttrs(b.type, b.attrs), l!.attrs));
      const keys = Object.keys(patch);
      const before = { ...b.attrs };
      setBlockAttrs(b.id, patch);
      attrsChange(b.id, b, keys, label, i);
      return { ids: [b.id], kind: "attrs", keys, tab: "settings", before: Object.fromEntries(keys.map((k) => [k, before[k]])), after: patch };
    },
    bind(o, i, label) {
      const b = needBlock(o.id);
      editable(b.id, true);
      const t = typeOf(b);
      const bindable = (t?.bindable ?? CORE_BINDABLE[b.type] ?? []) as readonly string[];
      if (typeof o.attr !== "string" || !bindable.includes(o.attr)) err(`"${o.attr}" không gắn dữ liệu được`);
      if (!bindingSources().some((s) => s.name === o.source)) err(`nguồn dữ liệu "${o.source}" không có`);
      const prev = (b.attrs.bindings as Record<string, unknown> | undefined) ?? {};
      const bindings = { ...prev, [o.attr]: { source: o.source, ...(o.args ? { args: o.args } : {}) } };
      setBlockAttrs(b.id, { bindings });
      attrsChange(b.id, b, ["bindings"], label, i);
      return { ids: [b.id], kind: "attrs", keys: ["bindings"], tab: "settings", before: { bindings: prev }, after: { bindings } };
    },
  };

  // Lệnh ý định (plan 78): chạy bằng chính các thao tác trên (cùng phiên / dấu duyệt / hoàn tác)
  const kit = {
    store, registry, err, docOf, editable, attrsChange, ops: handlers,
    keepFilled: (o: Record<string, unknown>, id: string) => { if (o.onlyEmpty === true && session.filled.ids.has(id)) err(ctx.labels?.lang === "en" ? "This place already has content; the owner only asked to fill empty places. It stays as it is." : "chỗ này đã có dữ liệu, người dùng chỉ nhờ điền chỗ trống — giữ nguyên", "kept"); },
    lang: String(ctx.labels?.lang ?? "vi"),
    brand: ctx.colors ?? {},
    createPattern: ctx.createPattern,
  };
  Object.assign(handlers, commandHandlers(kit as never));

  const normalize = (raw: unknown): AiOp | null => {
    if (!isObj(raw)) return null;
    const name = (raw.op ?? raw.cmd ?? raw.command ?? raw.type ?? raw.kind) as string;
    if (!AI_OP_NAMES.includes(name as never)) return null;
    const o: Record<string, unknown> = { ...raw, op: name };
    if (!Array.isArray(o.ids) && typeof o.id === "string" && (name === "move" || name === "remove" || name === "wrap")) o.ids = [o.id];
    return o as unknown as AiOp;
  };

  /** Kiểm trước khi diễn hiệu ứng: đích còn đó, được sửa; chèn thì dựng thử cây khối. Ném lỗi (lý do) khi chắc chắn sẽ hỏng. */
  const preflight = (op: AiOp) => {
    const o = op as unknown as Record<string, any>;
    if (op.op === "insert") {
      const parentId: string | null = o.parent ?? null;
      const p = parentId ? docOf(parentId) : null;
      if (parentId && store.modeOf(parentId) === "disabled") err("khối cha không sửa được");
      if (!store.canInsertInto(parentId)) err("khối chứa đang khoá: không cho thêm khối vào");
      build(o.block, p?.block.type ?? null, []);
      return;
    }
    if ((AI_COMMAND_NAMES as readonly string[]).includes(op.op)) {
      for (const id of commandTargets(o)) if (!store.locate(id)) err(`không tìm thấy khối “${id}”`);
      return;
    }
    const ids: unknown[] = Array.isArray(o.ids) ? o.ids : typeof o.id === "string" ? [o.id] : [];
    for (const id of ids) if (typeof id !== "string" || !store.locate(id)) err("không tìm thấy khối");
    if (typeof o.parent === "string" && !store.locate(o.parent)) err("không tìm thấy khối cha");
  };

  /** Áp một op; ném lỗi (lý do) khi sai. */
  const apply = (op: AiOp, index: number): AiApplied => {
    const label = op.label ?? (ctx.labels?.lang === "en" ? "Edit block" : "Chỉnh sửa khối");
    return handlers[op.op](op, index, label);
  };

  return { session, apply, normalize, preflight, buildNode: (spec: AiBlockSpec, parentId: string | null, warnings: string[]) => build(spec, parentId ? (store.block(parentId)?.type ?? null) : null, warnings) };
}

/** Khôi phục một thay đổi (Bỏ từng chỗ). Trả false nếu không làm được. */
export function revertChange(ctx: AiRunContext, ch: AiChange): boolean {
  const { store } = ctx;
  const doc = store.getState().docs[ch.docId];
  if (!doc) return false;
  let blocks = doc.blocks;
  if (ch.kind === "insert") {
    const inserted = findBlock(blocks, ch.blockId);
    if (!inserted) return true;
    const wrapped = (ch.wrapped ?? []).flatMap(({ id, from }) => {
      const live = findBlock(inserted.block.content ?? [], id)?.block;
      return live ? [{ live, from }] : [];
    });
    blocks = removeBlocks(blocks, [ch.blockId]);
    for (const { live, from } of wrapped) {
      const dest = placeFrom(blocks, from);
      blocks = insertBlocks(blocks, dest.parentId, dest.index, [live]);
    }
  } else if (ch.kind === "move" && ch.from) {
    if (!findBlock(blocks, ch.blockId)) return false;
    const dest = placeFrom(blocks, ch.from);
    blocks = moveBlocks(blocks, [ch.blockId], dest.parentId, dest.index);
  } else if (ch.kind === "remove" && ch.before && ch.from) {
    if (findBlock(blocks, ch.blockId)) return true;
    const dest = placeFrom(blocks, ch.from);
    if (ch.keys.includes("unwrap")) {
      const children: ReturnType<typeof findBlock>[] = [];
      // Khối còn đứng ngoài thì lấy bản đang có (giữ sửa đổi sau đó); lớp vỏ con đã mở thì dựng lại quanh chúng
      const restore = (child: BNode): BNode => {
        const live = findBlock(blocks, child.id);
        if (live || !child.content?.length || canContain(ch.from!.parentId ? findBlock(blocks, ch.from!.parentId)?.block.type ?? null : null, child.type)) { children.push(live); return live?.block ?? child; }
        return { ...child, content: child.content.map(restore) };
      };
      const content = (ch.before.content ?? []).map(restore);
      const parentId = ch.from.parentId;
      if (children.some((child) => !child || (child.parent?.id ?? null) !== parentId)) return false;
      const index = children[0]?.index ?? dest.index;
      if (children.some((child, offset) => child?.index !== index + offset)) return false;
      blocks = removeBlocks(blocks, children.map((child) => child!.block.id));
      blocks = insertBlocks(blocks, parentId, index, [{ ...ch.before, content }]);
    } else blocks = insertBlocks(blocks, dest.parentId, dest.index, [ch.before]);
  } else if (ch.kind === "attrs" && ch.before) {
    if (!findBlock(blocks, ch.blockId)) return false;
    const before = ch.before;
    // Bảng / danh sách đổi dòng, cột, mục: trả cả nội dung con
    blocks = mapBlock(blocks, ch.blockId, (b) => ({ ...b, type: before.type, attrs: before.attrs, ...(before.inline ? { inline: before.inline } : {}), ...(ch.keys.includes("content") && before.content ? { content: before.content } : {}) }));
  } else return false;
  store.commit(ch.docId, blocks);
  return true;
}

function placeFrom(blocks: BNode[], from: NonNullable<AiChange["from"]>): { parentId: string | null; index: number } {
  if (from.prevId) {
    const p = findBlock(blocks, from.prevId);
    if (p) return { parentId: p.parent?.id ?? null, index: p.index + 1 };
  }
  if (from.nextId) {
    const n = findBlock(blocks, from.nextId);
    if (n) return { parentId: n.parent?.id ?? null, index: n.index };
  }
  const parent = from.parentId ? findBlock(blocks, from.parentId) : null;
  if (from.parentId && !parent) return { parentId: null, index: blocks.length };
  const len = (parent ? parent.block.content ?? [] : blocks).length;
  return { parentId: from.parentId, index: Math.min(from.index, len) };
}

/** Lệnh chỉ đổi dữ liệu không hiện trên trang (tên khối, khoá) — vẫn là đã làm. */
const HIDDEN_EFFECT = new Set(["block.rename", "block.lock"]);
const hiddenEffect = (op: string, keys?: string[]) => HIDDEN_EFFECT.has(op) || !!keys?.length && keys.every((key) => key === "customName");
/** Lệnh làm việc ngoài bài (mở hộp tạo mẫu, hành động của plugin chạy nền): không đo được ở đây. */
const TRUSTED = new Set(["pattern.create", "block.action"]);

const NOT_SHOWN = {
  vi: "trang vẫn như cũ sau khi đặt: khối đang hiện đúng giá trị này, chưa có phần được chỉnh (vd ảnh chưa có chú thích, chữ chưa có liên kết), hoặc kiểu khác đang đè",
  en: "the page looks the same after this edit: the block already shows this value, does not have the part being styled yet (e.g. an image without a caption), or another style overrides it",
};

/** Đã đổi loại: đổi id khối → dấu lề theo id mới. */
export async function runAiOps(ctx: AiRunContext, ops: unknown[], opts: AiRunOptions = {}, session = new AiSession()): Promise<AiRunResult & { session: AiSession }> {
  const { store } = ctx;
  if (!opts.revision || session.filled.revision !== opts.revision)
    session.filled = { revision: opts.revision, ids: new Set(Object.values(store.getState().docs).flatMap((doc) => flatten(doc.blocks)).filter((b) => textOfBlock(b).trim()).map((b) => b.id)) };
  const runner = createRunner(ctx, session);
  const warnings: string[] = [];
  const list = (Array.isArray(ops) ? ops : []).slice(0, AI_MAX_OPS);
  if (!opts.revision && Array.isArray(ops) && ops.length > AI_MAX_OPS) warnings.push(`chỉ chạy ${AI_MAX_OPS} thao tác đầu`);
  const fx = opts.fx || undefined;
  const total = list.length;
  store.breakMerge();
  const mark = store.historyMark();
  if (!session.changes.length) session.mark = mark;
  const run = ++session.runs;
  session.turn = opts.revision ?? String(run);
  let applied = 0, aborted = false;
  const history = aiHistory(store, opts.conversation);
  const edits: AiEdit[] = [];
  const start = total > 1 ? JSON.stringify(snapshot(store)) : undefined;
  const transformed = new Map<string, string>();
  const aliases = new Map<string, string>();
  let lastMade: string | undefined;
  const originalIds = new Set(Object.values(store.getState().docs).flatMap(doc => flatten(doc.blocks).map(block => block.id)));
  const currentTurn = { run, revision: opts.revision, edits, undone: new Set<string>() };
  let restored = false;
  const visibleNow = () => Object.entries(store.getState().docs).map(([id, d]) => `${id}:${visibleSignature(d.blocks, (type) => ctx.registry.get(type)?.attributes)}`).join("\n");
  // Có khung soạn thật thì hỏi trang, không đoán từ dữ liệu (SiteBuilder chạy không khung soạn → chỉ còn cách đoán)
  const elements = (ids: string[]) => ids.map((id) => ctx.ui?.blockEl?.(id) as HTMLElement | null).filter((el): el is HTMLElement => !!el);
  const picture = async (ids: string[], drawn: boolean, layout: boolean) => {
    const scope = layout ? [...new Set(ids.flatMap((id) => {
      const loc = store.locate(id);
      const root = loc?.parent?.type === "columns" ? loc.parent : loc?.block;
      return root ? flatten([root]).map((block) => block.id) : [];
    }))] : ids;
    if (!scope.length) return null;
    if (ctx.picture) return ctx.picture(scope);
    const els = elements(ids);
    if (!els.length) return null; // khối trống vẽ ra "" vẫn là đã nhìn thấy trang
    if (drawn) await settled(els[0]);
    return elements(scope).map((el) => (layout ? `${renderedSignature(el)}\n${layoutSignature(el)}` : renderedSignature(el))).join("\n\n");
  };
  const columnLayout = (c: Record<string, unknown>, ids: string[]) => c.op === "block.set" && ids.some((id) => {
    const type = store.block(id)?.type;
    const key = String(c.control ?? c.key);
    return type === "column" ? ["width", "order"].includes(key) : type === "columns" && ["widths", "columnsDirection"].includes(key);
  });
  /** Ô phải thấy ngay ở khổ đang xem. */
  const mustShow = (c: Record<string, unknown>, ids: string[]) => {
    if (c.op !== "block.set" || c.value === null || (c.device && c.device !== "all" && c.device !== (ctx.ui?.device ?? "desktop"))) return false;
    const type = store.block(ids[0])?.type, state = typeof c.state === "string" ? c.state : undefined;
    if (columnLayout(c, ids)) return true;
    const found = type ? findControl(aiControls(ctx.registry, type, ctx.labels?.lang), String(c.control ?? c.key ?? ""), state) : { error: "" };
    return !("error" in found) && showsAtOnce(found, state);
  };
  const results: AiOpResult[] = [];
  const ran: RanCommand[] = [];
  fx?.begin?.(total, session, opts.signal);
  let current = { index: 0, label: "" };
  if (fx) fx.onPausedChange = (paused) => opts.onStep?.({ index: current.index, total, label: current.label, status: paused ? "paused" : "doing" });
  try {
    for (let i = 0; i < total; i++) {
      if (opts.signal?.aborted) { aborted = true; break; }
      if (fx?.gate && (await fx.gate()) === "stop") { aborted = true; break; }
      // "Thôi / như cũ / về ban đầu": trả đúng bản chụp (theo lượt, theo khối, hoặc cả cuộc chat)
      const raw = list[i] as Record<string, unknown> | null;
      if (raw && typeof raw === "object" && (raw.op === "change.undo" || raw.cmd === "change.undo")) {
        const label = typeof raw.label === "string" ? raw.label : "Hoàn tác thay đổi trước";
        const scope = raw.scope === "block" || raw.scope === "session" || raw.scope === "turn" ? raw.scope : raw.all === true ? "session" : typeof raw.id === "string" ? "block" : "turn";
        const fail = (code: string, reason: string) => { session.skipped.push({ index: i, label, reason }); results.push({ index: i, ok: false, changed: false, code, reason }); opts.onStep?.({ index: i, total, label, status: "skipped", reason }); };
        const before = visibleNow();
        let note = "";
        let gone: (c: AiChange) => boolean = () => true;
        if (scope === "session" && typeof raw.id !== "string") {
          if (edits.length) revertTurn(store, { run, edits: edits.splice(0), undone: new Set() });
          for (const turn of [...history.turns].reverse()) revertTurn(store, turn);
          history.turns = [];
          note = "đã gỡ mọi thay đổi của AI từ lúc bắt đầu cuộc chat, giữ phần người dùng tự sửa";
        } else if (scope === "block" || scope === "session") {
          const id = typeof raw.id === "string" ? raw.id : "";
          if (!id) { fail("failed", "thiếu id khối cần trả lại"); continue; }
          if (edits.length) history.turns.push(currentTurn);
          const related = new Set(session.changes.filter(c => c.blockId === id || store.locate(c.blockId)?.ancestors.includes(id)).map(c => c.blockId));
          const reverted = revertBlock(store, history, id, scope === "session");
          if (edits.length) history.turns.pop();
          if (!reverted) { fail("nothing_to_undo", "không có lần sửa nào của AI ở khối này để trả lại"); continue; }
          note = scope === "session" ? "đã trả khối về trước khi AI sửa trong cuộc chat" : "đã trả khối về đúng như trước lần sửa gần nhất";
          gone = (c) => related.has(c.blockId);
        } else {
          const turn = edits.length ? { run, revision: opts.revision, edits: edits.splice(0), undone: new Set<string>() } : history.turns.pop();
          if (!turn) { fail("nothing_to_undo", "không có lượt sửa nào của AI trong cuộc chat này để trả lại"); continue; }
          const turns = [turn];
          while (turn.revision && history.turns.at(-1)?.revision === turn.revision) turns.push(history.turns.pop()!);
          for (const batch of turns) revertTurn(store, batch);
          const runs = new Set(turns.map(batch => batch.run));
          note = "đã trả lại đúng các thay đổi của lượt sửa trước";
          gone = (c) => c.run !== undefined && runs.has(c.run);
        }
        for (const [from, to] of transformed)
          if (!store.block(to) || store.block(to)?.type !== "heading") transformed.delete(from);
        if (visibleNow() === before) { fail("no_change", "bài đang đúng như vậy rồi, không có gì để trả lại"); continue; }
        const undone = session.changes.filter(gone);
        for (const c of undone) c.status = "discarded";
        session.changes = session.changes.filter((c) => !undone.includes(c));
        restored = true;
        applied++;
        results.push({ index: i, ok: true, changed: true, note, ids: undone.map((c) => c.blockId) });
        opts.onStep?.({ index: i, total, label, status: "done" });
        session.emit();
        continue;
      }
      // Lệnh xem: cuộn tới, chạy thử hiệu ứng, đổi khổ máy. Không đổi bài nên không có gì để duyệt hay hoàn tác
      if (raw && typeof raw === "object" && raw.op === "view") {
        const en = ctx.labels?.lang === "en", label = typeof raw.label === "string" ? raw.label : en ? "Show on the page" : "Xem trên bài";
        const seenIt = showOnPage(ctx, raw);
        results.push({ index: i, ok: !("reason" in seenIt), changed: !("reason" in seenIt), ...("reason" in seenIt ? { code: "failed" } : {}), ...seenIt });
        if ("reason" in seenIt) session.skipped.push({ index: i, label, reason: seenIt.reason! }); else applied++;
        opts.onStep?.({ index: i, total, label, status: "reason" in seenIt ? "skipped" : "done" });
        continue;
      }
      let op = runner.normalize(list[i]);
      const label = (isObj(list[i]) && typeof (list[i] as { label?: unknown }).label === "string" ? (list[i] as { label: string }).label : undefined) || (ctx.labels?.lang === "en" ? "Edit block" : "Chỉnh sửa khối");
      const skip = (reason: string, code = "failed") => { session.skipped.push({ index: i, label, reason }); results.push({ index: i, ok: false, changed: false, code, reason }); opts.onStep?.({ index: i, total, label, status: "skipped", reason }); };
      if (!op) { skip("thao tác không hợp lệ"); continue; }
      const blockSet = String(op.op) === "block.set";
      const command = op as unknown as Record<string, unknown>;
      if (command.as !== undefined && (!["block.insert", "block.wrap", "pattern.insert"].includes(op.op) || !validCommandAlias(command.as)
          || aliases.has(command.as) || store.locate(command.as))) {
        skip("as cần một tên mới cho block.insert, block.wrap hoặc pattern.insert", "invalid_value");
        continue;
      }
      if (Array.isArray(command.requiresAliases) && command.requiresAliases.some(alias => {
        const id = typeof alias === "string" ? aliases.get(alias) : undefined;
        const node = id ? store.block(id) : null;
        return !node || flatten([node]).some(child => originalIds.has(child.id));
      })) {
        skip(ctx.labels?.lang === "en" ? "The new block was not created." : "Khối mới chưa được tạo.", "invalid_target");
        continue;
      }
      resolveCommandRefs(command, aliases, lastMade, ctx.registry);
      if (blockSet || ["text.set", "text.replace", "text.image", "mark.apply"].includes(op.op)) {
        const retarget = (id: unknown) => typeof id === "string" ? transformed.get(id) ?? id : id;
        if (command.id !== undefined) command.id = retarget(command.id);
        if (Array.isArray(command.ids)) command.ids = command.ids.map(retarget);
      }
      if (blockSet) {
        try {
          const ids = blockSetTargets(command, store.getState().docs[store.activeDocId].blocks, ctx.registry);
          const { id, range, all, ...fields } = command;
          op = { ...fields, ids } as unknown as AiOp;
        } catch (error) { skip((error as Error).message); continue; }
      }
      // Khối người dùng vừa sửa: bỏ op nhắm tới
      const touched = fx?.touched?.();
      const anchored = (command.op === "mark.apply" || command.op === "text.replace") && command.range
        && typeof command.find === "string" && command.find.length > 0;
      if (touched?.size && !anchored) {
        const targets = commandTargets(op as unknown as Record<string, unknown>);
        if (targets.some((t) => touched.has(t))) { skip("bạn vừa sửa khối này"); continue; }
      }
      // Op chắc chắn lỗi: báo ngay, không diễn hiệu ứng (con trỏ bay tới rồi chẳng đổi gì)
      try { runner.preflight(op); } catch (e) { skip((e as Error).message || "lỗi"); continue; }
      current = { index: i, label };
      opts.onStep?.({ index: i, total, label, status: "doing" });
      // Trước / sau đo ngay quanh lệnh: hiệu ứng chạy lâu, người dùng có thể đang gõ ở khối khác. Lỗi hoặc không đổi gì → gỡ đúng phần lệnh đã đổi
      let edit: AiEdit | null = null, seen = false;
      const marks = session.changes.map((c) => ({ ...c, keys: [...c.keys] }));
      const rollback = () => { if (edit) revertEdit(store, edit); session.changes = marks; };
      try {
        let res: AiApplied | null;
        const act = op as unknown as Record<string, unknown>, targets = commandTargets(act);
        const layout = columnLayout(act, targets);
        const pictureBefore = await picture(targets, false, layout);
        const run = () => {
          const before = snapshot(store), sig = visibleNow();
          try { return runner.apply(op!, i); } finally { edit = { before: edit?.before ?? before, after: snapshot(store) }; seen ||= visibleNow() !== sig; }
        };
        res = fx ? await fx.perform(op, i, total, run, { store }) : run();
        if (res) {
          const name = String(op.op);
          const done = edit as AiEdit | null;
          const dataChanged = !!done && JSON.stringify(done.after) !== JSON.stringify(done.before);
          let theme: string | null = null; // đọc khi kiểu mới còn trên trang, trước khi gỡ
          let changed = TRUSTED.has(name) || seen || (hiddenEffect(name, res.keys) && dataChanged), unseen = false;
          if (pictureBefore !== null && dataChanged && (!changed || mustShow(act, targets))) {
            let same = await picture(targets, true, layout) === pictureBefore;
            // Theme đè: ép đúng thuộc tính đó ở đúng khối đó rồi xem lại
            if (same && ctx.ui?.blockEl) {
              const beaten = targets.flatMap((id) => forceOverTheme(store, id, ctx.ui.blockEl(id)));
              if (beaten.length) {
                edit = { before: edit!.before, after: snapshot(store) };
                same = await picture(targets, true, layout) === pictureBefore;
                if (!same) res.note = [res.note, `đã ép mạnh hơn giao diện (theme) đang đặt “${beaten[0]}”`].filter(Boolean).join("; ");
              }
            }
            if (!same) changed = true;
            else if (changed) {
              // Lệnh sau trong đợt còn làm tiếp trên khối này (vd đặt kiểu chú thích rồi mới thêm chú thích) → giữ, chỉ nhắc
              const later = list.slice(i + 1).some((next) => isObj(next) && commandTargets(next).some((id) => targets.includes(id)));
              if (alreadyShows(ctx.ui?.blockEl && ((id) => ctx.ui.blockEl(id)), act, targets)) res.note = [res.note, "trang vốn đã hiện đúng giá trị này, nay đặt hẳn cho khối"].filter(Boolean).join("; ");
              else if (later) (res.warnings ??= []).push(NOT_SHOWN[ctx.labels?.lang === "en" ? "en" : "vi"]);
              else {
                changed = false; unseen = true;
                const path = (res.keys ?? []).slice(1).join(".");
                theme = themeOverride(ctx.ui?.blockEl?.(targets[0]), CSS_PROPS[path] ?? CSS_PROPS[String(act.control)] ?? []);
              }
            }
          }
          if (!opts.revision && res.warnings?.length) warnings.push(...res.warnings.map((w) => `${label}: ${w}`));
          if (!changed) {
            const o = op as unknown as Record<string, unknown>;
            const target = typeof o.id === "string" ? store.block(o.id) : (o.ids as string[] | undefined)?.map((id) => store.block(id)).find(Boolean);
            const button = target?.type === "button" && res.keys?.[0] === "parts";
            const field = res.keys?.[0] === "style" ? res.keys[1] : button && typeof (o.control ?? o.key) === "string" ? String(o.control ?? o.key) : undefined;
            const cover = !dataChanged ? null : field ? coveredBy(target?.attrs.style, field)
              : (target?.attrs.style as { textGradient?: unknown } | undefined)?.textGradient ? "chữ chuyển màu (textGradient) của khối đang che màu vừa đặt — bỏ textGradient trước" : null;
            rollback();
            // Lề trên / dưới của hai khối kề nhau chồng lên nhau, bên lớn hơn thắng: đặt một phía thường không thấy gì
            const collapsed = dataChanged && unseen && !theme && field === "margin" ? "lề của khối kề bên lớn hơn nên che mất: đặt margin đủ hai phía cho mọi khối trong nhóm, vd \"0 0 16px 0\"" : null;
            const why = cover ?? collapsed ?? (theme ? `giao diện (theme) của website đang ép kiểu này bằng quy tắc “${theme}” nên chỉnh ở khối không ăn; chưa đổi gì. Nói rõ cho người dùng là do giao diện` : unseen ? NOT_SHOWN[ctx.labels?.lang === "en" ? "en" : "vi"] : dataChanged ? "giá trị mới bị che nên không nhìn thấy gì đổi" : "bài đang đúng như vậy rồi, không có gì đổi");
            const reason = [why, res.note].filter(Boolean).join(" — ");
            session.skipped.push({ index: i, label, reason });
            results.push({ index: i, ok: false, changed: false, code: dataChanged ? "covered" : "no_change", reason, ...(res.warnings?.length ? { warnings: res.warnings } : {}) });
            opts.onStep?.({ index: i, total, label, status: "skipped", reason });
            continue;
          }
          if (name === "block.transform" && typeof command.id === "string" && res.ids[0] && res.ids[0] !== command.id)
            transformed.set(command.id, res.ids[0]);
          if (res.ids[0] && res.kind === "insert") {
            lastMade = res.previousId ?? res.ids[0];
            if (typeof command.as === "string") aliases.set(command.as, res.ids[0]);
          }
          applied++;
          if (done && dataChanged) { edits.push(done); ran.push({ index: i, name: `${name}/${String(act.control ?? act.key ?? "")}`, before: done.before, after: done.after }); }
          const partial = typeof res.partialReason === "string" ? res.partialReason : undefined;
          const createdIds: string[] = [];
          const collectNew = (node: BNode): boolean => {
            const childrenAreNew = (node.content ?? []).map(collectNew).every(Boolean);
            if (!childrenAreNew || originalIds.has(node.id)) return false;
            createdIds.push(node.id);
            session.born.add(node.id);
            return true;
          };
          if (res.kind === "insert") for (const id of res.ids) {
            const node = store.block(id);
            if (node) collectNew(node);
          }
          const columnCount = typeof res.columnCount === "number" ? res.columnCount : undefined;
          // Lệnh trên bảng / danh sách trúng nhiều ô: nói rõ đã đổi mấy ô, ô nào, để AI không tưởng một ô là cả hàng
          const facts = done && dataChanged && /^(table\.(mark|paint)|list\.paint)$/.test(name) ? whatChanged(done.before, done.after) : "";
          let note = facts ? [res.note, `on page now: ${facts}`].filter(Boolean).join("; ") : res.note;
          if (createdIds.length || columnCount) {
            // This transport retains only the first 512 characters of the receipt note.
            const candidates = [...new Set([...res.ids.filter(id => createdIds.includes(id)), ...createdIds])];
            const sent: string[] = [];
            let length = 0;
            for (const id of candidates) {
              if (!/^[a-zA-Z0-9_-]+$/.test(id)) continue;
              if (length + id.length + 1 > 240) break;
              sent.push(id);
              length += id.length + 1;
            }
            note = `@insert:${columnCount ?? 0}:${sent.join(",")}\n${note ?? ""}`;
          }
          results.push({ index: i, ok: partial === undefined, changed: true,
            ...(createdIds.length ? { createdIds } : {}), ...(columnCount ? { columnCount } : {}),
            ...(partial ? { code: "failed", reason: partial } : {}), ...(blockSet ? { appliedCount: res.ids.length } : {}),
            ...(note ? { note } : {}), ...(res.warnings?.length ? { warnings: res.warnings } : {}), ids: res.ids });
          opts.onStep?.({ index: i, total, label, status: "done" });
        }
        else skip("bỏ qua");
      } catch (e) {
        rollback();
        skip((e as Error).message || "lỗi", (e as { code?: string }).code);
      }
    }
    // Báo xong theo bài lúc cuối, không theo từng lệnh: lệnh bị lệnh khác đè mất hết thì coi như chưa làm
    for (const index of overwritten(ran, snapshot(store))) {
      const result = results.find((r) => r.index === index);
      if (!result?.ok) continue;
      Object.assign(result, { ok: false, changed: false, code: "overwritten", reason: ctx.labels?.lang === "en"
        ? "A later command in this run replaced this result, so it is no longer on the page. Send this command again on its own."
        : "Lệnh sau trong cùng lượt đã đè mất kết quả này nên không còn trên bài. Gửi lại riêng lệnh này." });
      delete result.note; delete result.appliedCount;
      applied--;
    }
  } finally {
    if (fx) fx.onPausedChange = null;
    fx?.end?.();
    store.collapseHistory(mark);
    if (start !== undefined && restored && JSON.stringify(snapshot(store)) === start) {
      for (const result of results) {
        const raw = list[result.index] as Partial<AiOp> | null;
        if (!result.changed || (raw?.op && (TRUSTED.has(raw.op) || (raw.op as string) === "view"))) continue;
        Object.assign(result, { ok: false, changed: false, code: "no_change", reason: ctx.labels?.lang === "en" ? "The draft is back to its previous state." : "Bản nháp đã trở về trạng thái trước lượt sửa." });
        delete result.note;
        delete result.appliedCount;
        applied--;
      }
      for (const change of session.changes.filter(c => c.run === run)) change.status = "discarded";
      session.changes = session.changes.filter(c => c.run !== run);
    } else if (edits.length) history.turns.push(currentTurn);
    session.emit();
  }
  return { applied, skipped: session.skipped, changes: session.changes, aborted, warnings, results, session };
}

import { registeredPatterns, patternNodes, patternOutline, patternSlots } from "../../../shared/patterns";
import type { useEditor } from "../../context";
import type { EditorHost, Choice } from "../../core/host";
import { fromRich, inlineText, type BNode } from "../../core/model";
import { contentFromBlocks, splitContent } from "../../editor";
import type { Binding } from "../../ui/bindings";
import { aiControls, aiSafeAttrs } from "../controls";
import { aiWritten } from "../history";
import { aiOutline } from "../outline";
import { bindingCatalog, designCatalog, type BindingValues } from "./catalog";
import { withIds, type BlockIds } from "./checkpoints";
import { inlineMarks } from "./inline-marks";
import { chatText, type ChatKey } from "./text";

export type AiOp = { op: string; label: string; cssFiltered?: boolean; [key: string]: unknown };
export type RejectedOp = { index: number; label: string; reason: string };
/** Kết quả thật của từng lệnh — gửi lại máy chủ cho AI trong cùng vòng. */
export type OpResult = { index: number; ok: boolean; changed?: boolean; code?: "stale" | "declined" | "locked" | "device" | "uncertain"; reason?: string; note?: string; warnings?: string[]; ids?: string[]; appliedCount?: number };
export type AiOpStep = { index: number; total: number; label: string; status: "doing" | "done" | "skipped" | "paused"; reason?: string };
type Editor = ReturnType<typeof useEditor>;
type AiRunnerResult = { changes?: Array<{ blockId: string; status: "pending" | "kept" | "discarded" }>; applied: number; skipped: RejectedOp[]; aborted: boolean; warnings: string[]; results?: OpResult[] };
type AiHistory = { historyMark?: () => number; collapseHistory?: (mark: number) => void };
type AiBlockSpec = { type: string; children?: AiBlockSpec[] };
type AiBuildSpec = { parent?: string | null; index?: number; block: AiBlockSpec };
type AiOptions = { onStep: (step: AiOpStep) => void; signal: AbortSignal; fx?: false; conversation?: string; revision?: string; lang?: string };
type AiUi = {
  runAiOps?: (ops: unknown[], options: AiOptions) => Promise<AiRunnerResult>;
  runAiBuild?: (spec: AiBuildSpec, options: AiOptions) => Promise<AiRunnerResult & { session: unknown }>;
  setAiSession?: (session: unknown) => void;
  aiSession?: unknown;
  keepAiChanges?: (() => void) | null;
};

export function aiUi(ui: Editor["ui"]): AiUi {
  return ui as Editor["ui"] & AiUi;
}

export function aiHistory(editor: Editor): AiHistory {
  return editor.store as Editor["store"] & AiHistory;
}

export async function applyPostOps(editor: Editor, ops: AiOp[], options: AiOptions) {
  const ui = aiUi(editor.ui);
  if (ops.some((op) => op.op === "wrap" && typeof op.ref === "string") && ui.runAiOps) {
    const { store } = editor;
    const history = aiHistory(editor);
    const mark = history.historyMark?.();
    const refs = new Map<string, string>();
    const result = { applied: 0, changes: [] as NonNullable<AiRunnerResult["changes"]>, skipped: [] as RejectedOp[], warnings: [] as string[], aborted: false, results: [] as OpResult[] }; // aggregate the review changes across wrapped operations
    try {
      for (const [index, op] of ops.entries()) {
        if (options.signal.aborted) { result.aborted = true; break; }
        const wrappedId = op.op === "wrap" && Array.isArray(op.ids) ? op.ids[0] : undefined;
        const oldParent = typeof wrappedId === "string" ? store.locate(wrappedId)?.parent?.id : undefined;
        let resolved = op;
        if (op.op === "style" && typeof op.id === "string" && op.id.startsWith("$wrap:")) {
          const id = refs.get(op.id);
          if (!id) {
            result.skipped.push({ index, label: op.label, reason: chatText("aiChat.ops_reason_target", undefined, options.lang) });
            result.results.push({ index, ok: false, reason: chatText("aiChat.ops_reason_target", undefined, options.lang) });
            continue;
          }
          resolved = { ...op, id };
        }
        const step = await ui.runAiOps([resolved], {
          ...options, onStep: (event) => options.onStep({ ...event, ...(event.reason ? { reason: ownerReason(event.reason, options.lang) } : {}), index, total: ops.length }),
        });
        result.applied += step.applied;
        result.changes.push(...(step.changes ?? []));
        result.skipped.push(...step.skipped.map((entry) => ({ ...entry, reason: ownerReason(entry.reason, options.lang), index })));
        result.warnings.push(...step.warnings);
        result.results.push(...(step.results ?? []).map((entry) => ({ ...entry, index })));
        if (step.applied && typeof op.ref === "string" && typeof wrappedId === "string") {
          const parent = store.locate(wrappedId)?.parent;
          if (parent?.type === "group" && parent.id !== oldParent) refs.set(op.ref, parent.id);
        }
        if (step.aborted) { result.aborted = true; break; }
      }
    } finally {
      if (mark !== undefined) history.collapseHistory?.(mark);
    }
    return result;
  }
  const [op] = ops;
  const block = op?.block as AiBlockSpec | undefined;
  if (ops.length === 1 && op.op === "insert" && block?.children?.length
      && ui.runAiBuild && ui.setAiSession && !ui.aiSession) {
    const result = await ui.runAiBuild({ block, parent: op.parent as string | null, index: op.index as number }, {
      ...options, onStep: (event) => options.onStep({ ...event, ...(event.reason ? { reason: ownerReason(event.reason, options.lang) } : {}), index: 0, total: 1, label: op.label }),
    });
    if (result.applied > 0) ui.setAiSession(result.session);
    return { ...result, skipped: result.skipped.map((entry) => ({ ...entry, reason: ownerReason(entry.reason, options.lang), label: op.label })),
      results: [{ index: 0, ok: result.applied > 0, ...(result.applied > 0 ? {} : { reason: result.skipped[0]?.reason ?? "" }) }] };
  }
  const single = await ui.runAiOps?.(ops, { ...options, onStep: (event) => options.onStep({ ...event, ...(event.reason ? { reason: ownerReason(event.reason, options.lang) } : {}) }) });
  return single && { ...single, skipped: single.skipped.map((entry) => ({ ...entry, reason: ownerReason(entry.reason, options.lang) })) };
}

export type QueryCatalog = { postTypes: string[]; terms: Record<string, string[]>; labels: Record<string, Choice[]> };

export async function queryCatalog(host: EditorHost): Promise<QueryCatalog> {
  const [types, taxonomies] = await Promise.all([host.choices?.("postType"), host.choices?.("taxonomy")]);
  const all = await Promise.all((taxonomies ?? []).map(async ({ value }) =>
    [value, await host.choices?.("term", { taxonomy: value }) ?? []] as const));
  return {
    postTypes: (types ?? []).map(({ value }) => value),
    terms: Object.fromEntries(all.map(([name, terms]) => [name, terms.map(({ value }) => value)])),
    labels: Object.fromEntries(all),
  };
}

const PostFields: Record<string, string> = {
  postTitle: "title", postExcerpt: "excerpt", postDate: "date", postAuthor: "author",
  featuredImage: "featuredImage", postCommentsCount: "comments",
};
const SiteFields: Record<string, string> = { siteTitle: "title", siteTagline: "tagline", siteLogo: "logo" };

/** Bảng màu thương hiệu của theme (tên + mã) để "màu thương hiệu" / "màu chính" có giá trị cụ thể. */
export function brandColors(presets: unknown): Array<{ name: string; value: string }> {
  const colors = (presets as { colors?: Record<string, unknown> } | undefined)?.colors;
  if (!colors || typeof colors !== "object") return [];
  return Object.entries(colors).filter(([, value]) => typeof value === "string" && value.length <= 80)
    .slice(0, 24).map(([name, value]) => ({ name, value: value as string }));
}

type SelectedText = { id: string; from: number; to: number; text: string };

export function editorSelection(editor: Editor, docId: string) {
  const { store } = editor;
  const hasId = (id: string) => store.locate(id)?.docId === docId;
  const selectedText = (store as typeof store & { selectedText?: () => SelectedText[] }).selectedText?.() ?? [];
  return { text: selectedText.filter(part => hasId(part.id)), ids: store.currentIds.filter(hasId) };
}

export async function preparePostOps(
  editor: Editor, lang: string, values: BindingValues, query: QueryCatalog,
  blockStyles?: Record<string, Array<{ name: string }>>, message?: string, docId?: string, selected = true, captured?: ReturnType<typeof editorSelection>,
) {
  const { store, registry, host, ui } = editor;
  const state = store.getState();
  const root = state.docs[docId ?? state.rootId];
  const scope = selected ? captured ?? editorSelection(editor, root.id) : { ids: [], text: [] };
  const selection = [...new Set([...scope.text.map(part => part.id), ...scope.ids])].slice(0, 120);
  const textSelection = scope.text.slice(0, 40).map(part => ({ ...part, text: part.text.slice(0, 240) }));
  const catalog = designCatalog(lang, { types: registry.all(), scope: host.scope, hideControls: host.controls?.hide, blockStyles });
  const allowed = new Map(catalog.blocks.map((block) => [block.name, block]));
  const controlsByType = new Map<string, ReturnType<typeof aiControls>>();

  const written = aiWritten(store);
  const bindings = bindingCatalog(values);
  async function compact(block: BNode, path: number[]): Promise<unknown[]> {
    const type = allowed.get(block.type);
    if (!controlsByType.has(block.type)) {
      const controls = [...new Set([lang, "en", "vi"])].flatMap(locale => aiControls(registry, block.type, locale));
      controlsByType.set(block.type, [...new Map(controls.map(control => [JSON.stringify([control.key, control.label]), control])).values()]);
    }
    const attrs = Object.fromEntries(Object.entries(aiSafeAttrs(registry, block.type, block.attrs)).filter(([key, value]) =>
      !["style", "bindings", "metadata"].includes(key) && JSON.stringify(value) !== JSON.stringify(type?.attrs[key]?.default)));
    const bound = block.attrs.bindings as Record<string, Binding> | undefined;
    const resolved = Object.fromEntries((await Promise.all(Object.entries(bound ?? {}).map(async ([attr, binding]) =>
      [attr, await bindings.resolve(binding.source, binding.args ?? {})] as const))).filter(([, value]) => value !== undefined));
    const postField = PostFields[block.type];
    const siteField = SiteFields[block.type];
    const visibleField = postField === "featuredImage" || siteField === "logo" ? "src" : "content";
    if (resolved[visibleField] === undefined && (postField || siteField)) {
      const visible = postField ? await bindings.resolve("core/post", { field: postField })
        : await bindings.resolve("core/site", { field: siteField });
      if (visible !== undefined) resolved[visibleField] = visible;
    }
    const style = block.attrs.style as { hide?: string[] } | undefined;
    return [{
      id: block.id, type: block.type, path, attrs, style, text: (resolved.content || inlineText(block.inline)).slice(0, 320),
      ...(block.inline && { textLength: block.inline.reduce((size, node) => size + (node.type === "text" ? node.text?.length ?? 0 : 1), 0) }),
      ...(written.has(block.id) && { ai: true }), resolved, hidden: style?.hide, ...inlineMarks(block.inline),
      locked: {
        edit: !!editor.readOnly || store.modeOf(block.id) === "disabled",
        move: !store.canMove(block.id), remove: !store.canRemove(block.id), insert: !store.canInsertInto(block.id),
        contentOnly: store.isContentOnly(block.id),
      },
      layoutsHidden: registry.get(block.type)?.layoutsWhen?.(block.attrs) === false,
    }, ...(await Promise.all((block.content ?? []).map((child, index) => compact(child, [...path, index])))).flat()];
  }
  const patternTypes = (nodes: BNode[]): string[] => nodes.flatMap(node => [node.type, ...patternTypes(node.content ?? [])]);
  const patterns = registeredPatterns().map(pattern => ({ name: pattern.name, title: pattern.title,
    category: pattern.category, description: pattern.description, keywords: pattern.keywords, synced: pattern.synced || undefined, outline: patternOutline(pattern, 6000), slots: patternSlots(pattern),
    blocks: pattern.synced && pattern.ref ? ["syncedPattern"] : [...new Set(patternTypes(patternNodes(pattern).map(node => fromRich(node as unknown as Parameters<typeof fromRich>[0]))))] }));
  const [blocks, sources] = await Promise.all([
    Promise.all(root.blocks.map((block, index) => compact(block, [index]))).then((lists) => lists.flat()),
    bindings.catalog(),
  ]);
  return {
    snapshot: root.blocks,
    content: contentFromBlocks(root.blocks),
    context: { blocks, catalog: { ...catalog, patterns, blocks: catalog.blocks.map(block => ({ ...block, controls: controlsByType.get(block.name)?.map(({ key, label, target, state }) => ({ key, label, target, state })) })), sources, query, colors: brandColors(host.presets) }, selection, textSelection, device: ui.device, rootLocked: root.mode === "disabled" || !store.canInsertInto(null),
      // Dàn bài do chính trình soạn dựng: AI đọc cái này thay cho JSON khối
      outline: aiOutline(store, registry, { lang, message, selection }) },
  };
}

/** Dàn bài gọn của bài đang mở (khối đang chọn + khối được nhắc có thêm giá trị và các ô dùng được). */
export function editorOutline(editor: Editor, lang: string, message?: string, selected = true) {
  const { store, registry } = editor;
  const scope = selected ? editorSelection(editor, store.activeDocId) : { ids: [], text: [] };
  return aiOutline(store, registry, { lang, message, selection: [...new Set([...scope.text.map(part => part.id), ...scope.ids])] });
}

export function currentBlocks(editor: Editor, docId?: string) {
  const state = editor.store.getState();
  return state.docs[docId ?? state.rootId].blocks;
}

/** Nội dung canvas hiện tại dạng lưu được (để chụp mốc bản nháp). */
export function draftContent(editor: Editor, docId?: string) { return contentFromBlocks(currentBlocks(editor, docId)); }

export type DraftEdit = { title?: string; excerpt?: string; slug?: string; meta?: Record<string, unknown>; content?: unknown };

/** Gộp các `changes` (post.update) của AI thành một bản sửa duy nhất cho bản nháp đang mở; không tạo bộ thay đổi chờ duyệt. */
export function draftEdit(changes: Array<{ kind: string; after: unknown }>): DraftEdit {
  const edit: DraftEdit = {};
  for (const { kind, after } of changes) {
    if (kind !== "post.update" || !after || typeof after !== "object") continue;
    const a = after as Record<string, unknown>;
    for (const key of ["title", "excerpt", "slug"] as const) if (typeof a[key] === "string") edit[key] = a[key];
    if (a.meta && typeof a.meta === "object") edit.meta = { ...edit.meta, ...a.meta as Record<string, unknown> };
    if (a.content && typeof a.content === "object") edit.content = a.content;
  }
  return edit;
}

/** Thay toàn bộ nội dung trên canvas bằng nội dung mới trong MỘT bước hoàn tác (Ctrl+Z trả lại). */
export function applyPostContent(editor: Editor, content: unknown, docId?: string, ids?: BlockIds) {
  const { store } = editor;
  const history = aiHistory(editor);
  const root = docId ?? store.getState().rootId;
  const old = store.getState().docs[root].blocks.map((block) => block.id);
  const { blocks } = splitContent(content as never);
  if (ids) { store.commit(root, withIds(blocks, ids), { select: { ids: [], editing: null }, caret: null }); return; }
  const mark = history.historyMark?.();
  store.insert(root, null, 0, blocks);
  if (old.length) store.remove(old);
  if (mark !== undefined) history.collapseHistory?.(mark);
}

const TECH = /(?:^|[\s:(“"])[A-Za-z][\w-]*\.[\w.]+\s*:|^[A-Za-z][\w-]*\s*:\s/;
/** Lý do kỹ thuật từ trình soạn ("table.tableHeaderColor: cần là chữ") → câu cho chủ shop; lý do đã thân thiện giữ nguyên. */
export function ownerReason(reason: string, lang?: string): string {
  const body = reason.replace(/^(?:[A-Za-z][\w-]*\.[\w.]+|[A-Za-z]\w*):\s*/, "");
  if (body === reason && !TECH.test(reason) && !/[A-Za-z]\w*\.[A-Za-z]\w*/.test(reason)) return reason;
  const key: ChatKey = /dùng chung mọi khổ|one value for every device/.test(body) ? "aiChat.warn_not_per_device"
    : /dùng op riêng|không có$|không hợp lệ|bị lọc/.test(body) ? "aiChat.warn_unsupported"
    : /ngoài danh sách|chỉ nhận/.test(body) ? "aiChat.warn_choice"
    : "aiChat.warn_value";
  return chatText(key, undefined, lang);
}

/** Cảnh báo kỹ thuật của trình soạn ("Nhãn: table.tableHeaderColor: cần là chữ") → câu cho chủ shop, không lộ tên ô / mã. */
export function warningNote(warning: string, lang?: string): string {
  const m = /^(.*?):\s*(?:[A-Za-z][\w-]*\.[\w.]+|[A-Za-z]\w*):\s*(.+)$/.exec(warning);
  const label = (m?.[1] ?? "").trim();
  const text = ownerReason(m ? `x.y: ${m[2]}` : warning, lang);
  return label && !TECH.test(label) ? chatText("aiChat.ops_skipped", { label, reason: text }, lang) : text;
}

/** Lời trả lời đúng với kết quả áp thật ở trình soạn; null = áp đủ, giữ lời của AI. */
export function partialReply(result: { applied: number; skipped: unknown[]; warnings: string[] }, lang?: string): string | null {
  const dropped = result.skipped.length + result.warnings.length;
  if (!dropped) return null;
  return result.applied > 0 ? chatText("aiChat.reply_partial", { count: dropped }, lang) : chatText("aiChat.reply_none", undefined, lang);
}

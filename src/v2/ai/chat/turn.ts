/**
 * Một lượt trò chuyện, không React: gửi → nhận sự kiện → chạy lô lệnh trên khung soạn → trả biên nhận → ghi mốc hoàn tác; và quay lại.
 * Trạng thái hiện ra đi qua `set`; thứ sống qua nhiều lượt nằm trong `memory`.
 */
import type { useEditor } from "../../context";
import { commandActivity, guessActivity, type Activity } from "./activity";
import type { BindingValues } from "./catalog";
import { draftSig, planDraftRewind, saveCheckpoints, type CheckpointMap } from "./checkpoints";
import { restoreDraft, snapshotDraft, type DraftScope } from "./draft";
import { blockText, type EditorDecision, type TrackedOps } from "./learning";
import { aiUi, currentBlocks, draftEdit, editorOutline, editorSelection, preparePostOps, queryCatalog, warningNote, type AiOpStep, type OpResult } from "./ops";
import type { AiChatEvent, AiChatMessage, AiChatPort, AiChatRewind } from "./port";
import {
  batchReceiptResults, canApplyEditorBatch, canRebaseTextCommand, isCurrentDraft, readBatchCheckpoint, unchangedDraftFields,
  type BatchCheckpoint, type EditorBatch, type EditorReceipt,
} from "./safety";
import { chatText } from "./text";

type Editor = ReturnType<typeof useEditor>;
export type AiChatFailure = { message: string; reason: string; limit?: boolean };
export type AiChatEstimate = { estimatedVnd: number; estimatedSeconds: number; limitVnd: number };

export interface AiChatState {
  messages: AiChatMessage[];
  conversationId: number | null;
  text: string;
  busy: boolean;
  /** Câu trả lời đang về (stream). */
  live: string;
  /** Máy chủ đang làm gì trước chữ đầu tiên. */
  stage: string;
  progressLabel: string;
  estimate: AiChatEstimate | null;
  step: string;
  /** Việc đoán từ câu hỏi (trước lệnh đầu) + lúc đặt. */
  guess: { activity: Activity; at: number } | null;
  /** Lần gửi vừa bị dừng hoặc lỗi. */
  failed: AiChatFailure | null;
  /** Câu đang chờ người dùng đồng ý trước khi gửi. */
  asking: string | null;
  consent: unknown;
  researchCount: number | null;
  plan: { steps: string[]; at: number } | null;
}
export type AiChatSet = (patch: Partial<AiChatState> | ((state: AiChatState) => Partial<AiChatState>)) => void;

export interface AiChatMemory {
  session: string | null;
  abort: AbortController | null;
  /** Giá trị TRƯỚC của các lượt AI đã sửa (AI tra khi "trả lại màu cũ"). */
  previous: Array<{ turn: number; changes: unknown[] }>;
  checkpoints: CheckpointMap;
  tracked: TrackedOps[];
}
type FieldValues = { meta?: Record<string, unknown> };
/** The value each field had before this turn changed it. */
export const changedFields = <T extends FieldValues>(before: T, after: Partial<T>) => [
  ...Object.keys(after).filter(key => key !== "meta").map(key => ({ field: key, before: before[key as keyof T] ?? "" })),
  ...Object.keys(after.meta ?? {}).map(key => ({ field: `meta.${key}`, before: before.meta?.[key] ?? "" })),
];

export const createChatMemory = (): AiChatMemory => ({ session: null, abort: null, previous: [], checkpoints: {}, tracked: [] });

export interface AiChatContext {
  editor: Editor;
  /** Cổng nối mới nhất (nơi dùng dựng lại mỗi lần vẽ). */
  port(): AiChatPort | undefined;
  /** Tài liệu gốc của khung chat; `multiDocument` thì là tài liệu đang sửa. */
  docId: string;
  lang: string;
  blockValues?: BindingValues;
  blockStyles?: Record<string, Array<{ name: string }>>;
  wholePage?: boolean;
  storage: Storage;
  memory: AiChatMemory;
  set: AiChatSet;
  /** Gọi lúc bắt đầu chạy; hàm trả về chạy khi lượt kết thúc. */
  onTurn?(): (() => void) | void;
}

export const batchPrefix = (port: AiChatPort) => `${port.storageKey}:exec:`;
export const checkpointKey = (port: AiChatPort) => `${port.storageKey}-cp`;

/** Biên nhận chưa gửi được (mất mạng, tải lại trang giữa chừng) thì gửi lại; mốc hết hạn thì bỏ. */
export async function retryReceipts(storage: Storage, port: AiChatPort) {
  const prefix = batchPrefix(port);
  const keys = Array.from({ length: storage.length }, (_, index) => storage.key(index)!).filter(key => key.startsWith(prefix));
  for (const storageKey of keys) {
    const entry = readBatchCheckpoint(storage, storageKey);
    if (!entry) { storage.removeItem(storageKey); continue; }
    if (entry.receipt && !entry.acknowledged) {
      try {
        await port.receipt(entry.receipt, AbortSignal.timeout(5000));
        storage.setItem(storageKey, JSON.stringify({ ...entry, acknowledged: true }));
      } catch { /* Keep the receipt for the next retry. */ }
    }
  }
}

function scopeOf(ctx: AiChatContext, port: AiChatPort): DraftScope {
  // Ô ngoài khối đọc qua cổng mới nhất: người dùng có thể sửa trong lúc AI đang làm
  const fields: AiChatPort["fields"] = {
    read: () => ctx.port()?.fields?.read?.(),
    restore: (value) => ctx.port()?.fields?.restore?.(value),
  };
  return { editor: ctx.editor, port: { ...port, fields }, docId: ctx.docId, canvas: !!ctx.blockValues, lang: ctx.lang };
}

function persistCheckpoints(ctx: AiChatContext, port: AiChatPort) {
  try { ctx.memory.checkpoints = saveCheckpoints(ctx.storage, checkpointKey(port), ctx.memory.checkpoints); } catch { /* bỏ qua */ }
}

export async function sendTurn(ctx: AiChatContext, current: Pick<AiChatState, "messages" | "conversationId">, message: string, research?: boolean) {
  const { editor, memory, set, storage, lang } = ctx;
  const port = ctx.port();
  const msgs = current.messages;
  const say = (key: Parameters<typeof chatText>[0], vars?: Record<string, string | number>) => chatText(key, vars, lang);
  message = message.trim();
  if (!message || memory.abort || !port) return;
  const last = msgs.at(-1);
  const retry = last?.role === "user" && last.id === undefined && last.text === message;
  const turns = retry ? msgs.slice(0, -1) : msgs;
  const input = port.prepare?.(message, research) ?? {};
  const history = turns.map((turn) => ({ role: turn.role, text: port.historyText?.(turn) ?? turn.text }));
  if (!retry) set((s) => ({ messages: [...s.messages, { role: "user", text: message, at: Date.now(), ...(input.files?.length ? { files: input.files } : {}) }] }));
  // Việc cần hỏi trước (ước tính + 2 nút) rồi mới chạy
  if (input.consent !== undefined) { set({ consent: input.consent, text: "", failed: null, asking: message }); return; }
  set({ asking: null, researchCount: null, text: "", busy: true, live: "", stage: "", step: "", progressLabel: "",
    guess: { activity: guessActivity(message), at: Date.now() }, estimate: null, failed: null });
  const ctrl = new AbortController(); memory.abort = ctrl;
  let streamed = "";
  let beforeOps: unknown[] = [];
  let fileNotes: string[] = [];
  port.focus?.(message);
  const root = port.multiDocument ? editor.store.activeDocId : ctx.docId;
  const sentDoc = port.multiDocument ? editor.store.doc(root) ?? undefined : undefined;
  const blocksNow = () => currentBlocks(editor, root);
  const scope = scopeOf(ctx, port);
  const before = snapshotDraft(scope, root);
  const scopeAtSend = editorSelection(editor, root);
  const extra = port.extra?.start();
  const initialBlocks = blocksNow();
  const revision = crypto.randomUUID().replaceAll("-", "");
  memory.session ??= crypto.randomUUID().replaceAll("-", "");
  const sessionId = memory.session;
  let locallyApplied = false;
  let observedBlocks = initialBlocks;
  let observedDoc = editor.store.activeDocId;
  let stale = false;
  let applying = false;
  let ranCommands = false;
  /** Chữ tiến độ do máy chủ gửi (bài dài / tìm nguồn) giữ nguyên khi chữ trả lời chảy; chữ tự đặt thì nhường cho "Đang viết câu trả lời…". */
  let serverLabel = false;
  const unsubscribe = editor.store.subscribe(() => {
    const blocks = blocksNow();
    const doc = editor.store.activeDocId;
    if (!applying && (observedBlocks !== blocks || observedDoc !== doc)) stale = true;
    observedBlocks = blocks;
    observedDoc = doc;
  });
  const finishTurn = ctx.onTurn?.();
  try {
    let result: AiChatEvent | null = null;
    let error = "", limit = false;
    let prepared: Awaited<ReturnType<typeof preparePostOps>> | undefined;
    if (ctx.blockValues && aiUi(editor.ui).runAiOps && editor.store.activeDocId === root) {
      set({ stage: "reading" });
      const query = await queryCatalog(editor.host);
      prepared = await preparePostOps(editor, lang, ctx.blockValues, query, ctx.blockStyles, message, root, !ctx.wholePage, scopeAtSend);
    }
    if (ctrl.signal.aborted) throw new DOMException("Aborted", "AbortError");
    // Plan 78: máy chủ gửi lệnh {exec} giữa chừng → trình soạn chạy ngay (như người bấm) → trả kết quả thật cho AI trong cùng vòng
    const ran = { applied: 0, changes: [] as EditorDecision[], warnings: [] as string[], before: blockText(initialBlocks) };
    const expected = { blocks: prepared?.snapshot };
    let execs = Promise.resolve();
    let researchConsent: unknown;
    const runExec = async (exec: EditorBatch) => {
      if (exec.session !== sessionId || exec.revision !== revision || ctrl.signal.aborted) return;
      const storageKey = batchPrefix(port) + exec.id;
      const pending = readBatchCheckpoint(storage, storageKey);
      if (pending) {
        await retryReceipts(storage, port);
        return;
      }
      if (exec.commands[0]?.op === "field.check") {
        // Hỏi thử chính nơi dùng: với giá trị AI định điền thì còn chê gì; bản nháp chưa đổi
        const checks = await ctx.port()?.fields?.check?.(exec.commands[0].values as Record<string, unknown>).catch(() => undefined);
        const receipt = { id: exec.id, session: exec.session, revision: exec.revision, results: [{ index: 0, ok: true, changed: false }], outline: JSON.stringify((checks ?? []).slice(0, 30)) };
        await port.receipt(receipt, AbortSignal.timeout(5000));
        return;
      }
      const currentDoc = editor.store.doc(root) ? root : null;
      const canRun = canApplyEditorBatch(ctrl.signal, exec.expiresAt) && currentDoc === editor.store.activeDocId;
      const unchanged = !stale && prepared?.snapshot === initialBlocks
        && isCurrentDraft(expected.blocks, blocksNow(), currentDoc, editor.store.activeDocId);
      const commandAllowed = (command: EditorBatch["commands"][number]) => unchanged ||
        (canRebaseTextCommand(command, prepared?.context.textSelection ?? [])
          && typeof command.id === "string" && editor.store.locate(command.id)?.docId === currentDoc);
      const failures = (reason: string, code?: OpResult["code"]) =>
        exec.commands.map((_, index) => ({ index, ok: false, reason, code }));
      const checkpoint: BatchCheckpoint = { before: snapshotDraft(scope, root), expires: Date.now() + 14 * 60_000 };
      let results: OpResult[];
      if (!canRun || !exec.commands.some(commandAllowed)) results = failures(say("aiChat.ops_stale"), "stale");
      else {
        const beforeBatch = blocksNow();
        ranCommands = true;
        const first = commandActivity(exec.commands[0]);
        set({ stage: "applying", guess: null, step: say(first.key, first.vars) });
        try {
          storage.setItem(storageKey, JSON.stringify(checkpoint));
          applying = true;
          const isExtra = (command: EditorBatch["commands"][number]) => !!port.extra?.handles(command);
          const canvasCommands = exec.commands.flatMap((command, index) => isExtra(command) || !commandAllowed(command) ? [] : [{ command, index }]);
          const extraResults: OpResult[] = [];
          for (const [index, command] of exec.commands.entries()) {
            if (!extra || !isExtra(command) || !commandAllowed(command)) continue;
            const result = extra.runExtra(command, index);
            extraResults.push(result === "stale" ? { index, ok: false, code: "stale", reason: say("aiChat.ops_stale") } : result);
          }
          const execution = canvasCommands.length ? aiUi(editor.ui).runAiOps?.(canvasCommands.map(({ command }) => command), {
            onStep: (event: AiOpStep) => {
              if (event.status === "done" || event.status === "skipped") return;
              const activity = commandActivity(canvasCommands[event.index]?.command);
              set({ step: event.status === "paused" ? say("aiChat.ops_paused") : say(activity.key, activity.vars) });
            },
            signal: ctrl.signal, conversation: sessionId, revision,
          }) : undefined;
          // Trình soạn đo lại trang giữa các lệnh nên AI còn ghi tiếp sau lần chờ đầu: tắt cờ ở đây là coi việc của AI như người dùng sửa tay,
          // mọi vòng sửa sau bị từ chối và không có mốc để hoàn tác. Cờ chỉ tắt ở finally.
          const applied = await execution;
          const byIndex = new Map([...extraResults, ...(applied?.results ?? []).map(result => ({ ...result, index: canvasCommands[result.index].index }))].map(result => [result.index, result]));
          const lastEdit = [...byIndex.values()].filter(result => result.ok).at(-1);
          const id = lastEdit?.ids?.[0] ?? (lastEdit && exec.commands[lastEdit.index]?.id);
          if (typeof id === "string") requestAnimationFrame(() => {
            editor.ui.canvasDoc?.querySelector(`[data-ecx-block="${CSS.escape(id)}"]`)?.scrollIntoView({ block: "nearest" });
          });
          locallyApplied ||= extraResults.some(result => result.ok);
          results = failures(say("aiChat.ops_unavailable")).map(failure => byIndex.get(failure.index) ??
            (commandAllowed(exec.commands[failure.index]) ? failure : { ...failure, code: "stale", reason: say("aiChat.ops_stale") }));
          if (canvasCommands.length && !applied?.results?.length && beforeBatch !== blocksNow())
            results = failures(say("aiChat.ops_applied_local"), "uncertain");
          if (applied) {
            ran.applied += applied.applied;
            ran.changes.push(...((applied.changes ?? []) as EditorDecision[]));
            ran.warnings.push(...applied.warnings);
          }
        } catch {
          results = beforeBatch === blocksNow() ? failures(say("aiChat.ops_failed"))
            : failures(say("aiChat.ops_applied_local"), "uncertain");
        }
        finally {
          applying = false;
          expected.blocks = blocksNow();
          locallyApplied ||= beforeBatch !== expected.blocks;
          set({ stage: "applying" });
        }
      }
      const receipt: EditorReceipt = { id: exec.id, session: exec.session, revision: exec.revision, results: batchReceiptResults(exec.commands, results),
        outline: editorOutline(editor, lang, message).slice(0, 12_000),
        netUnchanged: !stale && results.every(row => row.code !== "uncertain" && row.code !== "stale")
          ? JSON.stringify(blocksNow()) === JSON.stringify(initialBlocks) && (extra?.unchanged() ?? true)
          : undefined };
      try {
        storage.setItem(storageKey, JSON.stringify({ ...checkpoint, receipt }));
        await retryReceipts(storage, port);
      } catch {
        await port.receipt(receipt, AbortSignal.timeout(5000));
      }
    };
    const described = await ctx.port()?.fields?.describe?.();
    try {
      await port.send({ message, history, research, conversationId: current.conversationId, doc: sentDoc, payload: input.payload,
        draft: { title: before.fields.title, excerpt: before.fields.excerpt, ...described },
        editor: prepared ? { ...prepared.context, session: sessionId, revision, previous: memory.previous.slice(-20) } : undefined }, (ev) => {
        if (ctrl.signal.aborted) return;
        if (ev.exec) { const exec = ev.exec; execs = execs.then(() => runExec(exec)); void execs.catch(() => undefined); }
        else if (ev.researchProgress) {
          const progress = ev.researchProgress;
          serverLabel = true;
          set({ stage: progress.stage, researchCount: progress.count ?? null, guess: null, progressLabel: typeof progress.label === "string" ? progress.label : "" });
          const estimate = progress.estimate;
          if (estimate && Number.isFinite(estimate.estimatedVnd) && Number.isFinite(estimate.estimatedSeconds) && Number.isFinite(estimate.limitVnd))
            set({ estimate });
        }
        else if (typeof ev.stage === "string") {
          serverLabel = false;
          set({ stage: ev.stage });
          if (ev.stage === "tool") set({ guess: null, progressLabel: say("aiChat.stage_tool") });
          else if (ev.stage === "sources") set({ guess: null, progressLabel: say("aiChat.stage_sources") });
          else if (ev.stage === "asking" && ranCommands) set({ step: "", guess: null, progressLabel: say("aiChat.stage_followup") });
        }
        else if (ev.reset || typeof ev.delta === "string") {
          streamed = ev.reset ? "" : streamed + ev.delta;
          set(serverLabel ? { live: streamed } : { live: streamed, progressLabel: "" });
        }
        else if (ev.done) { fileNotes = Array.isArray(ev.fileNotes) ? ev.fileNotes : []; researchConsent = ev.researchConsent ?? undefined; beforeOps = Array.isArray(ev.before) ? ev.before : []; result = ev; }
        else if (ev.plan) set({ plan: ev.plan });
        else if (typeof ev.error === "string") { error = ev.error; limit = ev.limit === true; }
      }, ctrl.signal);
    } finally { await execs; }
    if (researchConsent) {
      set({ consent: researchConsent, asking: message });
      return;
    }
    if (error || !result) throw Object.assign(new Error(error), { limit });
    const r = result as AiChatEvent;
    const conversationId: number | null = r.conversationId ?? null;
    const userMessageId: number | null = r.userMessageId ?? null;
    input.sent?.();
    if (conversationId) set({ conversationId });
    const notes = [...new Set([...fileNotes, ...ran.warnings.map(warning => warningNote(warning, lang))])];
    const addNotes = (more: string[]) => {
      if (more.length) set((s) => ({ messages: s.messages.map((msg, index) => index === s.messages.length - 1
        ? { ...msg, notes: [...new Set([...(msg.notes ?? []), ...more])] } : msg) }));
    };
    const extras = port.replyExtras?.(r);
    set((s) => ({ live: "", messages: [...s.messages.map((x, k) => k === s.messages.length - 1 && userMessageId ? { ...x, id: userMessageId } : x),
      { role: "assistant", text: r.reply ?? "", notes, at: Date.now(), ...extras }] }));
    extra?.finish();
    const learning: TrackedOps | null = r.learn && conversationId && userMessageId ? {
      conversationId, messageId: userMessageId,
      changes: new Set(), discarded: new Set(), text: new Map(), reported: new Set(), send: port.feedback,
    } : null;
    const track = (beforeText: Map<string, string> | undefined, changes: EditorDecision[]) => {
      if (!learning || !beforeText) return;
      const after = blockText(blocksNow());
      const changeIds = new Set(changes.filter(change => change.status !== "discarded").map(change => change.blockId));
      for (const change of changes) {
        if (!memory.tracked.some(batch => batch !== learning && batch.changes.has(change))) learning.changes.add(change);
      }
      for (const [id, generated] of after) {
        if (generated === beforeText.get(id)) continue;
        let owner: string | undefined = id;
        while (owner && !changeIds.has(owner)) owner = editor.store.locate(owner)?.parent?.id;
        if (!owner) continue;
        for (const batch of memory.tracked) if (batch !== learning) batch.text.delete(id);
        const original = learning.text.get(id);
        learning.text.set(id, { before: original ? original.before : beforeText.get(id), generated, owner });
      }
      if (!memory.tracked.includes(learning)) memory.tracked.push(learning);
    };
    if (ran.applied > 0) {
      if (beforeOps.length) memory.previous.push({ turn: memory.previous.length + 1, changes: beforeOps });
      track(ran.before, ran.changes);
    }
    const after = snapshotDraft(scope, root);
    const original = after.fields;
    const edit = draftEdit(r.changes ?? []);
    if (edit.meta && described) {
      const filled = ctx.port()?.fields?.fill?.(original.meta, edit.meta, described, before.fields.meta);
      if (filled) {
        edit.meta = filled.meta;
        if (filled.stale.length) addNotes([say("aiChat.fields_stale")]);
        if (filled.refused.length) addNotes([say("aiChat.fields_refused", { fields: [...new Set(filled.refused)].join(", ") })]);
      }
    }
    const { fields, conflict } = unchangedDraftFields(edit, described ? { ...before.fields, meta: original.meta } : before.fields, original);
    if (!ctrl.signal.aborted && Object.keys(fields).length) {
      ctx.port()?.fields?.write?.(fields);
      // "Put the old title back" in a later message: the AI gets the value a field had, as it does for blocks
      const changes = changedFields(original, fields);
      if (changes.length) memory.previous.push({ turn: memory.previous.length + 1, changes });
    }
    if (conflict) addNotes([say("aiChat.fields_stale")]);
    if (userMessageId && !stale && !ctrl.signal.aborted) {
      memory.checkpoints[String(userMessageId)] = {
        before: { ...before, fields: port.multiDocument ? before.fields : original },
        afterSig: draftSig({ ...after, fields: { ...original, ...fields, meta: { ...original.meta, ...fields.meta } } }),
      };
      persistCheckpoints(ctx, port);
    }
  } catch (e) {
    const stopped = ctrl.signal.aborted || (e as Error).name === "AbortError";
    if (locallyApplied) {
      // Máy chủ chưa kịp cấp mã cho tin này: mã lẻ (tin trước + 0,01) để vẫn hoàn tác được phần đã làm
      const localId = Math.max(0, ...msgs.map((m) => m.id ?? 0)) + 0.01;
      if (!stale) { memory.checkpoints[String(localId)] = { before, afterSig: draftSig(snapshotDraft(scope, root)) }; persistCheckpoints(ctx, port); }
      set((s) => ({ messages: [...s.messages.map((m, k) => k === s.messages.length - 1 && !stale ? { ...m, id: localId } : m),
        { role: "assistant", text: [say("aiChat.ops_applied_local"), stopped ? "" : (e as Error).message].filter(Boolean).join(" "), at: Date.now() }] }));
    } else if ((e as { limit?: boolean }).limit) {
      // Hết lượt: gửi lại cũng vô ích → trả câu vừa gõ về ô chat, chỉ đường tăng lượt
      set({ messages: turns, text: message, failed: { message, reason: say("aiChat.limit_reached"), limit: true } });
    } else set({ failed: { message, reason: stopped ? say("aiChat.stopped") : (e as Error).message } });
  }
  finally {
    unsubscribe();
    set({ busy: false, live: "", stage: "", step: "", plan: null });
    if (memory.abort === ctrl) memory.abort = null;
    finishTurn?.();
  }
}

/** "Trả lời lại" tin thứ `i`: quay lại tin người dùng ngay trước, rồi gửi lại với lịch sử và mã hội thoại SAU khi quay lại (`current` đọc mỗi lần). */
export async function regenerateTurn(ctx: AiChatContext, current: () => Pick<AiChatState, "messages" | "conversationId" | "busy">, i: number) {
  const original = current().messages[i - 1]?.text;
  if (original && await rewindTurn(ctx, current(), i - 1)) await sendTurn(ctx, current(), original);
}

/** Hoàn tác từ tin thứ `i`: gỡ đúng thay đổi của chính tin được bấm và các tin sau nó, rồi ẩn chúng. */
export async function rewindTurn(ctx: AiChatContext, current: Pick<AiChatState, "messages" | "conversationId" | "busy">, i: number) {
  const port = ctx.port();
  const msgs = current.messages;
  const id = msgs[i]?.id;
  if (!port || current.busy || !id) return false;
  // Tin bị ngắt giữa chừng chỉ có ở máy này: máy chủ quay lại từ tin đầu tiên nó biết (nếu có)
  const known = port.rewind ? msgs.slice(i).find((m) => m.id && Number.isInteger(m.id))?.id : undefined;
  if (known && !current.conversationId) return false;
  try {
    const plan: AiChatRewind = known ? await port.rewind!(current.conversationId!, known, false) : { willUndo: [], willReject: [] };
    if (port.confirmRewind && !await port.confirmRewind(plan)) return false;
    if (known) {
      const res = await port.rewind!(current.conversationId!, known, true);
      if (!res.done) { port.notify?.("error", res.error ?? ""); return false; }
    }
    const scope = scopeOf(ctx, port);
    const draftPlan = planDraftRewind(msgs, i, true, ctx.memory.checkpoints, snapshotDraft(scope, ctx.docId));
    ctx.set((s) => ({ messages: s.messages.slice(0, i), failed: null }));
    if (plan.willUndo.length > 0) port.applied?.();
    restoreDraft(scope, draftPlan);
    ctx.memory.previous = []; // giá trị "trước" của các lượt đã quay lại không còn đúng: đừng đưa cho AI
    return true;
  } catch (e) { port.notify?.("error", (e as Error).message); return false; }
}

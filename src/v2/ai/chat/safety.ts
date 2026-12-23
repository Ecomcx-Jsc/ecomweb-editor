import type { DraftFields, DraftState } from "./checkpoints";
import type { AiOp, DraftEdit, OpResult } from "./ops";

export type EditorBatch = { id: string; session: string; revision: string; expiresAt: number; commands: AiOp[] };
type ReceiptRow = OpResult & { repeat?: number };
export type EditorReceipt = Pick<EditorBatch, "id" | "session" | "revision"> & { results: ReceiptRow[]; outline: string; netUnchanged?: boolean };
export type BatchCheckpoint = { before: DraftState; expires: number; receipt?: EditorReceipt; acknowledged?: boolean };

export function isCurrentDraft<T>(expected: T, current: T, root: string | null, active: string | null) {
  return root !== null && root === active && expected === current;
}

export function canApplyEditorBatch(signal: AbortSignal, expiresAt: number) {
  return !signal.aborted && Date.now() < expiresAt;
}

export function canRebaseTextCommand(command: AiOp, selection: ReadonlyArray<{ id: string; from: number; to: number; text: string }>) {
  if ((command.op !== "mark.apply" && command.op !== "text.replace") || typeof command.find !== "string") return false;
  const range = command.range as { from?: unknown; to?: unknown } | undefined;
  return selection.some(part => part.id === command.id && part.from === range?.from && part.to === range?.to
    && part.text.length === part.to - part.from && part.text === command.find);
}

export function unchangedDraftFields(edit: DraftEdit, before: DraftFields, current: DraftFields) {
  const fields: DraftEdit = {};
  let conflict = false;
  for (const key of ["title", "excerpt", "slug"] as const) {
    if (edit[key] === undefined) continue;
    if (current[key] === before[key]) fields[key] = edit[key];
    else conflict = true;
  }
  for (const [key, value] of Object.entries(edit.meta ?? {})) {
    if (JSON.stringify(current.meta[key]) === JSON.stringify(before.meta[key])) {
      fields.meta ??= Object.create(null) as Record<string, unknown>;
      fields.meta[key] = value;
    } else conflict = true;
  }
  return { fields, conflict };
}

export function receiptResult(result: OpResult): OpResult {
  const reason = result.reason?.slice(0, 512);
  const code = result.code ?? (reason && /đang khoá|đang khóa|\blocked\b/i.test(reason) ? "locked"
    : reason && /dùng chung mọi khổ|one value for every device/i.test(reason) ? "device" : undefined);
  return { index: result.index, ...(result.ids?.length ? { ids: result.ids.slice(0, 30) } : {}), ok: result.ok, changed: result.changed, code, reason, appliedCount: result.appliedCount, note: result.note?.slice(0, 512),
    warnings: result.warnings?.slice(0, 4).map(warning => warning.slice(0, 160)) };
}

/** Adjacent successful scalar commands with the same effect share a receipt row. */
export function batchReceiptResults(commands: AiOp[], results: OpResult[]): ReceiptRow[] {
  const compact: ReceiptRow[] = [];
  let previousKey: string | undefined;
  for (const result of results) {
    const command = commands[result.index];
    const row = receiptResult(command?.op === "block.transform" ? result : { ...result, ids: undefined });
    const previous = compact.at(-1);
    const key = command?.op === "block.set" && typeof command.id === "string" && row.ok
      && !command.ids && !command.values && !command.ramp && !command.cycle
      ? JSON.stringify([command.control, command.value, command.device, command.state, row.note, row.warnings, row.appliedCount, row.changed]) : undefined;
    if (key !== undefined && key === previousKey && previous && previous.index + (previous.repeat ?? 1) === row.index)
      previous.repeat = (previous.repeat ?? 1) + 1;
    else compact.push(row);
    previousKey = key;
  }
  return compact;
}

export function readBatchCheckpoint(storage: Pick<Storage, "getItem">, key: string): BatchCheckpoint | null {
  try {
    const checkpoint = JSON.parse(storage.getItem(key) ?? "null") as BatchCheckpoint | null;
    return checkpoint && checkpoint.expires > Date.now() ? checkpoint : null;
  } catch { return null; }
}

/** Mốc bản nháp theo từng tin nhắn của chat trình soạn: "Quay lại đến đây" trả canvas + tiêu đề / tóm tắt / slug / SEO về đúng lúc trước tin đó. */
export type BlockIds = Array<[string, BlockIds]>;
type IdBlock = { id: string; content?: IdBlock[] };
/** Mã khối của mốc: nội dung lưu không mang mã, trả mốc mà đổi mã thì mất dấu "AI đã đổi" của các tin trước. */
export const blockIds = (blocks: IdBlock[]): BlockIds => blocks.map((b) => [b.id, blockIds(b.content ?? [])]);
export const withIds = <T extends IdBlock>(blocks: T[], ids: BlockIds): T[] => blocks.map((b, i) => ids[i]
  ? { ...b, id: ids[i][0], ...(b.content ? { content: withIds(b.content, ids[i][1]) } : {}) } : b);

export interface DraftFields { title: string; excerpt: string; slug: string; meta: Record<string, unknown> }
export interface DraftState { content: unknown; /** Mã khối của `content` (BlockIds). */ ids?: BlockIds; fields: DraftFields }
export interface Checkpoint { before: DraftState; /** Dấu vân bản nháp lúc chat xong lượt đó (để biết người dùng có sửa thêm ngoài chat không). */ afterSig?: string }
export type CheckpointMap = Record<string, Checkpoint>;

export const draftSig = (s: DraftState): string => JSON.stringify([s.content, s.fields.title, s.fields.excerpt, s.fields.slug, s.fields.meta]);
const MAX = 12;

export function loadCheckpoints(storage: Pick<Storage, "getItem">, key: string): CheckpointMap {
  try { const v = JSON.parse(storage.getItem(key) ?? "{}"); return v && typeof v === "object" ? v : {}; } catch { return {}; }
}
/** Giữ MAX mốc mới nhất; bộ nhớ đầy → bỏ mốc cũ dần, không bao giờ ném lỗi. */
export function saveCheckpoints(storage: Pick<Storage, "setItem" | "removeItem">, key: string, map: CheckpointMap): CheckpointMap {
  let ids = Object.keys(map).sort((a, b) => Number(a) - Number(b)).slice(-MAX);
  for (;;) {
    const next = Object.fromEntries(ids.map((id) => [id, map[id]]));
    try { if (ids.length) storage.setItem(key, JSON.stringify(next)); else storage.removeItem(key); return next; }
    catch { if (!ids.length) return {}; ids = ids.slice(1); }
  }
}

/**
 * Tin cần lấy mốc khi quay lại tại tin `i`: `inclusive` → chính tin người dùng `i`; ngược lại → tin người dùng đầu tiên SAU `i`.
 * `none` = không có gì sau mốc (bản nháp đang đúng ở mốc rồi).
 */
export function rewindTarget(msgs: Array<{ id?: number; role: string }>, i: number, inclusive: boolean): { id: number } | "none" | "missing" {
  const j = inclusive ? i : msgs.findIndex((m, k) => k > i && m.role === "user");
  if (j < 0 || !msgs[j] || msgs[j].role !== "user") return inclusive ? "missing" : "none";
  return msgs[j].id === undefined ? "missing" : { id: msgs[j].id! };
}

export type RewindDraftPlan = { action: "none" } | { action: "missing" } | { action: "restore"; state: DraftState; exact: boolean };
/** exact=false khi bản nháp hiện tại khác bản lúc chat xong (đã sửa thêm ngoài chat) → vẫn trả về mốc nhưng phải báo rõ. */
export function planDraftRewind(msgs: Array<{ id?: number; role: string }>, i: number, inclusive: boolean, map: CheckpointMap, current: DraftState): RewindDraftPlan {
  const target = rewindTarget(msgs, i, inclusive);
  if (target === "none") return { action: "none" };
  if (target === "missing") return { action: "missing" };
  const cp = map[String(target.id)];
  if (!cp) return { action: "missing" };
  // mốc của tin NGAY SAU: dấu vân sau lượt trước = bản nháp hiện tại nếu chưa ai sửa thêm
  const last = Object.keys(map).map(Number).sort((a, b) => a - b).at(-1);
  const lastSig = last !== undefined ? map[String(last)]?.afterSig : undefined;
  return { action: "restore", state: cp.before, exact: lastSig === undefined || lastSig === draftSig(current) };
}

/** Lượt này có làm bản nháp khác đi không (câu hỏi thường cũng có mốc nhưng không có gì để hoàn tác). */
export const turnChangedDraft = (map: CheckpointMap, id?: number): boolean => {
  const cp = id === undefined ? undefined : map[String(id)];
  return !!cp && draftSig(cp.before) !== cp.afterSig;
};

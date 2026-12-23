/**
 * Cổng nối AI: những gì NƠI DÙNG đưa cho khung chat. Trình soạn không biết phía sau là máy chủ nào, quyền nào, loại tài liệu nào.
 * Không có cổng thì khung chat không chạy.
 */
import type { DraftFields } from "./checkpoints";
import type { AiOp, DraftEdit, OpResult } from "./ops";
import type { EditorReceipt } from "./safety";

export interface AiChatMessage {
  id?: number; at?: number; role: "user" | "assistant"; text: string;
  /** Tệp gửi kèm (nơi dùng quyết định hình dạng, ít nhất có tên). */
  files?: Array<{ name: string }>;
  notes?: string[];
}

export interface AiChatRequest {
  message: string;
  history: Array<{ role: AiChatMessage["role"]; text: string }>;
  research?: boolean;
  conversationId: number | null;
  /** Ô ngoài khối lúc gửi: tiêu đề, tóm tắt và phần `fields.describe()` trả. */
  draft: Record<string, unknown>;
  /** Dàn bài, danh sách khối, mã phiên; không có khi khung soạn không mở. */
  editor?: Record<string, unknown>;
  /** Tài liệu đang gửi (chỉ khi `multiDocument`). */
  doc?: { kind?: string; ref?: unknown };
  /** Phần thêm của lượt này do `prepare()` đưa (tệp, ảnh…). */
  payload?: Record<string, unknown>;
}

/** Sự kiện đang chảy về: exec, researchProgress, stage, delta, reset, done, plan, error, limit. */
export type AiChatEvent = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export interface AiChatTurnInput {
  /** Có giá trị: hỏi người dùng trước (kèm ước tính này), chưa gửi. */
  consent?: unknown;
  files?: Array<{ name: string }>;
  payload?: Record<string, unknown>;
  /** Lượt đã gửi xong: dọn tệp / ảnh trong ô soạn. */
  sent?(): void;
}

export interface AiChatFields {
  /** Ô ngoài khối đang có trong bản nháp (để chụp mốc). */
  read?(): Partial<DraftFields> | undefined;
  /** Trả ô ngoài khối về mốc. */
  restore?(fields: DraftFields): void;
  /** Mô tả thêm cho AI đọc và điền. */
  describe?(): Promise<Record<string, unknown> | undefined>;
  /** AI hỏi thử giá trị định điền: nơi dùng còn chê gì. Bản nháp chưa đổi. */
  check?(values: Record<string, unknown>): Promise<string[]>;
  /** Lọc giá trị `meta` AI trả theo mô tả đã gửi. */
  fill?(current: Record<string, unknown>, wanted: Record<string, unknown>, described: Record<string, unknown>, before: Record<string, unknown>):
    { meta: Record<string, unknown>; stale: unknown[]; refused: string[] };
  /** Áp phần AI sửa vào bản nháp (chưa lưu). */
  write?(edit: DraftEdit): void;
}

/** Lệnh ngoài khối của nơi dùng (vd. màu giao diện), trong một lượt. */
export interface AiChatExtraRun {
  /** "stale": người dùng đã đổi giá trị này trong lúc AI làm. */
  runExtra(command: AiOp, index: number): OpResult | "stale";
  /** Mọi giá trị đã trở lại như lúc gửi. */
  unchanged(): boolean;
  /** Lượt xong. */
  finish(): void;
}

export interface AiChatRewind { done?: boolean; willUndo: number[]; willReject: number[]; error?: string | null }

export interface AiChatFeedback { conversationId: number; messageId: number; kind: "accept" | "undo" | "edit"; diff?: string }

export interface AiChatPort {
  document: { type: string; key: string | number; [k: string]: unknown };
  /** Tiền tố lưu trong sessionStorage (nên gồm người dùng + tài liệu). */
  storageKey: string;
  /** Có tài liệu phụ (đầu trang, chân trang): gửi tài liệu đang sửa, mốc nháp gồm mọi phần. */
  multiDocument?: boolean;
  /** Gửi một lượt và đọc sự kiện cho tới khi xong. Máy chủ không trả `done` / `error` thì phải ném lỗi. */
  send(request: AiChatRequest, onEvent: (event: AiChatEvent) => void, signal: AbortSignal): Promise<void>;
  receipt(receipt: EditorReceipt, signal: AbortSignal): Promise<unknown>;
  prepare?(message: string, research: boolean | undefined): AiChatTurnInput;
  /** Trước khi gửi: chuyển khung soạn tới tài liệu mà câu nhắn nói tới. */
  focus?(message: string): void;
  /** Chữ của một tin cũ trong lịch sử gửi đi. */
  historyText?(message: AiChatMessage): string;
  /** Phần thêm vào tin trả lời (nguồn, chi phí…) lấy từ sự kiện `done`. */
  replyExtras?(done: AiChatEvent): object;
  fields?: AiChatFields;
  extra?: { handles(command: AiOp): boolean; start(): AiChatExtraRun };
  /** Máy chủ hoàn tác phần đã áp từ tin này (`confirm: false` chỉ xem trước). Không có → chỉ quay lại trong trình soạn. */
  rewind?(conversationId: number, messageId: number, confirm: boolean): Promise<AiChatRewind>;
  /** Hỏi người dùng trước khi hoàn tác; false = thôi. */
  confirmRewind?(plan: AiChatRewind): Promise<boolean>;
  /** Máy chủ vừa hoàn tác thay đổi đã lưu. */
  applied?(): void;
  feedback?(report: AiChatFeedback): Promise<unknown>;
  notify?(kind: "warning" | "error", text: string): void;
}

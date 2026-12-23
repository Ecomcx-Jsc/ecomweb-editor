/** Trạng thái và luồng của khung chat AI, không giao diện. Lịch sử giữ theo `port.storageKey` trong sessionStorage (tải lại tab vẫn còn). */
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type RefObject } from "react";
import { localesVersion, onLocalesChange } from "../../../i18n";
import { useEditor } from "../../context";
import { waitingActivity } from "./activity";
import type { BindingValues } from "./catalog";
import { loadCheckpoints, turnChangedDraft } from "./checkpoints";
import { blockText, changedText, reportFeedback, type EditorDecision } from "./learning";
import { currentBlocks } from "./ops";
import type { AiChatMessage, AiChatPort } from "./port";
import { chatText } from "./text";
import {
  createChatMemory, regenerateTurn, retryReceipts, rewindTurn, sendTurn, type AiChatContext, type AiChatFailure, type AiChatSet, type AiChatState,
} from "./turn";

const noValues: BindingValues = { dynamic: {}, post: {}, meta: {} };
const conversationKey = (key: string) => `${key}-conv`;
const loadConversation = (key: string): number | null => { try { return Number(sessionStorage.getItem(conversationKey(key))) || null; } catch { return null; } };
const loadMessages = (key: string): AiChatMessage[] => { try { return JSON.parse(sessionStorage.getItem(key) ?? "[]"); } catch { return []; } };

export interface UseAiChatOptions {
  /** Không có → khung chat không chạy. */
  port?: AiChatPort;
  /** false: người dùng chưa được dùng AI (lịch sử vẫn đọc được, không gửi gì đi). */
  enabled?: boolean;
  docId: string;
  /** `false`: khung soạn đang không sửa được (chế độ mã, bài bị khoá), AI chỉ trả lời. Mặc định sửa được. */
  canvas?: boolean;
  /** Dữ liệu động cho AI đọc (tên website, trường của bài…). Không có thì vẫn sửa được. */
  blockValues?: BindingValues;
  blockStyles?: Record<string, Array<{ name: string }>>;
  wholePage?: boolean;
  onTurn?: AiChatContext["onTurn"];
  /** Nơi dùng gọi lúc bấm lưu; hàm trả về gọi khi lưu xong. */
  captureLearning?: RefObject<(() => () => void) | null>;
}

export function useAiChat<Extra extends object = object>(options: UseAiChatOptions) {
  const editor = useEditor();
  const lang = editor.labels.lang;
  useSyncExternalStore(onLocalesChange, localesVersion, localesVersion);
  const { port, captureLearning } = options;
  const storageKey = port?.storageKey ?? "";
  const enabled = !!port && options.enabled !== false;
  const portRef = useRef(port); portRef.current = port;
  const enabledRef = useRef(enabled); enabledRef.current = enabled;
  const memory = useRef(createChatMemory()).current;
  const load = (key: string) => {
    try { memory.checkpoints = loadCheckpoints(sessionStorage, `${key}-cp`); } catch { /* bỏ qua */ }
    return { messages: loadMessages(key), conversationId: loadConversation(key) };
  };
  const [state, setState] = useState<AiChatState>(() => ({
    ...(storageKey ? load(storageKey) : { messages: [], conversationId: null }),
    text: "", busy: false, live: "", stage: "", progressLabel: "", estimate: null, step: "", guess: null, failed: null, asking: null, consent: null, researchCount: null, plan: null,
  }));
  // Bản mới nhất, đọc được ngay trong cùng một lượt bấm (quay lại rồi gửi tiếp không được dùng lịch sử của lần vẽ trước)
  const latest = useRef(state);
  const set: AiChatSet = useCallback((patch) => {
    latest.current = { ...latest.current, ...(typeof patch === "function" ? patch(latest.current) : patch) };
    setState(latest.current);
  }, []);
  const { messages, conversationId, text, busy, live, stage, progressLabel, step, guess, failed, asking } = state;
  const context = (): AiChatContext => ({
    editor, port: () => enabledRef.current ? portRef.current : undefined, docId: options.docId, lang, blockValues: options.canvas === false ? undefined : options.blockValues ?? noValues, blockStyles: options.blockStyles,
    wholePage: options.wholePage, storage: sessionStorage, memory, set, onTurn: options.onTurn,
  });

  useEffect(() => {
    if (!storageKey) return;
    memory.session = null;
    set(load(storageKey));
  }, [storageKey]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!storageKey) return;
    try { if (conversationId) sessionStorage.setItem(conversationKey(storageKey), String(conversationId)); else sessionStorage.removeItem(conversationKey(storageKey)); } catch { /* bỏ qua */ }
  }, [conversationId, storageKey]);
  useEffect(() => {
    if (!storageKey) return;
    try { sessionStorage.setItem(storageKey, JSON.stringify(messages.slice(-40))); } catch { /* bỏ qua */ }
  }, [messages, storageKey]);
  useEffect(() => {
    if (!enabled) return;
    const retry = () => { if (portRef.current) void retryReceipts(sessionStorage, portRef.current).catch(() => undefined); };
    retry();
    window.addEventListener("online", retry);
    const timer = window.setInterval(retry, 5000);
    return () => { window.removeEventListener("online", retry); window.clearInterval(timer); };
  }, [enabled, storageKey]);
  useEffect(() => () => memory.abort?.abort(), [memory]);
  useEffect(() => {
    const ui = editor.ui as typeof editor.ui & {
      subscribeAiReview?: (listener: () => void) => () => void;
      aiSession?: { changes: EditorDecision[] } | null;
    };
    return ui.subscribeAiReview?.(() => {
      const pending = new Set(ui.aiSession?.changes ?? []);
      for (const batch of memory.tracked) {
        for (const change of batch.changes) {
          if (change.status === "kept") reportFeedback(batch, "accept");
          if (change.status === "discarded" || (change.status === "pending" && !pending.has(change))) {
            batch.discarded.add(change.blockId);
            reportFeedback(batch, "undo");
          }
        }
      }
    });
  }, [editor.ui, memory]);
  useEffect(() => {
    if (!captureLearning) return;
    captureLearning.current = () => {
      const pending = [...memory.tracked];
      const saved = blockText(currentBlocks(editor));
      return () => {
        for (const batch of pending) {
          const discarded = batch.discarded;
          const edits: string[] = [];
          let kept = false;
          for (const [id, { before, generated, owner }] of batch.text) {
            if (discarded.has(owner)) continue;
            const next = saved.get(id);
            if (next === generated) kept = true;
            else if ((next ?? "") === (before ?? "")) reportFeedback(batch, "undo");
            else edits.push(changedText(generated, next ?? ""));
          }
          for (const change of batch.changes)
            if (!discarded.has(change.blockId) && ![...batch.text.values()].some(text => text.owner === change.blockId)) kept = true;
          const diff = edits.join("\n");
          if (diff && new TextEncoder().encode(diff).length <= 1024) reportFeedback(batch, "edit", diff);
          if (kept) reportFeedback(batch, "accept");
        }
        memory.tracked = memory.tracked.filter(batch => !pending.includes(batch));
      };
    };
    return () => { captureLearning.current = null; };
  }, [captureLearning, editor, memory]);
  // Đang chờ lệnh đầu: vẽ lại mỗi giây để chữ đoán đổi theo thời gian chờ
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!busy || !guess) return;
    const id = window.setInterval(() => setTick((n) => n + 1), 1000);
    return () => window.clearInterval(id);
  }, [busy, guess]);
  // Đang làm dở mà rời trang: trình duyệt hỏi lại, vì phần chưa xong sẽ mất
  useEffect(() => {
    if (!busy) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [busy]);

  // Trang tải lại giữa chừng: câu cuối còn đó mà chưa có trả lời → vẫn cho gửi lại
  const last = messages.at(-1);
  const unfinished: AiChatFailure | null = busy || asking ? null : failed ?? (last?.role === "user" ? { message: last.text, reason: chatText("aiChat.unanswered", undefined, lang) } : null);

  /** Chữ trạng thái: lệnh đang chạy → giai đoạn máy chủ báo → đang chảy chữ trả lời → việc đoán từ câu hỏi (đổi dần khi chờ lâu). */
  function status(): string {
    if (step) return step;
    if (stage === "applying") return chatText("aiChat.ops_applying", undefined, lang);
    if (stage === "checking" || stage === "review") return chatText("aiChat.review_checking", undefined, lang);
    if (progressLabel) return progressLabel;
    if (live) return chatText("aiChat.stage_replying", undefined, lang);
    if (guess) { const activity = waitingActivity(guess.activity, Date.now() - guess.at); return chatText(activity.key, activity.vars, lang); }
    return chatText("aiChat.stage_reading", undefined, lang);
  }

  const send = (message: string, research?: boolean) => sendTurn(context(), latest.current, message, research);
  const rewind = (i: number) => rewindTurn(context(), latest.current, i);

  return {
    ...state,
    messages: messages as Array<AiChatMessage & Extra>,
    text,
    setText: (value: string) => set({ text: value }),
    status,
    unfinished,
    send,
    /** Dừng câu trả lời đang về: huỷ yêu cầu. */
    stop: () => { memory.abort?.abort(); },
    rewind,
    /** Quay lại tin người dùng rồi đưa chữ cũ vào ô soạn. */
    edit: async (i: number) => { const original = messages[i].text; if (await rewind(i)) set({ text: original }); },
    regenerate: (i: number) => regenerateTurn(context(), () => latest.current, i),
    clear: () => { memory.session = null; set({ messages: [], conversationId: null, failed: null }); },
    /** Lượt của tin này có đổi bản nháp (để hiện nút Hoàn tác). */
    changedDraft: (id?: number) => turnChangedDraft(memory.checkpoints, id),
    updateMessage: (i: number, patch: Partial<AiChatMessage & Extra>) => set((s) => ({ messages: s.messages.map((x, k) => k === i ? { ...x, ...patch } : x) })),
  };
}

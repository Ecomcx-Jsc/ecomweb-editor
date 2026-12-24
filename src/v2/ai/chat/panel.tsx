/**
 * Khung chat AI đầy đủ: nơi dùng chỉ cần đưa `port`. Phần riêng (ô soạn tin, cách vẽ câu trả lời, phần thêm dưới tin…) cắm qua props, tất cả tuỳ chọn.
 * Lịch sử và lượt đang chạy sống trong component này: đóng khung (`open={false}`) thì giữ nguyên, đừng gỡ component.
 */
import { ArrowUp, Copy, Pencil, RefreshCw, RotateCcw, Square, Trash2, Undo2, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Button, IconButton } from "../../../kit";
import { useEditor, useEditorState } from "../../context";
import { editorSelection } from "./ops";
import { AiChatActions } from "./actions";
import { AiChatPlan, AiChatStatus } from "./parts";
import type { AiChatMessage, AiChatPort } from "./port";
import { AiReviewDock, type AiChatTooltip } from "./review-dock";
import { chatText, type ChatKey } from "./text";
import { useAiChat, type UseAiChatOptions } from "./use-ai-chat";

const cx = (...c: unknown[]) => c.filter((x): x is string => typeof x === "string" && x !== "").join(" ");

export type AiChatController<Extra extends object = object> = ReturnType<typeof useAiChat<Extra>>;

/** Những gì ô soạn tin cần. */
export interface AiChatComposerSlot<Extra extends object = object> {
  value: string;
  onChange(value: string): void;
  onSend(message: string): void;
  busy: boolean;
  onStop(): void;
  /** Đang chờ người dùng trả lời câu hỏi trước khi gửi. */
  blocked: boolean;
  label: string;
  placeholder: string;
  busyPlaceholder: string;
  /** Nút phạm vi (phần đang chọn / cả trang). */
  footer: ReactNode;
  chat: AiChatController<Extra>;
  /** Đóng khung chat. */
  close(): void;
}

export interface AiChatPanelProps<Extra extends object = object> extends Pick<UseAiChatOptions, "port" | "enabled" | "canvas" | "blockValues" | "blockStyles" | "captureLearning" | "onTurn"> {
  /** Mặc định mở. */
  open?: boolean;
  onOpenChange?(open: boolean): void;
  /** Gắn khung vào phần tử này; không có thì vẽ tại chỗ. */
  mount?: HTMLElement | null;
  /** Đang mở nhưng chỗ gắn chưa có: chưa vẽ khung. */
  waiting?: boolean;
  /** Đang đóng (người dùng ở tab khác): thanh duyệt thu gọn nằm ở đây. */
  reviewMount?: HTMLElement | null;
  id?: string;
  /** Không có → khung tự cao hết chỗ chứa. */
  className?: string;
  style?: CSSProperties;
  /** Nút Đóng ở tiêu đề. */
  closable?: boolean;
  /** Được quay lại / hoàn tác (mặc định có). */
  canUndo?: boolean;
  intro?: string;
  /** Đưa một câu vào ô soạn và mở khung. */
  prompt?: { text: string };
  autoFocus?: boolean;
  composer?(slot: AiChatComposerSlot<Extra>): ReactNode;
  /** Nút thêm ở tiêu đề khung, trước nút xoá và nút đóng. */
  renderHeaderActions?(slot: AiChatComposerSlot<Extra>): ReactNode;
  /** Nội dung một tin. `streaming`: câu trả lời đang về; `latest`: tin cuối. Mặc định: tên tệp + chữ thường giữ xuống dòng. */
  renderText?(message: AiChatMessage & Extra, info: { streaming: boolean; latest: boolean }): ReactNode;
  /** Phần thêm dưới một tin (nguồn, bộ thay đổi…). */
  renderMessageExtra?(message: AiChatMessage & Extra, index: number, chat: AiChatController<Extra>): ReactNode;
  /** Chữ nhỏ cạnh giờ gửi. */
  messageMeta?(message: AiChatMessage & Extra): string | undefined;
  /** Câu hỏi trước khi gửi (`port.prepare` trả `consent`). */
  renderConsent?(consent: unknown, chat: AiChatController<Extra>): ReactNode;
  /** Trả về khác undefined thì thay dòng "AI đang làm gì" trong lúc chạy. */
  renderProgress?(chat: AiChatController<Extra>): ReactNode;
  /** Phần thêm ngay trên ô soạn. */
  renderAboveComposer?(chat: AiChatController<Extra>): ReactNode;
  /** Hỏi trước khi xoá cuộc trò chuyện (mặc định `window.confirm`). */
  confirmClear?(question: string): boolean | Promise<boolean>;
  onCleared?(): void;
  /** Báo sao chép được / không. Không có thì báo ngay trong khung. */
  onNotify?(kind: "success" | "error", text: string): void;
  /** Có thì tin "hết lượt" có nút mở cài đặt. */
  onOpenSettings?(): void;
  tooltip?: AiChatTooltip;
}

export function AiChatPanel<Extra extends object = object>(props: AiChatPanelProps<Extra>) {
  const { port, mount, reviewMount, waiting, closable, canUndo = true, prompt, composer } = props;
  const enabled = !!port && props.enabled !== false;
  const open = props.open ?? true;
  const openChange = useRef(props.onOpenChange); openChange.current = props.onOpenChange;
  const setOpen = useCallback((value: boolean) => openChange.current?.(value), []);
  const editor = useEditor();
  const lang = editor.labels.lang;
  const t = (key: ChatKey, vars?: Record<string, string | number>) => chatText(key, vars, lang);
  const activeDoc = useEditorState((state) => state.focus.at(-1) ?? state.rootId);
  const docId = port?.multiDocument ? activeDoc : editor.store.getState().rootId;
  const selectionLabel = useEditorState(() => {
    const scope = editorSelection(editor, docId);
    if (scope.text.length) {
      const text = scope.text.map(part => part.text.replaceAll("\ufffc", "…")).join(" ").replace(/\s+/g, " ").trim();
      return t("aiChat.scope_text", { text: text.length > 72 ? text.slice(0, 71) + "…" : text });
    }
    const blocks = scope.ids.flatMap(id => editor.store.block(id) ?? []);
    if (!blocks.length) return "";
    if (blocks.every(block => block.type === "tableCell" || block.type === "tableHeader"))
      return blocks.length === 1 ? t("aiChat.scope_one_cell") : t("aiChat.scope_cells", { count: blocks.length });
    if (blocks.length > 1) return t("aiChat.scope_blocks", { count: blocks.length });
    return t("aiChat.scope_block", { name: editor.registry.get(blocks[0].type)?.title ?? t("aiChat.scope_selection") });
  });
  const hasSelection = !!selectionLabel;
  const [wholePage, setWholePage] = useState(false);
  const chat = useAiChat<Extra>({
    port, enabled, docId, wholePage, canvas: props.canvas, blockValues: props.blockValues, blockStyles: props.blockStyles,
    captureLearning: props.captureLearning, onTurn: props.onTurn,
  });
  const { messages: msgs, text, setText, busy, live, stage, step, estimate, asking, plan, unfinished, status, send, stop, rewind, edit, regenerate } = chat;
  useEffect(() => {
    if (!prompt || !enabled) return;
    setText(prompt.text);
    setWholePage(true);
    setOpen(true);
  }, [prompt, enabled, setOpen]); // eslint-disable-line react-hooks/exhaustive-deps
  const [reviewOpen, setReviewOpen] = useState(false);
  // Có thanh duyệt trong khung chat thì trình soạn không vẽ thanh riêng trên bài
  const docked = enabled && (open ? !waiting : !!reviewMount);
  useEffect(() => { editor.ui.setAiDocked(docked); return () => editor.ui.setAiDocked(false); }, [docked, editor.ui]);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [msgs, busy, live, open, step, stage, reviewOpen]);
  const [notice, setNotice] = useState("");
  useEffect(() => { if (!notice) return; const id = window.setTimeout(() => setNotice(""), 3000); return () => window.clearTimeout(id); }, [notice]);

  if (!enabled) return null;

  const notify = (kind: "success" | "error", message: string) => (props.onNotify ? props.onNotify(kind, message) : setNotice(message));
  async function copy(value: string) {
    try { await navigator.clipboard.writeText(value); notify("success", t("aiChat.copied")); } catch { notify("error", t("aiChat.copy_failed")); }
  }
  async function clearChat() {
    if (!await (props.confirmClear ?? ((question: string) => window.confirm(question)))(t("aiChat.clear_confirm"))) return;
    chat.clear(); props.onCleared?.();
  }

  const format = new Intl.NumberFormat(lang, { maximumFractionDigits: 0 });
  const estimateLabel = estimate ? t("aiChat.article_estimate", {
    cost: format.format(estimate.estimatedVnd), seconds: format.format(estimate.estimatedSeconds), limit: format.format(estimate.limitVnd),
  }) : "";
  const progress = busy ? props.renderProgress?.(chat) : undefined;
  const scopeButton = (
    <Button size="sm" variant="ghost" disabled={!hasSelection} aria-pressed={hasSelection && !wholePage} className="ecx-chat-scope-button" onClick={() => setWholePage((value) => !value)}>
      {wholePage || !hasSelection ? t("aiChat.scope_page") : selectionLabel}
    </Button>
  );
  const slot: AiChatComposerSlot<Extra> = {
    value: text, onChange: setText, onSend: (message) => void send(message), busy, onStop: stop, blocked: !!asking,
    label: t("aiChat.message"), placeholder: t("aiChat.placeholder"), busyPlaceholder: t("aiChat.busy_placeholder"), footer: scopeButton, chat, close: () => setOpen(false),
  };
  const shown = busy && live ? [...msgs, { role: "assistant", text: live } as (typeof msgs)[number]] : msgs;

  const panel = (
    <aside id={props.id} aria-label={t("aiChat.title")} onKeyDown={(e) => { if (e.key === "Escape" && !e.nativeEvent.isComposing) setOpen(false); }}
      style={props.style} className={cx("ecx-chat-scope ecx-chat", props.className ?? "ecx-chat--fill")}>
      <header className="ecx-chat-head">
        <span aria-hidden className="ecx-chat-head-icon"><AiMark /></span>
        <h2>{t("aiChat.title")}</h2>
        {props.renderHeaderActions?.(slot)}
        {msgs.length > 0 && <IconButton variant="ghost" label={t("aiChat.clear")} disabled={busy} onClick={() => void clearChat()}><Trash2 aria-hidden /></IconButton>}
        {closable && <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>{t("aiChat.close")}</Button>}
      </header>
      <div className="ecx-chat-list" aria-live="polite">
        {msgs.length === 0 && <p className="ecx-chat-intro">{props.intro ?? t(port.multiDocument ? "aiChat.builder_intro" : "aiChat.intro")}</p>}
        {shown.map((m, i) => (
          <div key={i} className={cx("ecx-chat-msg", m.role === "user" && "is-user")}>
            <div className="ecx-chat-bubble">
              <span className="ecx-chat-sr">{m.role === "user" ? t("aiChat.you") : t("aiChat.ai")}: </span>
              {props.renderText ? props.renderText(m, { streaming: i === msgs.length, latest: i === msgs.length - 1 })
                : <>{m.files && m.files.length > 0 && <ul className="ecx-chat-files">{m.files.map((file) => <li key={file.name}>{file.name}</li>)}</ul>}{m.text}</>}
            </div>
            {m.notes && m.notes.length > 0 && (
              <details className="ecx-chat-issues" data-ai-issues>
                <summary>{t(m.notes.length === 1 ? "aiChat.issues_one" : "aiChat.issues", { count: m.notes.length })}</summary>
                <ul>{m.notes.map((note, k) => <li key={k}>{note}</li>)}</ul>
              </details>
            )}
            {props.renderMessageExtra?.(m, i, chat)}
            {!busy && i < msgs.length && <AiChatActions locale={lang} role={m.role} last={i >= msgs.length - 2} at={m.at} meta={props.messageMeta?.(m)} actions={[
              ...(m.role === "user" && canUndo && m.id ? [
                { key: "rewind", label: t("aiChat.rewind"), icon: <Undo2 aria-hidden />, onClick: () => void rewind(i), attr: "data-ai-rewind" },
                { key: "edit", label: t("aiChat.edit_msg"), icon: <Pencil aria-hidden />, onClick: () => void edit(i), attr: "data-ai-edit" }] : []),
              ...(m.role === "assistant" ? [{ key: "copy", label: t("aiChat.copy"), icon: <Copy aria-hidden />, onClick: () => void copy(m.text), attr: "data-ai-copy" }] : []),
              ...(m.role === "assistant" && i === msgs.length - 1 && canUndo && chat.changedDraft(msgs[i - 1]?.id) ? [
                { key: "undo", label: t("aiChat.undo_edit"), icon: <Undo2 aria-hidden />, onClick: () => void rewind(i - 1), attr: "data-ai-undo" }] : []),
              ...(m.role === "assistant" && i === msgs.length - 1 && canUndo && msgs[i - 1]?.id ? [
                { key: "regen", label: t("aiChat.regenerate"), icon: <RefreshCw aria-hidden />, onClick: () => void regenerate(i), attr: "data-ai-regenerate" }] : []),
            ]} />}
          </div>
        ))}
        {asking && !busy && (props.renderConsent ? props.renderConsent(chat.consent, chat)
          : <Button size="sm" onClick={() => void send(asking, true)}>{t("aiChat.send")}</Button>)}
        {progress}
        {busy && estimateLabel && <p className="ecx-chat-intro">{estimateLabel}</p>}
        {busy && progress === undefined && (plan ? <AiChatPlan {...plan} status={status()} lang={lang} /> : <AiChatStatus text={status()} />)}
        {unfinished && (
          <div className="ecx-chat-failed" role="alert" data-ai-failed>
            <span>{unfinished.reason}</span>
            {!unfinished.limit ? <Button size="sm" icon={<RotateCcw aria-hidden />} onClick={() => void send(unfinished.message)} data-ai-resend>{t("aiChat.resend")}</Button>
              : props.onOpenSettings && <Button size="sm" onClick={props.onOpenSettings} data-ai-open-settings>{t("aiChat.open_settings")}</Button>}
          </div>
        )}
        <div ref={end} />
      </div>
      {notice && <p className="ecx-chat-finished" role="status">{notice}</p>}
      <AiReviewDock busy={busy} open={reviewOpen} onOpen={setReviewOpen} tooltip={props.tooltip} />
      <div className="ecx-chat-compose">
        {props.renderAboveComposer?.(chat)}
        {composer ? composer(slot) : <DefaultComposer {...slot} autoFocus={props.autoFocus} sendLabel={t("aiChat.send")} stopLabel={t("aiChat.stop")} />}
      </div>
    </aside>
  );

  return (
    <>
      {open && !waiting && (mount ? createPortal(panel, mount) : panel)}
      {!open && reviewMount && createPortal(
        // bỏ chọn khối vừa soi: câu chat kế không bị hiểu là chỉ sửa khối đó
        <AiReviewDock compact busy={busy} open={false} onOpen={setReviewOpen} onBack={() => { editor.store.select([]); setReviewOpen(true); setOpen(true); }} />, reviewMount)}
    </>
  );
}

function AiMark() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M10 5c.5 4 3.5 7.5 8 8-4.5.5-7.5 4-8 8-.5-4-3.5-7.5-8-8 4.5-.5 7.5-4 8-8Z" /><circle cx="19" cy="5" r="2" /></svg>;
}

/** Ô soạn mặc định: Enter gửi, Shift+Enter xuống dòng, đang gõ dấu thì Enter không gửi. */
function DefaultComposer<Extra extends object>({ value, onChange, onSend, busy, onStop, blocked, label, placeholder, busyPlaceholder, footer, autoFocus, sendLabel, stopLabel }:
  AiChatComposerSlot<Extra> & { autoFocus?: boolean; sendLabel: string; stopLabel: string }) {
  const message = value.trim();
  const ready = !!message && !busy && !blocked;
  return (
    <div className="ecx-chat-composer" data-ai-composer>
      <form className="ecx-chat-input" onSubmit={(e) => { e.preventDefault(); if (ready) onSend(message); }}>
        <textarea rows={2} value={value} autoFocus={autoFocus} aria-label={label} placeholder={busy ? busyPlaceholder : placeholder}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            // keyCode 229: Safari báo Enter chốt chữ đang gõ dấu sau khi isComposing đã tắt
            if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing || e.keyCode === 229) return;
            e.preventDefault();
            if (ready) onSend(message);
          }} />
        {busy ? <IconButton key="stop" variant="ghost" className="ecx-chat-stop" label={stopLabel} onClick={onStop} data-ai-stop><Square aria-hidden fill="currentColor" /></IconButton>
          : <IconButton key="send" variant="ghost" type="submit" className="ecx-chat-send" label={sendLabel} disabled={!ready} data-ai-send><ArrowUp aria-hidden /></IconButton>}
      </form>
      {footer}
    </div>
  );
}

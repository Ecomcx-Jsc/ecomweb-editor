import { ArrowLeft, Check, ChevronDown, ChevronLeft, ChevronRight, Undo2 } from "lucide-react";
import { useEffect, useRef, useState, type ReactElement, type ReactNode } from "react";
import { Button, IconButton } from "../../../kit";
import { useEditor } from "../../context";
import type { ReviewGroup, ReviewItem } from "../groups";
import { useAiReview } from "../review-ui";
import { chatText, type ChatKey } from "./text";

const cx = (...c: unknown[]) => c.filter((x): x is string => typeof x === "string" && x !== "").join(" ");
const plain = (value: string) => value.replace(/\s*\(#[0-9A-F]+\)$/i, "");
type T = (key: ChatKey, vars?: Record<string, string | number>) => string;
/** Chú thích khi rê chuột của nơi dùng (mặc định: thuộc tính `title`). */
export type AiChatTooltip = (content: ReactNode, child: ReactElement) => ReactNode;

function Swatch({ color }: { color?: string }) {
  return color ? <span aria-hidden className="ecx-chat-swatch" style={{ background: color }} /> : null;
}

/** Sửa vài chữ: gạch chữ cũ, đậm chữ mới tại chỗ. Viết lại cả câu: câu cũ rồi câu mới, không đan từng chữ. */
function TextChange({ parts }: { parts: NonNullable<ReviewItem["text"]> }) {
  const side = (skip: "add" | "del") => parts.filter((p) => p.op !== skip).map((p) => p.text).join("");
  if (parts.filter((p) => p.op === "add").length > 2) return <><s className="ecx-chat-clamp1">{side("add")}</s><b className="ecx-chat-clamp2">{side("del")}</b></>;
  return <span className="ecx-chat-clamp2">{parts.map((p, i) => (p.op === "del" ? <s key={i}>{p.text}</s> : p.op === "add" ? <b key={i}>{p.text}</b> : <span key={i}>{p.text}</span>))}</span>;
}

/** Một thiết lập đã đổi: "Cột Giá · Căn chữ: Trái → Phải". Bấm: sáng đúng chỗ trên bài và mở đúng ô. */
function ItemRow({ item, active, onOpen, tooltip, t }: { item: ReviewItem; active: boolean; onOpen(): void; tooltip?: AiChatTooltip; t: T }) {
  const before = item.before === "—" ? t("aiReview.unset") : item.before, after = item.after === "—" ? t("aiReview.unset") : item.after;
  const row = (
    <button type="button" onClick={onOpen} aria-current={active || undefined} data-ai-review-item className="ecx-chat-review-item"
      title={!tooltip && !item.text ? `${before} → ${after}` : undefined}>
      {item.place && <span className="ecx-chat-place">{item.place} · </span>}
      <span className="ecx-chat-muted">{item.label}: </span>
      {item.text ? <TextChange parts={item.text} />
        : <>{item.before !== "—" && <><Swatch color={item.colors?.before} />{plain(item.before)} <span aria-hidden>→</span><span className="ecx-chat-sr"> {t("aiReview.to")} </span> </>}<Swatch color={item.colors?.after} /><b>{(item.after === "—" ? t("aiReview.unset") : plain(item.after))}</b></>}
    </button>
  );
  if (item.text || !tooltip) return row;
  // Rê chuột: giá trị đầy đủ, màu kèm mã
  return <>{tooltip(<span className="ecx-chat-scope ecx-chat-nowrap"><Swatch color={item.colors?.before} />{before} → <Swatch color={item.colors?.after} />{after}</span>, row)}</>;
}

/**
 * Thanh duyệt cố định ngay trên ô chat: dồn mọi thay đổi AI đã làm qua nhiều lần chat, duyệt một lần ở cuối hoặc xem từng chỗ.
 * `compact`: đang ở tab khác → chỉ còn đường về danh sách và hai nút duyệt.
 */
export function AiReviewDock({ busy, compact, open, onOpen, onBack, tooltip }: { busy: boolean; compact?: boolean; open: boolean; onOpen(open: boolean): void; onBack?(): void; tooltip?: AiChatTooltip }) {
  const review = useAiReview();
  const lang = useEditor().labels.lang;
  const t: T = (key, vars) => chatText(key, vars, lang);
  const { groups, focus } = review;
  const [lastOnly, setLastOnly] = useState(false);
  const [finished, setFinished] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => { if (!finished) return; const id = window.setTimeout(() => setFinished(false), 4000); return () => window.clearTimeout(id); }, [finished]);
  useEffect(() => { if (focus) list.current?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: "nearest" }); }, [focus]);
  if (!groups.length) return finished ? <p role="status" className="ecx-chat-scope ecx-chat-finished"><Check aria-hidden />{t("aiReview.finished")}</p> : null;
  const mixed = groups.some((g) => g.latest) && groups.some((g) => !g.latest);
  const shown = mixed && lastOnly ? groups.filter((g) => g.latest) : groups;
  const count = t("aiReview.count", { count: review.count });
  const kind = (g: ReviewGroup) => (g.kind === "insert" ? t("aiReview.added") : g.kind === "remove" ? t("aiReview.removed") : g.kind === "move" && !g.items.length ? t("aiReview.moved") : "");
  return (
    <section aria-label={count} className="ecx-chat-scope ecx-chat-review" data-ai-review>
      {open && !compact && (
        <div className="ecx-chat-review-open">
          <div className="ecx-chat-review-head">
            {mixed && [false, true].map((v) => <Button key={String(v)} size="sm" variant="ghost" aria-pressed={lastOnly === v} onClick={() => setLastOnly(v)}>{t(v ? "aiReview.latest" : "aiReview.all")}</Button>)}
            <span className="ecx-chat-grow" />
            <Button size="sm" variant="ghost" className="is-quiet" aria-pressed={review.showBefore} onClick={() => review.setShowBefore(!review.showBefore)} data-ai-review-before>{t(review.showBefore ? "aiReview.show_after" : "aiReview.show_before")}</Button>
          </div>
          <div ref={list} className="ecx-chat-review-list">
            {shown.map((g) => {
              const active = focus?.group === g.id, at = active ? focus.at : 0, many = g.blockIds.length;
              return (
                <div key={g.id} className={cx("ecx-chat-review-group", active && "is-active")} data-ai-review-group>
                  <div className="ecx-chat-review-row">
                    <button type="button" onClick={() => review.open(g.id)} aria-current={(active && !focus.item) || undefined} className="ecx-chat-review-name">
                      <span aria-hidden className={cx("ecx-chat-review-dot", !g.latest && "is-old")} /><span className="ecx-chat-truncate">{g.name}</span>{kind(g) && <span className="ecx-chat-review-kind"> · {kind(g)}</span>}</button>
                    <IconButton size="sm" variant="ghost" label={t("aiReview.undo_one", { name: g.name })} disabled={busy} onClick={() => review.discard(g)} data-ai-review-undo><Undo2 aria-hidden /></IconButton>
                    <IconButton size="sm" variant="ghost" label={t("aiReview.keep_one", { name: g.name })} disabled={busy} onClick={() => review.keep(g)} data-ai-review-keep><Check aria-hidden /></IconButton>
                  </div>
                  {g.items.map((x) => <ItemRow key={x.id} item={x} active={active && focus.item === x.id} onOpen={() => review.open(g.id, x.id)} tooltip={tooltip} t={t} />)}
                  {active && many > 1 && (
                    <div className="ecx-chat-review-nav">
                      <IconButton size="sm" variant="ghost" label={t("aiReview.previous")} onClick={() => review.move(at - 1)}><ChevronLeft aria-hidden /></IconButton>
                      <span>{t("aiReview.block_at", { at: at + 1, total: many })}</span>
                      <IconButton size="sm" variant="ghost" label={t("aiReview.next")} onClick={() => review.move(at + 1)}><ChevronRight aria-hidden /></IconButton>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
      <div className="ecx-chat-review-foot">
        {compact
          ? <Button size="sm" variant="ghost" icon={<ArrowLeft aria-hidden />} onClick={onBack} data-ai-review-back>{t("aiReview.back")}</Button>
          : <Button size="sm" variant="ghost" className="ecx-chat-review-toggle" aria-expanded={open} onClick={() => { onOpen(!open); if (open) review.close(); }} icon={<ChevronDown aria-hidden className={cx("ecx-chat-chevron", !open && "is-closed")} />} data-ai-review-toggle>{count}</Button>}
        <span className="ecx-chat-grow" />
        <Button size="sm" variant="ghost" disabled={busy} onClick={() => { review.discardAll(); setFinished(true); }} data-ai-review-undo-all>{t("aiReview.undo_all")}</Button>
        <Button size="sm" variant="primary" disabled={busy} onClick={() => { review.keepAll(); setFinished(true); }} data-ai-review-keep-all>{t("aiReview.keep_all")}</Button>
      </div>
    </section>
  );
}

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useEditor } from "../context";
import { AiCursor } from "./fx";
import { describeChange, discardChange, keepAll, keepChange, pruneChanges, undoAll } from "./review";
import type { AiChange } from "./run-ops";

const KIND_CLASS = { insert: "is-ins", move: "is-mov", attrs: "is-att", remove: "is-del" } as const;

/** Duyệt C: dấu lề màu (thêm / di chuyển / thuộc tính / xoá), ô trước-sau + Giữ / Bỏ từng chỗ, thanh dưới. */
export function AiReview() {
  const ctx = useEditor();
  const { ui, store, labels } = ctx;
  useSyncExternalStore(ui.subscribeAiReview, ui.getAiReviewVersion, ui.getAiReviewVersion);
  const session = ui.aiSession;
  const [open, setOpen] = useState<string | null>(null);
  const [walk, setWalk] = useState<number | null>(null);
  const refs = useRef(new Map<string, HTMLElement>());
  const cursor = useRef<AiCursor | null>(null);
  const pending = session?.pending ?? [];
  const full = { store, registry: ctx.registry, ui };

  // Dấu bám khối: một vòng rAF chỉ ghi transform (không vẽ lại React)
  useEffect(() => {
    if (!session || !pending.length) return;
    let raf = 0;
    const tick = () => {
      const f = ui.canvasFrame?.getBoundingClientRect();
      for (const c of session.pending) {
        const el = refs.current.get(c.key);
        if (!el || !f) continue;
        let r = ui.blockRect(c.blockId);
        if (!r && c.from) {
          const prev = c.from.prevId && ui.blockRect(c.from.prevId), next = c.from.nextId && ui.blockRect(c.from.nextId);
          r = prev ? new DOMRect(prev.left, prev.bottom, prev.width, 18) : next ? new DOMRect(next.left, next.top - 18, next.width, 18) : null;
        }
        const visible = !!r && r.bottom > f.top && r.top < f.bottom;
        el.style.visibility = visible ? "visible" : "hidden";
        if (r && visible) el.style.transform = `translate3d(${Math.max(f.left + 4, r.left - 14)}px,${Math.max(f.top, r.top)}px,0)`;
        if (r) el.style.height = `${Math.max(18, Math.min(r.height, f.bottom - Math.max(f.top, r.top)))}px`;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [session, pending.length, ui]);

  // Người dùng hoàn tác (Ctrl+Z) / xoá tay → bỏ dấu của khối không còn
  useEffect(() => {
    if (!session) return;
    let t = 0;
    const off = store.subscribe(() => { cancelAnimationFrame(t); t = requestAnimationFrame(() => pruneChanges(full, session)); });
    return () => { off(); cancelAnimationFrame(t); };
  }, [session, store]); // eslint-disable-line react-hooks/exhaustive-deps

  // "Xem từng chỗ": con trỏ AI bay lại từng chỗ, ← → chuyển chỗ, Esc thoát
  useEffect(() => {
    if (walk == null || !session) return;
    const list = session.pending;
    if (!list.length) { setWalk(null); return; }
    const i = Math.min(walk, list.length - 1);
    const ch = list[i];
    setOpen(ch.key);
    cursor.current ??= new AiCursor(document, ui);
    void cursor.current.goTo(ch.blockId, 1);
    ui.selectBlock?.(ch.blockId);
    const key = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight") { e.preventDefault(); setWalk((i + 1) % list.length); }
      else if (e.key === "ArrowLeft") { e.preventDefault(); setWalk((i - 1 + list.length) % list.length); }
      else if (e.key === "Escape") setWalk(null);
    };
    document.addEventListener("keydown", key);
    const cdoc = ui.canvasDoc;
    cdoc?.addEventListener("keydown", key);
    return () => { document.removeEventListener("keydown", key); cdoc?.removeEventListener("keydown", key); };
  }, [walk, session, session?.version, ui]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (walk == null) { cursor.current?.hide(); } }, [walk]);
  useEffect(() => () => cursor.current?.remove(), []);

  // Lưu / đăng = Giữ tất cả
  useEffect(() => {
    if (!session) { ui.keepAiChanges = null; return; }
    ui.keepAiChanges = () => keepAll(full, session);
    return () => { ui.keepAiChanges = null; };
  }, [session, ui]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { if (session) session.restore = (c) => void discardChange(full, session, c); }, [session]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!session || !pending.length) return null;
  const kindLabel = (k: AiChange["kind"]) => (k === "insert" ? labels.aiOpsAdded : k === "move" ? labels.aiOpsMoved : k === "attrs" ? labels.aiOpsAttrs : labels.aiOpsRemoved);
  const openChange = pending.find((c) => c.key === open) ?? null;
  const counts = { insert: 0, move: 0, attrs: 0, remove: 0 };
  for (const c of pending) counts[c.kind]++;
  return (
    <div className="ecx-ai-review" data-ecx-ai-ui="">
      {pending.map((c) => (
        <div key={c.key} className="ecx-ai-mark-wrap" ref={(el) => { if (el) refs.current.set(c.key, el); else refs.current.delete(c.key); }}>
          <button type="button" className={`ecx-ai-mark ${KIND_CLASS[c.kind]}`} data-ecx-ai-mark={c.kind} aria-label={labels.aiOpsMarker.replace("{kind}", kindLabel(c.kind))} aria-expanded={open === c.key}
            onClick={() => setOpen(open === c.key ? null : c.key)} />
          {open === c.key && openChange && (() => {
            const d = describeChange(full, c);
            return (
              <div className="ecx-ai-card" role="dialog" aria-label={kindLabel(c.kind)}>
                <div className="ecx-ai-card-cols">
                  <div><b>{labels.aiOpsBefore}</b><pre>{d.before}</pre></div>
                  <div><b>{labels.aiOpsAfter}</b><pre>{d.after}</pre></div>
                </div>
                <div className="ecx-ai-card-actions">
                  <button type="button" data-act="discard" onClick={() => { setOpen(null); void discardChange(full, session, c); }}>{c.kind === "remove" ? labels.aiOpsRestore : labels.aiOpsDiscard}</button>
                  <button type="button" data-act="keep" className="is-primary" onClick={() => { setOpen(null); keepChange(full, session, c); }}>{labels.aiOpsKeep}</button>
                </div>
              </div>
            );
          })()}
        </div>
      ))}
      <div className="ecx-ai-bar" role="region" aria-label={labels.aiOpsChanged.replace("{n}", String(pending.length))}>
        <b>{labels.aiOpsChanged.replace("{n}", String(pending.length))}</b>
        <span className="ecx-ai-legend">
          {counts.insert > 0 && <span><i className="is-ins" />{labels.aiOpsAdded}</span>}
          {counts.move > 0 && <span><i className="is-mov" />{labels.aiOpsMoved}</span>}
          {counts.attrs > 0 && <span><i className="is-att" />{labels.aiOpsAttrs}</span>}
          {counts.remove > 0 && <span><i className="is-del" />{labels.aiOpsRemoved}</span>}
        </span>
        {walk == null ? <button type="button" data-act="walk" onClick={() => setWalk(0)}>{labels.aiOpsWalk}</button> : (
          <span className="ecx-ai-walk">
            <button type="button" data-act="prev" aria-label={labels.aiOpsPrev} onClick={() => setWalk((walk - 1 + pending.length) % pending.length)}>←</button>
            <span>{Math.min(walk, pending.length - 1) + 1}/{pending.length}</span>
            <button type="button" data-act="next" aria-label={labels.aiOpsNext} onClick={() => setWalk((walk + 1) % pending.length)}>→</button>
          </span>
        )}
        <button type="button" data-act="undo-all" onClick={() => undoAll(full, session)}>{labels.aiOpsUndoAll}</button>
        <button type="button" data-act="keep-all" className="is-primary" onClick={() => keepAll(full, session)}>{labels.aiOpsKeepAll}</button>
      </div>
    </div>
  );
}

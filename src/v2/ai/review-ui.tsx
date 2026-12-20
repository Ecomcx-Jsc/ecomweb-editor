import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { findBlock } from "../core/ops";
import { useEditor } from "../context";
import { AiCursor, prefersReducedMotion, revealControl } from "./fx";
import { changeRows, shortLabel, type ChangeRow } from "./describe";
import { discardChange, keepAll, keepChange, pruneChanges, undoAll } from "./review";
import type { AiChange } from "./run-ops";

/** Khối cha chứa ô/mục: dấu luôn leo lên cả bảng / cả danh sách. */
const INNER_OF = new Set(["table", "tableRow", "tableCell", "bulletList", "orderedList", "listItem"]);

/** Dấu "AI vừa sửa" kiểu D: viền xanh nổi 3 giây trên khối ngoài cùng vừa đổi + vạch trên rãnh cuộn phải (bấm nhảy tới) + thanh dưới. */
export function AiReview() {
  const ctx = useEditor();
  const { ui, store, labels } = ctx;
  useSyncExternalStore(ui.subscribeAiReview, ui.getAiReviewVersion, ui.getAiReviewVersion);
  const session = ui.aiSession;
  const [walk, setWalk] = useState<number | null>(null);
  const [flash, setFlash] = useState<{ id: string; n: number }>({ id: "", n: 0 });
  /** Thẻ Trước/Sau đang mở (mục 11): khối ngoài cùng. */
  const [card, setCard] = useState<string | null>(null);
  const lang = labels.aiOpsKeep === "Keep" ? "en" : "vi";
  const ringRefs = useRef(new Map<string, HTMLElement>());
  const markRefs = useRef(new Map<string, HTMLElement>());
  const railRef = useRef<HTMLDivElement | null>(null);
  const cursor = useRef<AiCursor | null>(null);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const pending = session?.pending ?? [];
  const full = { store, registry: ctx.registry, ui };

  // Khối NGOÀI CÙNG vừa đổi (khối con nằm trong khối cũng vừa đổi thì gộp vào khối cha)
  const outer = useMemo(() => {
    const docs = store.getState().docs;
    const ids = new Set(pending.map((c) => c.blockId));
    const res = new Map<string, { id: string; changes: AiChange[] }>();
    for (const c of pending) {
      let id = c.blockId;
      const blocks = docs[c.docId]?.blocks;
      if (blocks && c.kind !== "remove") {
        let cur = findBlock(blocks, id);
        while (cur?.parent) { if (ids.has(cur.parent.id) || INNER_OF.has(cur.parent.type)) id = cur.parent.id; cur = findBlock(blocks, cur.parent.id); }
      }
      const g = res.get(id) ?? { id, changes: [] };
      g.changes.push(c);
      res.set(id, g);
    }
    return [...res.values()];
  }, [pending, session?.version]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Dòng Trước/Sau của từng khối (nhãn Inspector, giá trị dễ đọc, chữ thêm / bỏ). */
  const rowsOf = useMemo(() => {
    const m = new Map<string, Array<ChangeRow & { change: AiChange }>>();
    for (const g of outer) m.set(g.id, g.changes.flatMap((c) => changeRows({ store, registry: ctx.registry, lang }, c).map((r) => ({ ...r, change: c }))));
    return m;
  }, [outer, store.getState().docs]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Vị trí khối trong tài liệu khung soạn (toạ độ cuộn), khối xoá: sát khối kề. */
  const docBox = (c: AiChange | { blockId: string; from?: AiChange["from"] }, id = c.blockId) => {
    const doc = ui.canvasDoc, sc = doc?.scrollingElement;
    if (!doc || !sc) return null;
    const at = (bid: string) => { const e = ui.blockEl(bid); if (!e) return null; const r = e.getBoundingClientRect(); return { top: r.top + sc.scrollTop, h: r.height, bottom: r.bottom + sc.scrollTop }; };
    let b = at(id);
    if (!b && c.from) { const p = c.from.prevId && at(c.from.prevId), n = c.from.nextId && at(c.from.nextId); b = p ? { top: p.bottom, h: 8, bottom: p.bottom + 8 } : n ? { top: n.top - 8, h: 8, bottom: n.top } : null; }
    return b ? { ...b, total: Math.max(sc.scrollHeight, 1) } : null;
  };

  // Viền nổi + vạch trên rãnh cuộn: một vòng rAF chỉ ghi transform / kích thước (không vẽ lại React)
  useEffect(() => {
    if (!session || !outer.length) return;
    let raf = 0;
    const tick = () => {
      const f = ui.canvasFrame?.getBoundingClientRect();
      if (f) {
        const rail = railRef.current;
        if (rail) { rail.style.transform = `translate3d(${f.right - 11}px,${f.top + 4}px,0)`; rail.style.height = `${Math.max(0, f.height - 8)}px`; }
        const rows: Array<{ el: HTMLElement; top: number; bottom: number }> = [];
        for (const g of outer) {
          const ring = ringRefs.current.get(g.id);
          const r = ui.blockRect(g.id);
          if (ring) {
            const vis = !!r && r.bottom > f.top && r.top < f.bottom;
            ring.style.visibility = vis ? "visible" : "hidden";
            if (r && vis) { ring.style.transform = `translate3d(${r.left}px,${r.top}px,0)`; ring.style.width = `${r.width}px`; ring.style.height = `${r.height}px`; }
          }
          if (g.id === card && cardRef.current) {
            const c = cardRef.current, vis = !!r && r.bottom > f.top && r.top < f.bottom;
            c.style.visibility = vis ? "visible" : "hidden";
            if (r && vis) c.style.transform = `translate3d(${Math.max(8, Math.min(r.left, f.right - c.offsetWidth - 16))}px,${Math.min(r.bottom + 8, f.bottom - c.offsetHeight - 8)}px,0)`;
          }
          const m = markRefs.current.get(g.id);
          const box = docBox(g.changes[0], g.id);
          if (m && box) { m.style.display = ""; m.style.visibility = ""; rows.push({ el: m, top: (box.top / box.total) * (f.height - 8), bottom: ((box.top + box.h) / box.total) * (f.height - 8) }); }
          else if (m) m.style.display = "none";
        }
        // khối liền nhau (cách nhau < 10px trên rãnh) gộp thành một vạch
        rows.sort((a, b) => a.top - b.top);
        let lead: (typeof rows)[number] | null = null;
        for (const row of rows) {
          if (lead && row.top - lead.bottom < 10) { lead.bottom = Math.max(lead.bottom, row.bottom); row.el.style.visibility = "hidden"; row.el.style.height = "0px"; lead.el.style.height = `${Math.max(10, lead.bottom - lead.top)}px`; }
          else { lead = row; row.el.style.transform = `translate3d(0,${row.top}px,0)`; row.el.style.height = `${Math.max(10, row.bottom - row.top)}px`; }
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [session, outer, ui, card]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Nhảy tới khối (vạch trên rãnh cuộn / xem từng chỗ) và cho viền sáng lại 3 giây. */
  const jump = (id: string) => {
    ui.blockEl(id)?.scrollIntoView({ block: "center", behavior: prefersReducedMotion() ? "auto" : "smooth" });
    setFlash((f) => ({ id, n: f.n + 1 }));
    setCard(id);
  };
  useEffect(() => { if (card && !outer.some((g) => g.id === card)) setCard(null); }, [outer, card]);
  useEffect(() => {
    if (!card) return;
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setCard(null); };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [card]);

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
    cursor.current ??= new AiCursor(document, ui);
    void cursor.current.goTo(ch.blockId, 1);
    ui.selectBlock?.(ch.blockId);
    setFlash((f) => ({ id: ch.blockId, n: f.n + 1 }));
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
  return (
    <div className="ecx-ai-review" data-ecx-ai-ui="">
      {outer.map((g) => g.changes.some((c) => c.kind !== "remove") && (
        <div key={`${g.id}:${flash.id === g.id ? flash.n : 0}`} className="ecx-ai-ring" aria-hidden="true" ref={(el) => { if (el) ringRefs.current.set(g.id, el); else ringRefs.current.delete(g.id); }}>
          {/* Đổi kiểu dáng / cấu trúc: nhãn ngắn trên viền ("Màu chữ hàng tiêu đề: xanh dương → đỏ") */}
          {g.changes.some((c) => c.kind === "attrs") && (rowsOf.get(g.id) ?? []).some((r) => !r.text) && <span className="ecx-ai-ring-label">{shortLabel((rowsOf.get(g.id) ?? []).filter((r) => !r.text), lang)}</span>}
        </div>
      ))}
      {card && rowsOf.get(card) && (
        <div ref={cardRef} className="ecx-ai-card" role="dialog" aria-label={labels.aiOpsMarker.replace("{kind}", rowsOf.get(card)![0]?.label ?? "")} style={{ visibility: "hidden" }}>
          <table>
            <thead><tr><th /><th>{labels.aiOpsBefore}</th><th>{labels.aiOpsAfter}</th></tr></thead>
            <tbody>
              {rowsOf.get(card)!.map((r, i) => (
                <tr key={`${r.key}:${i}`} data-ecx-ai-row={r.key} tabIndex={0} onClick={() => void revealControl(ui, r.change.blockId, r.key, r.tab)}
                  onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); void revealControl(ui, r.change.blockId, r.key, r.tab); } }}>
                  <th scope="row">{r.label}</th>
                  {r.text ? (
                    <td colSpan={2} className="ecx-ai-card-text">{r.text.map((p, k) => p.op === "same" ? <span key={k}>{p.text}</span> : <span key={k} className={p.op === "add" ? "ecx-ai-diff-add" : "ecx-ai-diff-remove"}>{p.text}</span>)}</td>
                  ) : (<>
                    <td>{r.colors?.before && <i className="ecx-ai-swatch" style={{ background: r.colors.before }} />}{r.before}</td>
                    <td>{r.colors?.after && <i className="ecx-ai-swatch" style={{ background: r.colors.after }} />}{r.after}</td>
                  </>)}
                </tr>
              ))}
            </tbody>
          </table>
          <div className="ecx-ai-card-acts">
            <button type="button" data-act="discard" onClick={() => { const g = outer.find((x) => x.id === card); setCard(null); if (g) for (const c of g.changes) void discardChange(full, session, c); }}>{labels.aiOpsDiscard}</button>
            <button type="button" data-act="keep" className="is-primary" onClick={() => { const g = outer.find((x) => x.id === card); setCard(null); if (g) for (const c of g.changes) keepChange(full, session, c); }}>{labels.aiOpsKeep}</button>
          </div>
        </div>
      )}
      <div className="ecx-ai-rail" ref={railRef}>
        {outer.map((g) => (
          <button key={g.id} type="button" className="ecx-ai-mark" data-ecx-ai-mark={g.changes[0].kind} aria-label={labels.aiOpsMarker.replace("{kind}", g.changes[0].label || labels.aiOpsAttrs)}
            ref={(el) => { if (el) markRefs.current.set(g.id, el); else markRefs.current.delete(g.id); }} onClick={() => jump(g.id)} />
        ))}
      </div>
      <div className="ecx-ai-bar" role="region" aria-label={labels.aiOpsChanged.replace("{n}", String(pending.length))}>
        <b>{labels.aiOpsChanged.replace("{n}", String(pending.length))}</b>
        {/* Một chỗ: tóm tắt bằng nhãn Inspector ("Độ thoáng ô: — → Rộng"), bấm mở thẻ Trước/Sau của khối đó */}
        {outer.length === 1 && (rowsOf.get(outer[0].id) ?? []).length > 0 && (
          <button type="button" data-act="open" className="ecx-ai-bar-summary" onClick={() => jump(outer[0].id)}>{shortLabel(rowsOf.get(outer[0].id)!, lang)}</button>
        )}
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

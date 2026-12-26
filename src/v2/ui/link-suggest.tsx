import { FileText } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useEditor, useEditorState, useUiTick } from "../context";
import { fold } from "../core/fold";
import type { LinkHit } from "../core/host";
import { useMsgs } from "../i18n";
import { insertLink } from "../text/link-trigger";
import { richViews } from "../text/rich-text";

/** Gợi ý trang / bài viết khi gõ `@` hoặc `[[` trong chữ. Con trỏ vẫn ở trong bài: phím mũi tên, Enter, Esc do ô chữ chuyển sang. */
export function LinkSuggest() {
  const { ui, store, host } = useEditor();
  const t = useMsgs("shortcuts");
  useUiTick();
  const editing = useEditorState((s) => s.selection.editing);
  const at = ui.linkAt;
  const open = !!at, query = at?.query ?? "";
  const [found, setFound] = useState<LinkHit[]>([]);
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => { if (at && editing !== at.blockId) ui.setLinkAt(null); }, [at, editing, ui]);
  useEffect(() => {
    if (!open || !host.searchLinks) return setFound([]);
    let alive = true;
    const done = (all: LinkHit[]) => { if (alive) { setFound(all); setActive(0); } };
    const timer = setTimeout(() => host.searchLinks!(query).then(done, () => done([])), 120);
    return () => { alive = false; clearTimeout(timer); };
  }, [open, query, host]);
  // Tìm của website dò cả nội dung bài: ở đây chỉ nhận trang có tên / đường dẫn khớp, vì Enter chèn ngay dòng đang sáng.
  // Lọc theo chữ đang gõ, không đợi máy chủ: danh sách của từ khoá trước không nuốt phím Enter.
  const hits = open ? found.filter((h) => fold(`${h.title} ${h.url}`).includes(fold(query))).slice(0, 8) : [];
  const pick = (hit: LinkHit) => {
    const view = at && richViews.get(at.blockId);
    ui.setLinkAt(null);
    if (view) insertLink(view, store, at.from, hit);
  };
  useEffect(() => {
    ui.linkKey = (key) => {
      if (!hits.length) return false;
      if (key === "ArrowDown") setActive((a) => (a + 1) % hits.length);
      else if (key === "ArrowUp") setActive((a) => (a + hits.length - 1) % hits.length);
      else if (key === "Escape") ui.dismissLink();
      else if (key === "Enter") pick(hits[active] ?? hits[0]);
      return true;
    };
    return () => { ui.linkKey = null; };
  });
  useLayoutEffect(() => { listRef.current?.querySelector(".is-active")?.scrollIntoView({ block: "nearest" }); }, [active]);
  if (!at || !hits.length) return null;
  const { rect } = at;
  const left = Math.round(Math.max(8, Math.min(rect.left, window.innerWidth - 328)));
  // Gần đáy màn hình: mở lên trên để không che dòng đang gõ
  const place = rect.bottom + 300 > window.innerHeight && rect.top > 300 ? { bottom: Math.round(window.innerHeight - rect.top + 6) } : { top: Math.round(rect.bottom + 6) };
  return (
    <div className="ecx-popover ecx-inserter-popover ecx-link-suggest" style={{ left, ...place }} onMouseDown={(e) => e.preventDefault()}>
      <div ref={listRef} className="ecx-inserter-list" role="listbox" aria-label={t.siteLink}>
        {hits.map((h, i) => (
          <button key={h.url + i} type="button" role="option" aria-selected={i === active} className={i === active ? "is-active" : undefined} onMouseEnter={() => setActive(i)} onClick={() => pick(h)}>
            <FileText className="ecx-icon" /><span><b>{h.title || h.url}</b><small>{h.url}</small></span>{h.type && <small>{h.type}</small>}
          </button>
        ))}
      </div>
    </div>
  );
}

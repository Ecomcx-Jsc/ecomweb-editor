import { X } from "lucide-react";
import { useEffect, useState } from "react";
import { TextInput } from "../../kit";
import { useEditor } from "../context";
import type { LinkHit } from "../core/host";
import { pickedOf, searchQueryOf } from "./link-field-logic";

/** Ô Liên kết chung: gõ URL hoặc gõ chữ để tìm bài/trang (host.searchLinks); chọn → thẻ gọn. Không có searchLinks → ô URL thường. */
export function LinkField({ value, onChange, label, placeholder, newTab, plain }: {
  value: string; onChange(v: string | undefined): void; label: string; placeholder?: string;
  /** Nút "Mở tab mới" (thuộc tính target/rel của khối) — bỏ qua nếu khối không có. */
  newTab?: { on: boolean; onChange(on: boolean): void };
  /** Chỉ ô URL thường, không gợi ý bài nội bộ (vd. nhúng). */
  plain?: boolean;
}) {
  const { host, labels } = useEditor();
  const search = plain ? undefined : host.searchLinks;
  const [draft, setDraft] = useState<string | null>(null); // chữ đang gõ (chưa phải URL)
  const [picked, setPicked] = useState<LinkHit | null>(null);
  const [editing, setEditing] = useState(false);
  const [hits, setHits] = useState<LinkHit[]>([]);
  const [pick, setPick] = useState(-1);
  const shown = draft ?? value;
  const q = search ? searchQueryOf(shown) : null;
  useEffect(() => {
    if (q === null) { setHits([]); setPick(-1); return; }
    let alive = true;
    const h = setTimeout(() => { search!(q).then((r) => { if (alive) { setHits(r); setPick(-1); } }).catch(() => { if (alive) setHits([]); }); }, 220);
    return () => { alive = false; clearTimeout(h); };
  }, [q, search]);
  const choose = (h: LinkHit) => { setPicked(h); setDraft(null); setHits([]); setPick(-1); setEditing(false); onChange(h.url); };
  const card = !editing ? pickedOf(value, picked) : null;
  return (
    <div className="ecx-link-field">
      {card ? (
        <span className="ecx-link-card">
          <button type="button" className="ecx-link-card-main" onClick={() => setEditing(true)} aria-label={`${label}: ${labels.linkEdit}`}>
            <span className="ecx-link-card-title">{card.title || card.url}</span><span className="ecx-link-card-url">{card.url}</span>
          </button>
          <button type="button" className="ecx-tool" aria-label={labels.linkClear} onClick={() => { setPicked(null); onChange(undefined); }}><X className="ecx-icon ecx-icon-sm" /></button>
        </span>
      ) : (
        <>
          <TextInput type="text" inputMode="url" aria-label={label} placeholder={placeholder ?? (search ? labels.linkSearchPlaceholder : "https://…")} value={shown} autoFocus={editing}
            role={search ? "combobox" : undefined} aria-expanded={search ? hits.length > 0 : undefined} aria-autocomplete={search ? "list" : undefined}
            onChange={(e) => { const v = e.target.value; setPicked(null); if (search && searchQueryOf(v) !== null) setDraft(v); else { setDraft(null); onChange(v || undefined); } }}
            onBlur={() => { setEditing(false); setDraft(null); }}
            onKeyDown={(e) => {
              if (!hits.length) return;
              if (e.key === "ArrowDown") { e.preventDefault(); setPick((i) => (i + 1) % hits.length); }
              else if (e.key === "ArrowUp") { e.preventDefault(); setPick((i) => (i <= 0 ? hits.length - 1 : i - 1)); }
              else if (e.key === "Enter" && pick >= 0) { e.preventDefault(); choose(hits[pick]); }
            }} />
          {hits.length > 0 && (
            <ul role="listbox" className="ecx-link-hits">
              {hits.map((h, i) => (
                <li key={h.url + i} role="option" aria-selected={i === pick}>
                  <button type="button" className={i === pick ? "is-active" : undefined} onMouseDown={(e) => { e.preventDefault(); choose(h); }}>
                    <span className="ecx-link-hit-main">{h.title || h.url}<span className="ecx-link-hit-url">{h.url}</span></span>
                    {h.type && <span className="ecx-link-hit-type">{h.type}</span>}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      {newTab && <label className="ecx-check-row"><input type="checkbox" role="switch" className="ecx-switch" checked={newTab.on} onChange={(e) => newTab.onChange(e.target.checked)} /> {labels.openNewTab}</label>}
    </div>
  );
}

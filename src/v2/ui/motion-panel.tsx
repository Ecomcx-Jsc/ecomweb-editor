import { MOTION_EASE, MOTION_HOVER, MOTION_IN, MOTION_LOOP, MOTION_PARALLAX, normalizeStyle, type BlockStyle } from "@ecomcx/ecomweb-content";
import { PickTiles, motionHoverThumb, motionInThumb } from "./option-thumbs";
import { Play } from "lucide-react";
import { useEffect, useState, useSyncExternalStore } from "react";
import { onAnimationsChange, pluginAnimations } from "../../shared/animation-store";
import { useEditor, useEditorState } from "../context";
import { useMsgs } from "../i18n";
import { Row, Section, Seg, cx } from "./style-controls";
import { Checkbox, Select, TextInput } from "../../kit";

/**
 * Mục "Chuyển động" của tab Kiểu dáng (attrs.style.motion, @ecomcx/ecomweb-content 1.16): hiệu ứng khi cuộn tới và khi rê chuột,
 * chọn bằng một cú bấm. Hiệu ứng lõi hiện thành chip; hiệu ứng của plugin (registerAnimation) nằm trong danh sách "Hiệu ứng khác".
 * Chọn xong tự chạy thử ngay trong khung soạn; nút "Xem thử" chạy lại. Khung soạn không bao giờ ẩn khối (chỉ website mới ẩn trước khi cuộn tới).
 */
type Motion = NonNullable<BlockStyle["motion"]>;


const DELAYS = [0, 100, 200, 300, 500, 800, 1200];
const DURATION_MS = { fast: 300, normal: 600, slow: 1000 } as const;

/** Chạy lại hiệu ứng cuộn của một khối trong khung soạn: gỡ rồi đặt lại `is-in` (CSS của khối gắn animation vào `.is-in`). */
export function previewMotion(el: HTMLElement | null, m: Motion | undefined) {
  if (!el || !m?.in) return;
  el.classList.remove("is-in");
  void el.offsetWidth; // đo lại để trình duyệt khởi động lại animation
  el.classList.add("is-in");
  const total = (m.durationMs ?? DURATION_MS[m.duration ?? "normal"]) + (m.delay ?? 0) + (m.stagger ? 12 * (m.staggerStep ?? 80) : 0) + 100;
  window.setTimeout(() => el.classList.remove("is-in"), total);
}

const STAGGER_ATOMS = new Set(["gallery", "iconList", "socialLinks"]);

/** Ô nhập số mili giây: gõ xong (Enter hoặc rời ô) mới áp, kẹp trong khoảng cho phép; để trống = về mặc định. */
function MsField({ label, value, min, max, onCommit }: { label: string; value: number; min: number; max: number; onCommit(v: number | undefined): void }) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  const commit = () => {
    const t = text.trim();
    if (!t) return onCommit(undefined);
    const n = Math.round(Number(t));
    if (!Number.isFinite(n)) return setText(String(value));
    const v = Math.min(max, Math.max(min, n));
    setText(String(v));
    onCommit(v);
  };
  return (
    <label className="ecx-ms">
      <TextInput type="number" inputMode="numeric" min={min} max={max} step={10} value={text} aria-label={label} title={label} onChange={(e) => setText(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); commit(); } }} />
      <span className="ecx-ms-unit" aria-hidden>ms</span>
    </label>
  );
}

const STEP_PRESETS = [40, 80, 160] as const;

export function MotionPanel({ type, style: raw, onChange }: { type: string; style: unknown; onChange(style: BlockStyle | null): void }) {
  const { labels, registry, ui } = useEditor();
  const t = useMsgs("motion");
  const plugin = useSyncExternalStore(onAnimationsChange, pluginAnimations, pluginAnimations);
  const sel = useEditorState((s) => s.selection);
  const blockId = sel.ids[0] ?? sel.editing;
  const style: BlockStyle = normalizeStyle(raw) ?? {};
  const m: Motion = style.motion ?? {};
  // Khối con hiện lần lượt: container, và khối dạng danh sách (mục / ảnh là phần tử con trực tiếp trên website)
  const container = registry.get(type)?.kind === "container" || STAGGER_ATOMS.has(type);

  const set = (patch: Partial<Motion>, preview = false) => {
    const next: Record<string, unknown> = { ...m, ...patch };
    for (const k of Object.keys(next)) if (next[k] === undefined || next[k] === false) delete next[k];
    const merged = normalizeStyle({ ...style, motion: Object.keys(next).length ? next : undefined }) ?? null;
    onChange(merged);
    // Chờ khung soạn nhận CSS mới của khối rồi mới chạy thử
    if (preview) window.setTimeout(() => previewMotion(blockId ? ui.blockEl(blockId) : null, merged?.motion), 120);
  };

  const ct = useMsgs("controls");
  const coreIn = MOTION_IN as readonly string[];
  const isPlugin = !!m.in && !coreIn.includes(m.in);
  const groups = new Map<string, typeof plugin>();
  for (const e of plugin) groups.set(e.group ?? t.plugin, [...(groups.get(e.group ?? t.plugin) ?? []), e]);

  return (
    <Section title={t.title} defaultOpen={false} modified={!!style.motion} summary={m.in ? (t.in as Record<string, string>)[m.in] ?? m.in : ct.noMotion} onReset={() => onChange(normalizeStyle({ ...style, motion: undefined }) ?? null)}>
      <Row k="motion.in" label={t.scroll}>
        <PickTiles label={t.scroll} value={m.in && (MOTION_IN as readonly string[]).includes(m.in) ? m.in : undefined} none={{ label: t.none }}
          options={MOTION_IN.map((id) => ({ id, label: t.in[id], thumb: motionInThumb(id) }))}
          onChange={(v) => (v === undefined ? set({ in: undefined, duration: undefined, durationMs: undefined, delay: undefined, repeat: undefined, stagger: undefined, staggerStep: undefined }) : set({ in: v }, true))} />
        {plugin.length > 0 && (
          <Select aria-label={t.more} value={isPlugin ? m.in : ""} onChange={(e) => e.target.value && set({ in: e.target.value }, true)}>
            <option value="">{t.more}…</option>
            {[...groups].map(([g, list]) => <optgroup key={g} label={g}>{list.map((e) => <option key={e.id} value={e.id}>{e.label}</option>)}</optgroup>)}
          </Select>
        )}
        {isPlugin && !plugin.some((e) => e.id === m.in) && <p className="ecx-muted">{m.in}</p>}
      </Row>

      {m.in && (
        <>
          <Row k="motion.duration" label={t.speed}>
            <Seg label={t.speed} value={m.durationMs ? undefined : m.duration ?? "normal"} onChange={(v) => set({ duration: !v || v === "normal" ? undefined : v, durationMs: undefined }, true)}
              options={[["fast", t.fast, t.fast], ["normal", t.normal, t.normal], ["slow", t.slow, t.slow]]} />
            <MsField label={t.custom} value={m.durationMs ?? DURATION_MS[m.duration ?? "normal"]} min={100} max={5000} onCommit={(v) => set({ duration: undefined, durationMs: v }, true)} />
          </Row>
          <Row k="motion.ease" label={t.ease}>
            <Select aria-label={t.ease} value={m.ease ?? "smooth"} onChange={(e) => set({ ease: e.target.value === "smooth" ? undefined : (e.target.value as Motion["ease"]) }, true)}>
              {MOTION_EASE.map((id) => <option key={id} value={id}>{t.eases[id]}</option>)}
            </Select>
          </Row>
          <Row k="motion.delay" label={t.delay}>
            <div className="ecx-ms-row">
              <Select aria-label={t.delay} value={m.delay ?? 0} onChange={(e) => set({ delay: Number(e.target.value) || undefined }, true)}>
                {[...new Set([...DELAYS, m.delay ?? 0])].sort((a, b) => a - b).map((d) => <option key={d} value={d}>{d} ms</option>)}
              </Select>
              <MsField label={t.custom} value={m.delay ?? 0} min={0} max={3000} onCommit={(v) => set({ delay: v || undefined }, true)} />
            </div>
          </Row>
          {container && <Checkbox data-ecx-key="motion.stagger" checked={!!m.stagger} onChange={(e) => set({ stagger: e.target.checked || undefined, staggerStep: e.target.checked ? m.staggerStep : undefined }, true)} label={t.stagger} />}
          {container && m.stagger && (
            <Row k="motion.staggerStep" label={t.step}>
              <Seg label={t.step} value={m.staggerStep && !(STEP_PRESETS as readonly number[]).includes(m.staggerStep) ? undefined : String(m.staggerStep ?? 80)} onChange={(v) => set({ staggerStep: v && v !== "80" ? Number(v) : undefined }, true)}
                options={[["40", t.stepTight, t.stepTight], ["80", t.stepNormal, t.stepNormal], ["160", t.stepLoose, t.stepLoose]]} />
              <MsField label={t.custom} value={m.staggerStep ?? 80} min={10} max={1000} onCommit={(v) => set({ staggerStep: v }, true)} />
            </Row>
          )}
          <Checkbox data-ecx-key="motion.repeat" checked={!!m.repeat} onChange={(e) => set({ repeat: e.target.checked || undefined })} label={t.repeat} />
          <button type="button" className="ecx-link-btn" onClick={() => previewMotion(blockId ? ui.blockEl(blockId) : null, m)}><Play className="ecx-icon ecx-icon-sm" aria-hidden /> {t.preview}</button>
        </>
      )}

      <Row k="motion.loop" label={t.loop}>
        <PickTiles label={t.loop} value={m.loop} none={{ label: t.none }} options={MOTION_LOOP.map((id) => ({ id, label: t.loops[id], thumb: motionHoverThumb("grow") }))} onChange={(v) => set({ loop: v as Motion["loop"], parallax: v ? undefined : m.parallax })} />
      </Row>
      {!m.in && !m.loop && (
        <Row k="motion.parallax" label={t.parallax}>
          <Select aria-label={t.parallax} value={m.parallax ?? ""} onChange={(e) => set({ parallax: (e.target.value || undefined) as Motion["parallax"] })}>
            <option value="">{t.none}</option>
            {MOTION_PARALLAX.map((id) => <option key={id} value={id}>{t.parallaxes[id]}</option>)}
          </Select>
          <p className="ecx-muted">{t.parallaxHint}</p>
        </Row>
      )}
      <Row k="motion.hover" label={t.hover}>
        <PickTiles label={t.hover} value={m.hover} none={{ label: t.none }} options={MOTION_HOVER.map((id) => ({ id, label: t.hv[id], thumb: motionHoverThumb(id) }))} onChange={(v) => set({ hover: v as (typeof MOTION_HOVER)[number] | undefined })} />
      </Row>
    </Section>
  );
}

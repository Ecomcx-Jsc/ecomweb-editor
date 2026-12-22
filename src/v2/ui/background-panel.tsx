import { useHidden } from "./one-home-context";
import { tab0 } from "./roving";
import { overridesOf } from "./device-logic";
import { deviceValue, withDevice, normalizeStyle, type BlockBackground, type BlockStyle, type Device } from "@ecomcx/ecomweb-content";
import { useState } from "react";
import type { MediaItem } from "../../shared/types";
import { useEditor } from "../context";
import { mediaSrcsets } from "../core/media";
import { useMsgs } from "../i18n";
import { ColorInput } from "./color-field";
import { GradientField } from "./layout-panel";
import { Row, Section, Seg, StateTabs, cx } from "./style-controls";
import { controlFilter } from "./style-supports";
import { Button, Checkbox, Select, TextInput } from "../../kit";

/** Điểm lấy nét chọn nhanh: lưới 3×3 (trên-trái … dưới-phải). */
const POSITIONS = ["0% 0%", "50% 0%", "100% 0%", "0% 50%", "50% 50%", "100% 50%", "0% 100%", "50% 100%", "100% 100%"];
type Kind = "color" | "gradient" | "image";

/**
 * Ô Nền thống nhất (như nhóm Background của Elementor): thẻ Thường / Rê chuột, loại Màu | Chuyển màu | Ảnh.
 * Không có kho riêng — ghi vào trường sẵn có: style.color.background, style.gradient, style.background (ảnh theo khổ, cách phủ,
 * điểm lấy nét, lặp, cố định, lớp phủ), style.hover.color.background. Khối bìa: ảnh / lớp phủ / cố định là attrs của khối
 * (src, overlay, opacity, fixed, focal) — ảnh bìa là <img> phủ kín, chữ nằm trên. Nhóm có màu nền cũ (attrs.background) được
 * hiện và chuyển sang style khi sửa.
 */
export function BackgroundControl({ type, attrs, setAttrs, device }: { type: string; attrs: Record<string, any>; setAttrs(a: Record<string, unknown>): void; device: Device }) {
  const { host, registry } = useEditor();
  const allow = controlFilter(host.controls?.hide, registry.get(type));
  const t = useMsgs("background");
  const b = useMsgs("blockStyle");
  const cover = type === "cover";
  const hidden = useHidden();
  /** Loại nền đã có ô ở mục phần của khối (ONE_HOME) thì không chọn ở đây. */
  const kinds = (["color", "gradient", "image"] as const).filter((k) => k === "image" || !hidden(k === "color" ? "style:color.background" : "style:gradient"));
  const style: BlockStyle = normalizeStyle(attrs.style) ?? {};
  const bg: BlockBackground = style.background ?? {};
  const legacy = type === "group" && typeof attrs.background === "string" ? attrs.background : undefined;
  const hasImage = cover ? !!attrs.src : !!bg.image;
  const [chosen, setKind] = useState<Kind>(hasImage ? "image" : style.gradient ? "gradient" : "color");
  const kind: Kind = kinds.includes(chosen) ? chosen : "image";
  const [state, setState] = useState<"normal" | "hover">("normal");
  const [url, setUrl] = useState("");

  const commitStyle = (next: BlockStyle, extra: Record<string, unknown> = {}) => setAttrs({ ...extra, style: normalizeStyle(next) ?? undefined });
  const setBg = (patch: Record<string, unknown>) => commitStyle({ ...style, background: { ...bg, ...patch } as BlockBackground });
  // Ảnh nền chỉ nhận đường dẫn tương đối hoặc https → URL media cùng website (site http) đổi thành "/uploads/…"
  const sameOriginPath = (v: string) => { try { const u = new URL(v, location.href); return u.origin === location.origin ? u.pathname + u.search : v; } catch { return v; } };
  /** Giá trị theo khổ đang chọn (ảnh, cách phủ, điểm lấy nét). */
  const setAt = (k: "image" | "size" | "position", v: string | undefined) => {
    const r: Record<string, string | undefined> = { ...(bg[k] ?? {}) };
    if (v && k === "image") v = sameOriginPath(v);
    if (v) r[device] = v; else delete r[device];
    setBg({ [k]: Object.keys(r).length ? r : undefined, ...(k === "image" && device === "base" ? { imageSet: undefined } : {}) });
  };
  /** Màu riêng của khổ tablet / điện thoại (máy tính dùng style.color.background). */
  /** Màu nền theo khổ nằm ở style.color.background (cùng khoá với tab Kiểu dáng); `background.color` (cũ) vẫn đọc được cho khổ nhỏ. */
  const ownColor = (d: Device) => deviceValue(style.color?.background, d) ?? (d === "base" ? legacy : bg.color?.[d]);
  const setColor = (v: string | undefined) => {
    const next: BlockStyle = { ...style, color: { ...style.color, background: withDevice(style.color?.background, device, v) } };
    if (device !== "base") {
      if (bg.color?.[device]) { const c = { ...bg.color }; delete c[device]; next.background = { ...bg, color: Object.keys(c).length ? c : undefined }; }
      return commitStyle(next);
    }
    if (legacy === undefined) return commitStyle(next);
    // Màu cũ của nhóm kéo theo khoảng đệm + bo góc trong vỏ → giữ nguyên dáng khi chuyển sang style
    if (!next.radius && attrs.align !== "full") next.radius = "12px";
    commitStyle(next, { background: undefined, ...(attrs.padding ? {} : { padding: "medium" }) });
  };

  const image = cover ? (attrs.src as string | undefined) : bg.image?.[device];
  const inherited = cover ? undefined : device === "mobile" ? bg.image?.tablet ?? bg.image?.base : device === "tablet" ? bg.image?.base : undefined;
  const focal = cover ? (typeof attrs.focal === "string" ? attrs.focal : undefined) : bg.position?.[device];
  const setImage = (src: string | undefined, item?: { alt?: string; id?: unknown }) => cover
    ? setAttrs({ src: src ? sameOriginPath(src) : undefined, ...(item ? { alt: item.alt || undefined, mediaId: item.id } : src ? {} : { mediaId: undefined }) })
    : setAt("image", src);
  /** Ảnh nền máy tính chọn từ thư viện: ghi kèm các cỡ thật của ảnh → website chọn file vừa màn hình (ảnh gốc là cỡ lớn nhất). */
  const pickBase = (item: MediaItem) => {
    const set = mediaSrcsets(item).srcset?.split(",").map((p) => { const [u, w] = p.trim().split(/\s+/); return `${sameOriginPath(u)} ${w}`; }).join(", ");
    setBg({ image: { ...(bg.image ?? {}), base: sameOriginPath(item.url) }, imageSet: set });
  };
  const pick = async () => {
    const [item] = (await host.media?.pick({ kind: "image", multiple: false })) ?? [];
    if (!item) return;
    if (!cover && device === "base") pickBase(item); else setImage(item.sizes?.large?.url ?? item.url, item);
  };
  const overlay = cover ? attrs.overlay : bg.overlay;
  const opacity = cover ? Number(attrs.opacity ?? 50) : bg.overlayOpacity ?? 50;
  const setOverlay = (v: string | undefined) => cover ? setAttrs({ overlay: v }) : setBg({ overlay: v, overlayOpacity: v ? bg.overlayOpacity : undefined });
  const setOpacity = (n: number) => cover ? setAttrs({ opacity: n === 50 ? undefined : n }) : setBg({ overlayOpacity: n === 50 ? undefined : n });
  const modified = !!(style.color?.background || style.gradient || style.background || style.hover?.color?.background || legacy || (cover && (attrs.src || attrs.overlay)));
  const reset = () => {
    const next: BlockStyle = { ...style, gradient: undefined, background: undefined, color: { ...style.color, background: undefined }, hover: style.hover && { ...style.hover, color: { ...style.hover.color, background: undefined } } };
    commitStyle(next, { ...(legacy ? { background: undefined } : {}), ...(cover ? { src: undefined, mediaId: undefined, overlay: undefined, opacity: undefined, fixed: undefined, focal: undefined } : {}) });
  };

  const ovKind: "color" | "gradient" | "image" = bg.overlayImage ? "image" : bg.overlayGradient ? "gradient" : "color";
  const [ovTab, setOvTab] = useState<"color" | "gradient" | "image" | null>(null);
  const ovShown = ovTab ?? ovKind;
  const hasOv = !!(overlay || bg.overlayGradient || bg.overlayImage);
  const pickOverlayImage = async () => {
    const [item] = (await host.media?.pick({ kind: "image", multiple: false })) ?? [];
    if (item) setBg({ overlayImage: item.sizes?.large?.url ?? item.url, overlayOpacity: bg.overlayOpacity });
  };
  const BLENDS = ["multiply", "screen", "overlay", "darken", "lighten", "color-dodge", "color-burn", "difference", "exclusion", "hue", "saturation", "color", "luminosity"];
  const overlayFields = (
    <>
      {!cover && (
        <Row k="background.overlay" label={t.overlayType}>
          <div role="radiogroup" aria-label={t.overlayType} className="ecx-seg is-text">
            {(["color", "gradient", "image"] as const).map((k) => (
              <button key={k} type="button" role="radio" aria-checked={ovShown === k} tabIndex={ovShown === k ? 0 : -1} className={cx("ecx-seg-btn", ovShown === k && "is-active")} onClick={() => setOvTab(k)}>{b.bg[k]}</button>
            ))}
          </div>
        </Row>
      )}
      {(cover || ovShown === "color") && <ColorInput label={t.overlay} value={overlay} onChange={setOverlay} />}
      {!cover && ovShown === "gradient" && <Row k="background.overlayGradient" label={b.bg.gradient}><GradientField value={bg.overlayGradient} onChange={(g) => setBg({ overlayGradient: g, overlayOpacity: g ? bg.overlayOpacity : undefined })} /></Row>}
      {!cover && ovShown === "image" && (
        <Row k="background.overlayImage" label={t.image}>
          <div className="ecx-bg-actions">
            {host.media && <Button onClick={pickOverlayImage}>{bg.overlayImage ? t.replace : t.choose}</Button>}
            {bg.overlayImage && <Button onClick={() => setBg({ overlayImage: undefined })}>{t.remove}</Button>}
          </div>
        </Row>
      )}
      {!cover && hasOv && (
        <Row k="background.overlayBlend" label={t.overlayBlend}>
          <Select aria-label={t.overlayBlend} value={bg.overlayBlend ?? ""} onChange={(e) => setBg({ overlayBlend: e.target.value || undefined })}>
            <option value="">{t.blendNormal}</option>
            {BLENDS.map((x) => <option key={x} value={x}>{(t as Record<string, string>)[`blend_${x.replace(/-/g, "_")}`] ?? x}</option>)}
          </Select>
        </Row>
      )}
      {(hasOv || (cover && attrs.src)) && (
        <Row k="background.overlayOpacity" label={`${t.opacity}: ${opacity}%`}>
          <input type="range" min={0} max={100} step={5} value={opacity} aria-label={t.opacity} onChange={(e) => setOpacity(Number(e.target.value))} />
        </Row>
      )}
    </>
  );
  // Nơi dùng ẩn cả mục Nền (host.controls.hide / supports.hideControls)
  if (!allow("background")) return null;
  return (
    <>
    <Section title={b.bg.title} modified={modified} onReset={reset} defaultOpen={type === "group" ? true : undefined}>
      <StateTabs show={!hidden("style:hover.color.background")} value={state} onChange={setState}>
      {state === "hover" && !hidden("style:hover.color.background") ? (
        <>
          <ColorInput label={b.bg.hoverColor} value={deviceValue(style.hover?.color?.background, device)} onChange={(v) => commitStyle({ ...style, hover: { ...style.hover, color: { ...style.hover?.color, background: withDevice(style.hover?.color?.background, device, v) } } })} />
          <p className="ecx-muted">{b.bg.hoverNote}</p>
        </>
      ) : (
        <>
          <Row k="background" label={b.bg.type}>
            <div role="radiogroup" aria-label={b.bg.type} className="ecx-seg is-text">
              {kinds.filter((k) => k !== "gradient" || allow("gradient") || kind === "gradient").map((k) => (
                <button key={k} type="button" role="radio" aria-checked={kind === k} tabIndex={kind === k ? 0 : -1} className={cx("ecx-seg-btn", kind === k && "is-active")} onClick={() => setKind(k)}>{b.bg[k]}</button>
              ))}
            </div>
          </Row>
          {kind === "color" && (
            <>
              <Row k="color.background" label={b.bg.color} device={device} overrides={(["base", "tablet", "mobile"] as const).filter((d) => d !== device && ownColor(d))}><ColorInput label={b.bg.color} value={ownColor(device)} onChange={setColor} /></Row>
              {device !== "base" && !ownColor(device) && <p className="ecx-muted">{b.bg.colorInherit}</p>}
              {legacy && !style.color?.background && <p className="ecx-muted">{b.bg.legacy}</p>}
            </>
          )}
          {kind === "gradient" && <Row k="gradient" label={b.bg.gradient} device={device} overrides={overridesOf(style.gradient, device)}><GradientField value={deviceValue(style.gradient, device)} onChange={(g) => commitStyle({ ...style, gradient: withDevice(style.gradient, device, g) })} /></Row>}
          {kind === "image" && (
            <>
              <Row k="background.image" label={t.image} device={cover ? undefined : device} overrides={cover ? undefined : overridesOf(bg.image, device)}>
                <div className="ecx-bg-image">
                  {(image ?? inherited) && <img src={image ?? inherited} alt="" className={cx("ecx-bg-thumb", !image && "is-inherited")} style={{ objectPosition: focal ?? bg.position?.base ?? "50% 50%" }} />}
                  <div className="ecx-bg-actions">
                    {host.media && <Button onClick={pick}>{image ? t.replace : t.choose}</Button>}
                    {image && <Button onClick={() => setImage(undefined)}>{t.remove}</Button>}
                  </div>
                  {!host.media && (
                    <TextInput value={url} placeholder="https://…" aria-label={t.url}
                      onChange={(e) => setUrl(e.target.value)} onBlur={() => { setImage(url.trim() || undefined); setUrl(""); }} />
                  )}
                  {inherited && !image && <p className="ecx-muted">{t.inherited}</p>}
                </div>
              </Row>
              {!cover && (
                <Row k="background.video" label={t.video}>
                  <TextInput type="url" inputMode="url" aria-label={t.video} placeholder="/uploads/video.mp4" value={bg.video ?? ""} onChange={(e) => setBg({ video: e.target.value.trim() || undefined })} />
                  <p className="ecx-field-help">{t.videoHint}</p>
                </Row>
              )}
              {hasImage && (
                <>
                  {!cover && (
                    <Row k="background.size" label={t.size} device={device} overrides={overridesOf(bg.size, device)}>
                      <Seg label={t.size} value={bg.size?.[device]} onChange={(v) => setAt("size", v)}
                        options={[["cover", t.cover, t.cover_help], ["contain", t.contain, t.contain_help], ["auto", t.auto, t.auto_help]]} />
                    </Row>
                  )}
                  <Row k="background.position" label={t.focal} device={cover ? undefined : device} overrides={cover ? undefined : overridesOf(bg.position, device)}>
                    <div role="radiogroup" aria-label={t.focal} className="ecx-bg-focal">
                      {POSITIONS.map((p, i) => {
                        const on = (focal ?? (cover || device === "base" ? "50% 50%" : undefined)) === p;
                        const v = p === "50% 50%" && (cover || device === "base") ? undefined : p;
                        return <button key={p} type="button" role="radio" aria-checked={on} tabIndex={tab0(on, i, POSITIONS.includes(focal ?? (cover || device === "base" ? "50% 50%" : "")))} title={p} aria-label={p} className={cx("ecx-bg-focal-dot", on && "is-active")}
                          onClick={() => (cover ? setAttrs({ focal: v }) : setAt("position", v))} />;
                      })}
                    </div>
                  </Row>
                  {!cover && <Checkbox data-ecx-key="background.repeat" checked={!!bg.repeat} onChange={(e) => setBg({ repeat: e.target.checked || undefined })} label={t.repeat} />}
                  <Checkbox data-ecx-key="background.fixed" checked={cover ? !!attrs.fixed : !!bg.fixed} onChange={(e) => (cover ? setAttrs({ fixed: e.target.checked || undefined }) : setBg({ fixed: e.target.checked || undefined }))} label={t.fixed} />
                  {!cover && (
                    <>
                      <Row k="background.imageOpacity" label={`${t.imageOpacity}: ${bg.imageOpacity ?? 100}%`}>
                        <input type="range" min={0} max={100} step={5} value={bg.imageOpacity ?? 100} aria-label={t.imageOpacity} onChange={(e) => setBg({ imageOpacity: Number(e.target.value) >= 100 ? undefined : Number(e.target.value) })} />
                      </Row>
                      <Row k="background.imageBlur" label={`${t.imageBlur}: ${bg.imageBlur ?? 0}px`}>
                        <input type="range" min={0} max={40} step={1} value={bg.imageBlur ?? 0} aria-label={t.imageBlur} onChange={(e) => setBg({ imageBlur: Number(e.target.value) || undefined })} />
                      </Row>
                      <Row k="background.imageBlend" label={t.imageBlend}>
                        <Select aria-label={t.imageBlend} value={bg.imageBlend ?? ""} onChange={(e) => setBg({ imageBlend: e.target.value || undefined })}>
                          <option value="">{t.blendNormal}</option>
                          {BLENDS.map((x) => <option key={x} value={x}>{(t as Record<string, string>)[`blend_${x.replace(/-/g, "_")}`] ?? x}</option>)}
                        </Select>
                      </Row>
                    </>
                  )}
                </>
              )}
              {cover && overlayFields}
            </>
          )}
        </>
      )}
      </StateTabs>
    </Section>
    {/* Lớp phủ nền: mục riêng (phủ lên màu / chuyển màu / ảnh), như bộ khối lớn */}
    {!cover && allow("overlay") && <Section title={t.overlayTitle} modified={hasOv} onReset={() => setBg({ overlay: undefined, overlayOpacity: undefined, overlayGradient: undefined, overlayImage: undefined, overlayBlend: undefined })} defaultOpen={hasOv ? true : undefined}>{overlayFields}</Section>}
    </>
  );
}

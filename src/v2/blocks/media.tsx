import { makeBlock } from "../core/model";
import { SOCIAL_ICONS } from "./social-icons";
import { blockShell, carouselConfig, carouselData, carouselVars, embedCustom, embedInfo, imageFx, isSafeUrl, sizedImage } from "@ecomcx/ecomweb-content";
import { ArrowDown, ArrowUp, Code2, File as FileIcon, Image as ImageIcon, Images, ListTree, Music, Plus, Share2, Video, Globe, X } from "lucide-react";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { useEditor } from "../context";
import { LinkField } from "../ui/link-field";
import { AiAltButton } from "../ui/ai";
import type { BlockEditProps, BlockType } from "../core/registry";
import { RichText } from "../text/rich-text";
import { BoundText, useBindingPreview } from "../ui/bindings";
import { ImageHandle, useActiveWithin } from "./resize";
import { sanitizeServerHtml } from "../canvas/server-html";
import { mediaAttrs } from "../ui/media-actions";
import { LinkPlaceholder, MediaPlaceholder } from "../ui/placeholders";
import type { MediaItem, MediaKind } from "../../shared/types";
import { useMsgs } from "../i18n";
import { format } from "../../i18n";
import { Button, Select, TextInput } from "../../kit";

const cx = (...c: unknown[]) => c.filter((x): x is string => typeof x === "string" && x !== "").join(" ");
const safe = (u: unknown) => (typeof u === "string" && isSafeUrl(u) ? u : "");

/** Ô trống của khối media: vùng kéo thả + Tải lên / Thư viện / URL (bộ ô giữ chỗ dùng chung). */
function MediaDrop({ blockId, kind, blockProps }: { blockId: string; kind: MediaKind; blockProps: BlockEditProps["blockProps"] }) {
  const { store } = useEditor();
  return <MediaPlaceholder kind={kind} blockProps={blockProps} onSelect={(items) => store.setAttrs([blockId], mediaAttrs(kind, items))} onUrl={kind === "gallery" ? undefined : (url) => store.setAttrs([blockId], { src: url })} />;
}

function ImageAiTools({ attrs, setAttrs }: BlockEditProps) { return <AiAltButton attrs={attrs} setAttrs={setAttrs} />; }

function ImageEdit({ block, blockProps, setAttrs, editable, selected }: BlockEditProps) {
  const a = block.attrs;
  const tp = useMsgs("placeholders");
  const bSrc = useBindingPreview(block, "src"), bAlt = useBindingPreview(block, "alt"), bCap = useBindingPreview(block, "caption");
  const sz = bSrc.bound ? null : sizedImage(a); // cỡ Nhỏ / Vừa: giống website (bản thu nhỏ, đúng cỡ)
  const src = bSrc.bound ? safe(bSrc.value) : safe(sz?.src ?? a.src);
  if (bSrc.bound && !src) return <MediaDrop blockId={block.id} kind="image" blockProps={blockProps} />; // chưa có ảnh thật: ô "lấy tự động" (xem BoundMedia)
  if (!src) return <MediaDrop blockId={block.id} kind="image" blockProps={blockProps} />;
  const cls = blockShell("image", a)!.className;
  // Ảnh thường (không chú thích, không căn): website in <img> trần → khung soạn cũng <img> trần (DOM giống nhau, theme áp luật lên đúng <img>).
  // Chọn ảnh / có chú thích / có căn: <figure> để có tay nắm kéo cỡ và ô chú thích.
  if (!selected && !/is-editing/.test(blockProps.className ?? "") && !bCap.bound && !a.caption && !a.align) {
    const fx = imageFx(a);
    const { className: bc = "", style: bs, ...rest } = blockProps as typeof blockProps & { style?: CSSProperties };
    const imgStyle = fx.style as CSSProperties | undefined; // như website: cỡ chỉ qua thuộc tính width / height, không style nội tuyến
    const imgProps = { src, alt: bAlt.bound ? bAlt.value ?? "" : String(a.alt ?? ""), "data-ecx-bound": bSrc.bound ? "" : undefined, title: bSrc.bound ? bSrc.label : undefined, width: sz?.width ?? (Number(a.width) || undefined), height: sz?.height ?? (Number(a.height) || undefined), draggable: false };
    // Website bọc <div class> khi khối có class / kiểu / neo / hiệu ứng (decorate), không thì <img> trần
    const extra = bc.split(/\s+/).filter((c) => c && !/^(ecx-block|is-selected|is-editing|is-locked)$/.test(c));
    if (extra.length || rest.id) return <div {...rest} className={bc} style={bs}><img {...imgProps} className={fx.className || undefined} style={imgStyle} /></div>;
    return <img {...rest} {...imgProps} className={cx(bc, fx.className)} style={{ ...(bs ?? {}), ...imgStyle }} />;
  }
  return (
    <figure {...blockProps} className={cx(blockProps.className, cls)} style={{ ...(blockProps.style ?? {}), position: "relative" }}>
      {selected && editable && <ImageHandle blockId={block.id} />}
      <img src={src} alt={bAlt.bound ? bAlt.value ?? "" : String(a.alt ?? "")} data-ecx-bound={bSrc.bound ? "" : undefined} title={bSrc.bound ? bSrc.label : undefined} width={sz?.width ?? (Number(a.width) || undefined)} height={sz?.height ?? (Number(a.height) || undefined)} draggable={false} className={imageFx(a).className || undefined} style={{ ...(sz ? { width: sz.width, maxWidth: "100%", height: "auto" } : Number(a.width) ? { width: Number(a.width), maxWidth: "100%", height: "auto" } : {}), ...(imageFx(a).style as CSSProperties | undefined) }} />
      {bCap.bound ? <BoundText tagName="figcaption" preview={bCap} /> : (a.caption || (editable && (selected || /is-editing/.test(blockProps.className ?? "")))) && (
        <RichText blockId={block.id} field="caption" tagName="figcaption" value={String(a.caption ?? "")} onChange={(v) => setAttrs({ caption: v })} placeholder={tp.caption} editable={editable} />
      )}
    </figure>
  );
}

function GalleryEdit({ block, blockProps, setAttrs, editable, selected }: BlockEditProps) {
  const images = (Array.isArray(block.attrs.images) ? block.attrs.images : []) as Array<{ src: string; alt?: string }>;
  const tp = useMsgs("placeholders");
  if (!images.length) return <MediaDrop blockId={block.id} kind="gallery" blockProps={blockProps} />;
  const cols = Math.min(6, Math.max(1, Number(block.attrs.columns) || 3));
  const add = (items: MediaItem[]) => setAttrs({ images: [...images, ...((mediaAttrs("gallery", items).images ?? []) as typeof images)] });
  // Dạng slider: giống website (mỗi ảnh một slide, cuộn ngang bám mép, nút trước / sau + chấm) — không còn xếp dọc như lưới 1 cột
  if (block.attrs.layout === "slider" && images.length > 1) return <GallerySlider block={block} blockProps={blockProps} images={images} cols={cols} />;
  return (
    <figure {...blockProps} className={cx(blockProps.className, blockShell("gallery", block.attrs)!.className, (block.attrs.layout === "masonry" || block.attrs.imageCrop === false) && "is-natural")} style={{ ...(blockProps.style ?? {}), ...(blockShell("gallery", block.attrs)!.style as CSSProperties) }}>
      {images.map((im, i) => <figure key={i} className="ecx-gallery-item cms-gallery-item" style={{ margin: 0 }}><img src={safe(im.src)} alt={im.alt ?? ""} draggable={false} style={block.attrs.layout === "masonry" || block.attrs.imageCrop === false ? { width: "100%", height: "auto", display: "block" } : { width: "100%", height: "100%", objectFit: "cover", aspectRatio: "1" }} /></figure>)}
      {/* Có ảnh rồi vẫn còn ô "+" cuối lưới để thêm tiếp (chỉ khi đang chọn: website không có ô này) */}
      {editable && selected && <MediaPlaceholder kind="gallery" compact title={tp.addImage} icon={Plus} className="ecx-gallery-add" onSelect={add} />}
      {block.attrs.caption ? <figcaption className="ecx-gallery-caption cms-gallery-caption" style={{ gridColumn: "1 / -1" }}>{String(block.attrs.caption)}</figcaption> : null}
    </figure>
  );
}

function GallerySlider({ block, blockProps, images, cols }: { block: BlockEditProps["block"]; blockProps: BlockEditProps["blockProps"]; images: Array<{ src: string; alt?: string }>; cols: number }) {
  const tp = useMsgs("placeholders");
  const track = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  const c = carouselConfig({ slidesPerView: Math.min(4, cols), arrows: block.attrs.arrows, dots: block.attrs.dots, autoplay: false, loop: block.attrs.loop, gap: "var(--ecx-gallery-gap, 8px)" });
  const last = Math.max(0, images.length - c.per);
  const goTo = (i: number) => {
    const el = track.current, kid = el?.children[i] as HTMLElement | undefined;
    if (el && kid) { el.scrollTo({ left: kid.offsetLeft - (el.children[0] as HTMLElement).offsetLeft, behavior: "smooth" }); setIndex(i); }
  };
  const chev = (d: string) => <svg viewBox="0 0 24 24" width={20} height={20} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>;
  const crop = block.attrs.imageCrop !== false;
  return (
    <figure {...blockProps} className={cx(blockProps.className, "ecx-gallery cms-gallery is-slider")} style={{ ...(blockProps.style ?? {}), margin: 0 }}>
      <div className="ecx-carousel" style={carouselVars(c) as CSSProperties} {...carouselData({ ...c, effect: "slide" })}>
        <div className="ecx-carousel-track" ref={track} onScroll={(e) => { const el = e.currentTarget, first = el.children[0] as HTMLElement | undefined, second = el.children[1] as HTMLElement | undefined; const step = first && second ? second.offsetLeft - first.offsetLeft : first?.offsetWidth || 1; setIndex(Math.max(0, Math.min(last, Math.round(el.scrollLeft / step)))); }}>
          {images.map((im, i) => (
            <div key={i} className="ecx-carousel-slide" role="group" aria-roledescription="slide" aria-label={`${i + 1} / ${images.length}`}>
              <figure className="ecx-gallery-item cms-gallery-item" style={{ margin: 0 }}><img src={safe(im.src)} alt={im.alt ?? ""} draggable={false} style={crop ? { width: "100%", height: "100%", objectFit: "cover", aspectRatio: "1" } : { width: "100%", height: "auto", display: "block" }} /></figure>
            </div>
          ))}
        </div>
        <div contentEditable={false} onMouseDown={(e) => e.preventDefault()}>
          {c.arrows && last > 0 && <>
            <button type="button" className="ecx-carousel-arrow is-prev" aria-label={tp.prevSlide} disabled={!c.loop && index <= 0} onClick={() => goTo(index <= 0 ? last : index - 1)}>{chev("m15 18-6-6 6-6")}</button>
            <button type="button" className="ecx-carousel-arrow is-next" aria-label={tp.nextSlide} disabled={!c.loop && index >= last} onClick={() => goTo(index >= last ? 0 : index + 1)}>{chev("m9 18 6-6-6-6")}</button>
          </>}
          {c.dots && last > 0 && (
            <div className="ecx-carousel-dots">
              {Array.from({ length: last + 1 }, (_, i) => <button key={i} type="button" className="ecx-carousel-dot" aria-label={`${tp.slide} ${i + 1}`} aria-current={i === index ? "true" : undefined} onClick={() => goTo(i)} />)}
            </div>
          )}
        </div>
      </div>
      {block.attrs.caption ? <figcaption className="ecx-gallery-caption cms-gallery-caption">{String(block.attrs.caption)}</figcaption> : null}
    </figure>
  );
}

function VideoEdit({ block, blockProps, labels }: BlockEditProps) {
  const src = safe(block.attrs.src);
  if (!src) return <MediaDrop blockId={block.id} kind="video" blockProps={blockProps} />;
  void labels;
  const embed = embedInfo(src);   // YouTube / Vimeo…: khung nhúng như website
  if (embed) return <figure {...blockProps} className={cx(blockProps.className, "ecx-video cms-video")}><div style={embed.aspect ? { position: "relative", aspectRatio: String(embed.aspect) } : { position: "relative", height: embed.height }}><iframe src={embed.src} title={embed.title} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", border: 0, pointerEvents: "none" }} /></div></figure>;
  return <figure {...blockProps} className={cx(blockProps.className, "ecx-video cms-video")}><video src={src} controls preload="metadata" style={{ width: "100%", pointerEvents: "none" }} /></figure>;
}

function AudioEdit({ block, blockProps }: BlockEditProps) {
  const src = safe(block.attrs.src);
  if (!src) return <MediaDrop blockId={block.id} kind="audio" blockProps={blockProps} />;
  return <figure {...blockProps} className={cx(blockProps.className, "ecx-audio cms-audio")}><audio src={src} controls preload="metadata" style={{ width: "100%", pointerEvents: "none" }} /></figure>;
}

function FileEdit({ block, blockProps }: BlockEditProps) {
  const src = safe(block.attrs.src);
  if (!src) return <MediaDrop blockId={block.id} kind="file" blockProps={blockProps} />;
  return <div {...blockProps} className={cx(blockProps.className, "ecx-file cms-file")}><span className="ecx-file-link cms-file-link">{String(block.attrs.name || src)}</span></div>;
}

function EmbedEdit({ block, blockProps, setAttrs }: BlockEditProps) {
  const { host } = useEditor();
  const url = String(block.attrs.url ?? "");
  const info = embedInfo(url) ?? embedCustom(url);
  const tp = useMsgs("placeholders");
  // Nguồn ngoài danh sách nhà cung cấp: hỏi người dùng có cho phép không (website chặn khung từ nguồn chưa được phép).
  // Hỏi cả khi đổi link ở ô "Địa chỉ" bên cài đặt — chỉ với link đổi sau khi khối hiện ra (bài cũ mở lên không bị hỏi).
  const seen = useRef(url);
  useEffect(() => {
    if (url === seen.current) return;
    seen.current = url;
    const custom = !embedInfo(url) && embedCustom(url);
    if (!custom || !host.allowSource) return;
    void host.allowSource({ directive: "frame-src", origin: custom.origin! }).then((ok) => { if (!ok) setAttrs({ url: "" }); });
  }, [url]);
  // Dán link ở ô giữ chỗ: hỏi trước khi nhúng
  const submit = async (u: string) => {
    const custom = !embedInfo(u) && embedCustom(u);
    if (custom && host.allowSource && !(await host.allowSource({ directive: "frame-src", origin: custom.origin! }))) return;
    seen.current = u;
    setAttrs({ url: u });
  };
  if (!url) return <LinkPlaceholder blockProps={blockProps} icon={Globe} title={tp.pasteToEmbed} hint={tp.embedHint} embed onSubmit={(u) => void submit(u)} />;
  const shell = blockShell("embed", block.attrs); // vỏ dùng chung với website
  return (
    <figure {...blockProps} className={cx(blockProps.className, shell?.className ?? "ecx-embed")} style={{ ...(blockProps.style ?? {}), ...(shell?.style as CSSProperties | undefined) }}>
      {/* Khung đúng tỉ lệ / chiều cao như website (iframe thật: 16:9, hoặc chiều cao khai); chưa tải thì hiện nền + địa chỉ */}
      <div className="ecx-embed-box" style={info?.aspect ? { position: "relative", aspectRatio: String(info.aspect) } : { position: "relative", height: info?.height ?? 315 }}>
        <div className="ecx-embed-preview"><Globe className="ecx-icon" /> {info?.custom ? "" : info?.provider ?? ""} <span className="ecx-embed-url">{url}</span></div>
      </div>
      {typeof block.attrs.caption === "string" && block.attrs.caption && <figcaption>{block.attrs.caption}</figcaption>}
    </figure>
  );
}

/** HTML: chuyển Mã / Xem trước ngay trên khối (mã trống → ô gõ mã luôn hiện). */
const htmlPreview = new Set<string>();
function HtmlEdit({ block, blockProps, setAttrs, editable }: BlockEditProps) {
  const html = String(block.attrs.html ?? "");
  const tp = useMsgs("placeholders");
  const [, bump] = useState(0);
  const preview = !!html && (htmlPreview.has(block.id) || !editable);
  const active = useActiveWithin(block.id);
  // Chưa chọn: vẽ đúng HTML như website (đã bỏ script / on*), cùng chiều cao; chọn khối mới hiện ô mã / xem thử
  if (html && editable && !active) return <div {...blockProps} className={cx(blockProps.className, blockShell("customHtml", block.attrs)!.className)} dangerouslySetInnerHTML={{ __html: sanitizeServerHtml(html, document) }} />;
  const show = (p: boolean) => { if (p) htmlPreview.add(block.id); else htmlPreview.delete(block.id); bump((n) => n + 1); };
  return (
    <div {...blockProps} className={cx(blockProps.className, blockShell("customHtml", block.attrs)!.className)}>
      {editable && (
        <div className="ecx-ph-tabs" role="tablist" contentEditable={false} onMouseDown={(e) => e.stopPropagation()}>
          <Code2 className="ecx-icon" aria-hidden /> HTML
          <button type="button" role="tab" aria-selected={!preview} className={cx("ecx-ph-tab", !preview && "is-active")} onClick={() => show(false)}>{tp.htmlCode}</button>
          <button type="button" role="tab" aria-selected={preview} disabled={!html} className={cx("ecx-ph-tab", preview && "is-active")} onClick={() => show(true)}>{tp.htmlPreview}</button>
        </div>
      )}
      {preview
        // Xem trước trong iframe không cho chạy script (HTML do người khác soạn không chạy được trong trang quản trị)
        ? <iframe className="ecx-html-preview" sandbox="" srcDoc={html} title="HTML" />
        : <textarea className="ecx-code-input" value={html} placeholder={tp.htmlPlaceholder} rows={Math.min(20, Math.max(4, html.split("\n").length + 1))} readOnly={!editable} onChange={(e) => setAttrs({ html: e.target.value })} onMouseDown={(e) => e.stopPropagation()} aria-label="HTML" spellCheck={false} />}
    </div>
  );
}

/** Mạng xã hội hỗ trợ (cùng danh sách với website — theme-sdk). */
const SOCIAL: Array<[string, string]> = [
  ["facebook", "Facebook"], ["zalo", "Zalo"], ["messenger", "Messenger"], ["youtube", "YouTube"], ["tiktok", "TikTok"], ["instagram", "Instagram"], ["x", "X"],
  ["threads", "Threads"], ["linkedin", "LinkedIn"], ["telegram", "Telegram"], ["pinterest", "Pinterest"], ["github", "GitHub"], ["email", "Email"], ["website", "Website"],
];
const socialName = (s: string) => SOCIAL.find(([v]) => v === s)?.[1] ?? s;
type SocialLink = { service: string; url: string; label?: string };
const linksOf = (a: Record<string, unknown>) => (Array.isArray(a.links) ? a.links : []) as SocialLink[];

function SocialEdit({ block, blockProps, setAttrs, editable }: BlockEditProps) {
  const tp = useMsgs("placeholders");
  const all = linksOf(block.attrs);
  const links = all.filter((l) => l.url);
  const a = block.attrs;
  const [adding, setAdding] = useState(false);
  const [service, setService] = useState("facebook");
  // Bấm "+" chọn mạng và dán link ngay trên khối (danh sách đầy đủ vẫn ở bảng cài đặt)
  const adder = editable && (adding || !links.length) ? (
    <span className="ecx-social-add" contentEditable={false} onMouseDown={(e) => e.stopPropagation()}>
      {!adding ? <button type="button" className="ecx-add-item" onClick={() => setAdding(true)}><Plus className="ecx-icon ecx-icon-sm" aria-hidden />{tp.socialAdd}</button> : (
        <form className="ecx-ph-row" onSubmit={(e) => { e.preventDefault(); const url = String(new FormData(e.currentTarget).get("url") ?? "").trim(); if (!url || !isSafeUrl(url)) return; setAttrs({ links: [...all, { service, url }] }); setAdding(false); }}>
          <Select aria-label={tp.socialNetwork} value={service} onChange={(e) => setService(e.target.value)}>{SOCIAL.map(([v, n]) => <option key={v} value={v}>{n}</option>)}</Select>
          <TextInput name="url" type="url" aria-label={tp.link} placeholder={service === "email" ? "mailto:ban@congty.vn" : "https://…"} autoFocus />
          <Button variant="primary" type="submit">OK</Button>
        </form>
      )}
    </span>
  ) : null;
  if (!links.length) return <div {...(blockProps as object)} className={cx(blockProps.className, "ecx-media-placeholder ecx-ph-inline")} data-ecx-placeholder="social"><span className="ecx-ph-title"><Share2 className="ecx-icon" />{adder}</span></div>;
  return (
    <ul {...(blockProps as object)} className={cx(blockProps.className, "ecx-social", `is-${a.size ?? "medium"}`, typeof a.align === "string" && `is-${a.align}`, !!a.showLabels && "has-labels")}>
      {links.map((l, i) => <li key={i}><a className={`ecx-social-${l.service}`} title={l.label || socialName(l.service)} aria-label={l.label || socialName(l.service)} onClick={(e) => e.preventDefault()}><svg viewBox="0 0 24 24" width="1em" height="1em" fill="currentColor" aria-hidden="true"><path d={SOCIAL_ICONS[l.service] ?? SOCIAL_ICONS.website} fillRule={SOCIAL_ICONS[l.service] && !["email", "website", "linkedin"].includes(l.service) ? undefined : "evenodd"} /></svg>{a.showLabels ? <span>{l.label || socialName(l.service)}</span> : null}</a></li>)}
      {adder ? <li className="ecx-ph-add">{adder}</li> : editable && <li className="ecx-ph-add"><button type="button" className="ecx-add-item" contentEditable={false} aria-label={tp.socialAdd} title={tp.socialAdd} onMouseDown={(e) => e.stopPropagation()} onClick={() => setAdding(true)}><Plus className="ecx-icon ecx-icon-sm" aria-hidden /></button></li>}
    </ul>
  );
}

/** Danh sách liên kết mạng xã hội trong bảng cài đặt: chọn mạng, dán địa chỉ, đổi thứ tự, xoá. */
function SocialInspector({ attrs, setAttrs, labels }: BlockEditProps) {
  const links = linksOf(attrs);
  const t = useMsgs("blocks");
  const save = (next: SocialLink[]) => setAttrs({ links: next });
  const patch = (i: number, p: Partial<SocialLink>) => save(links.map((l, k) => (k === i ? { ...l, ...p } : l)));
  const move = (i: number, d: -1 | 1) => { const n = [...links]; [n[i], n[i + d]] = [n[i + d], n[i]]; save(n); };
  return (
    <div className="ecx-social-editor" role="group" aria-label={t.socialLinks2}>
      <span className="ecx-field-label">{t.links}</span>
      {links.map((l, i) => (
        <div key={i} className="ecx-social-row" data-social-row={i}>
          <Select aria-label={format(t.network, { n: i + 1 })} value={l.service} onChange={(e) => patch(i, { service: e.target.value })}>
            {SOCIAL.map(([v, n]) => <option key={v} value={v}>{n}</option>)}
          </Select>
          <LinkField plain label={format(t.urlN, { n: i + 1 })} placeholder={l.service === "email" ? "mailto:ban@congty.vn" : "https://…"} value={l.url}
            onChange={(v) => patch(i, { url: (v ?? "").trim() })} />
          <span className="ecx-social-row-tools">
            <button type="button" className="ecx-tool" aria-label={t.up} disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp className="ecx-icon ecx-icon-sm" /></button>
            <button type="button" className="ecx-tool" aria-label={t.down} disabled={i === links.length - 1} onClick={() => move(i, 1)}><ArrowDown className="ecx-icon ecx-icon-sm" /></button>
            <button type="button" className="ecx-tool" aria-label={t.removeLink} onClick={() => save(links.filter((_, k) => k !== i))}><X className="ecx-icon ecx-icon-sm" /></button>
          </span>
        </div>
      ))}
      <Button onClick={() => save([...links, { service: SOCIAL.find(([v]) => !links.some((l) => l.service === v))?.[0] ?? "website", url: "" }])}>
        <Plus className="ecx-icon ecx-icon-sm" /> {t.addLink}
      </Button>
    </div>
  );
}

/** Danh sách ảnh của gallery trong bảng cài đặt: thêm (nhiều ảnh), mô tả (alt) từng ảnh, đổi thứ tự, xoá. */
function GalleryInspector({ attrs, setAttrs }: BlockEditProps) {
  const t = useMsgs("blocks");
  const { host } = useEditor();
  type Img = { src: string; alt?: string; width?: number; height?: number; id?: number | string; href?: string };
  const images = (Array.isArray(attrs.images) ? attrs.images : []) as Img[];
  const save = (next: Img[]) => setAttrs({ images: next });
  const patch = (i: number, p: Partial<Img>) => save(images.map((im, k) => (k === i ? { ...im, ...p } : im)));
  const move = (i: number, d: -1 | 1) => { const n = [...images]; [n[i], n[i + d]] = [n[i + d], n[i]]; save(n); };
  const add = async () => {
    if (!host.media) return;
    const items = await host.media.pick({ kind: "image", multiple: true });
    if (items.length) save([...images, ...((mediaAttrs("gallery", items).images ?? []) as Img[])]);
  };
  return (
    <div className="ecx-gallery-editor" role="group" aria-label={t.galleryImages}>
      <span className="ecx-field-label">{t.galleryImages}</span>
      {images.map((im, i) => (
        <div key={`${i}-${im.src}`} className="ecx-social-row" data-gallery-row={i}>
          <img src={isSafeUrl(im.src) ? im.src : ""} alt="" width={36} height={36} style={{ objectFit: "cover", borderRadius: 4, flex: "none" }} />
          <TextInput type="text" aria-label={format(t.imageAltN, { n: i + 1 })} placeholder={t.imageAltN.replace("{n}", String(i + 1))} value={im.alt ?? ""} onChange={(e) => patch(i, { alt: e.target.value })} />
          <LinkField label={format(t.imageLinkN, { n: i + 1 })} placeholder={t.imageLink} value={im.href ?? ""} onChange={(v) => patch(i, { href: v })} />
          <span className="ecx-social-row-tools">
            <button type="button" className="ecx-tool" aria-label={t.up} disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp className="ecx-icon ecx-icon-sm" /></button>
            <button type="button" className="ecx-tool" aria-label={t.down} disabled={i === images.length - 1} onClick={() => move(i, 1)}><ArrowDown className="ecx-icon ecx-icon-sm" /></button>
            <button type="button" className="ecx-tool" aria-label={t.removeImage} onClick={() => save(images.filter((_, k) => k !== i))}><X className="ecx-icon ecx-icon-sm" /></button>
          </span>
        </div>
      ))}
      {host.media && <Button onClick={add}><Plus className="ecx-icon ecx-icon-sm" /> {t.addImages}</Button>}
    </div>
  );
}

function TocEdit({ block, blockProps }: BlockEditProps) {
  const t = useMsgs("blocks");
  const tp = useMsgs("placeholders");
  const a = block.attrs;
  const min = Math.min(6, Math.max(2, Number(a.minLevel) || 2));
  const max = Math.min(6, Math.max(min, Number(a.maxLevel) || 3));
  const title = String(a.title || t.contents);
  const list = <TocItems minLevel={min} maxLevel={max} listStyle={String(a.listStyle ?? "numbers")} columns={Number(a.columns) || 1} empty={<p className="ecx-placeholder-hint ecx-ph-note" contentEditable={false}>{tp.tocHint.replace("{n}", String(max))}</p>} />;
  // Khung soạn luôn mở danh sách (kể cả "bắt đầu thu gọn") để thấy được nội dung
  return (
    <nav {...(blockProps as object)} className={cx(blockProps.className, "ecx-contents", a.smoothScroll === true && "is-smooth")}>
      {a.collapsible === true
        ? <details className="ecx-contents-details" open><summary className="ecx-contents-title" onClick={(e) => e.preventDefault()}>{title}</summary>{list}</details>
        : <>{a.showTitle !== false && <p className="ecx-contents-title">{title}</p>}{list}</>}
    </nav>
  );
}

/** Mục lục xem trước: tiêu đề của tài liệu đang soạn (cùng lớp CSS với website). */
function TocItems({ minLevel, maxLevel, listStyle, columns, empty }: { minLevel: number; maxLevel: number; listStyle: string; columns: number; empty?: ReactNode }) {
  const { store } = useEditor();
  const doc = store.getState().docs[store.activeDocId];
  const items: Array<{ level: number; text: string }> = [];
  const walk = (list: typeof doc.blocks) => list.forEach((b) => {
    if (b.type === "heading" && Number(b.attrs.level) >= minLevel && Number(b.attrs.level) <= maxLevel) items.push({ level: Number(b.attrs.level), text: (typeof b.attrs.tocTitle === "string" && b.attrs.tocTitle.trim()) || (b.inline ?? []).map((n) => n.text ?? "").join("") });
    if (b.content) walk(b.content);
  });
  if (doc) walk(doc.blocks);
  if (!items.length && empty) return <>{empty}</>;
  const List = listStyle === "bullets" || listStyle === "none" ? "ul" : "ol";
  const cols = Math.min(3, Math.max(1, columns));
  return <List className={cx("ecx-contents-list", listStyle === "none" && "is-plain", cols > 1 && `has-cols-${cols}`)}>{items.map((h, i) => <li key={i} style={h.level > minLevel ? { marginLeft: `${h.level - minLevel}em` } : undefined}>{h.text || "…"}</li>)}</List>;
}

export function mediaBlocks(): BlockType[] {
  const media = { src: { type: "url" as const, control: "media" as const }, mediaId: { type: "json" as const }, caption: { type: "string" as const } };
  return [
    {
      name: "image", title: "Ảnh", icon: ImageIcon, category: "media", keywords: "anh hinh image photo", kind: "atom", edit: ImageEdit, toolbar: ImageAiTools,
      attributes: { ...media, alt: { type: "string", control: "textarea" }, title: { type: "string" }, width: { type: "number", min: 1, max: 10000 }, height: { type: "number", min: 1, max: 10000 }, size: { type: "string", default: "large" }, align: { type: "string", enum: ["left", "right", "center", "wide", "full"] }, href: { type: "url" }, linkTarget: { type: "string", enum: ["_self", "_blank"] }, lightbox: { type: "boolean", default: false }, ratio: { type: "string", enum: ["auto", "1/1", "4/3", "3/2", "16/9", "21/9", "3/4", "2/3"], default: "auto" } },
      supports: { style: true, anchor: true, className: true, blockStyle: true }, summary: (a) => a.alt || a.src,
    },
    { name: "gallery", title: "Gallery", icon: Images, category: "media", keywords: "gallery bo suu tap nhieu anh album", kind: "atom", edit: GalleryEdit, inspector: GalleryInspector, attributes: { layout: { type: "string", enum: ["grid", "masonry", "mosaic", "tiles", "thumbs", "slider"], default: "grid" }, captionStyle: { type: "string", enum: ["below", "hover", "overlay"], default: "below" }, arrows: { type: "boolean", default: true }, dots: { type: "boolean", default: true }, autoplay: { type: "boolean", default: false }, interval: { type: "integer", default: 5, min: 2, max: 30 }, loop: { type: "boolean", default: true }, images: { type: "json", default: [] }, columns: { type: "integer", default: 3, min: 1, max: 6 }, caption: { type: "string" }, linkTo: { type: "string", enum: ["none", "media"], default: "media" }, imageCrop: { type: "boolean", default: true }, lightbox: { type: "boolean", default: false } }, supports: { style: true, anchor: true, className: true } },
    { name: "video", title: "Video", icon: Video, category: "media", keywords: "video mp4 phim", kind: "atom", edit: VideoEdit, attributes: { ...media, name: { type: "string" }, mime: { type: "string" }, poster: { type: "url", control: "media" }, autoplay: { type: "boolean", default: false }, loop: { type: "boolean", default: false }, muted: { type: "boolean", default: false }, controls: { type: "boolean", default: true }, playsInline: { type: "boolean", default: true }, preload: { type: "string", enum: ["none", "metadata", "auto"], default: "metadata" } }, supports: { style: true, anchor: true } },
    { name: "audio", title: "Âm thanh", icon: Music, category: "media", keywords: "am thanh audio nhac mp3 podcast", kind: "atom", edit: AudioEdit, attributes: { ...media, name: { type: "string" }, mime: { type: "string" }, autoplay: { type: "boolean", default: false }, loop: { type: "boolean", default: false }, preload: { type: "string", enum: ["none", "metadata", "auto"], default: "metadata" } }, supports: { style: true, anchor: true } },
    { name: "file", title: "Tệp", icon: FileIcon, category: "media", keywords: "tep file pdf tai xuong download tai lieu", kind: "atom", edit: FileEdit, attributes: { ...media, name: { type: "string" }, mime: { type: "string" }, size: { type: "number" }, embed: { type: "boolean", default: true }, download: { type: "boolean" } }, supports: { style: true, anchor: true } },
    { name: "embed", title: "Nhúng", icon: Globe, category: "embed", keywords: "nhung embed youtube vimeo tiktok facebook twitter x instagram spotify google map", kind: "atom", edit: EmbedEdit, attributes: { url: { type: "url" }, caption: { type: "string" } }, supports: { style: true, anchor: true }, summary: (a) => a.url },
    { name: "customHtml", title: "HTML tuỳ chỉnh", icon: Code2, category: "widgets", keywords: "html tuy chinh custom code", kind: "atom", edit: HtmlEdit, attributes: { html: { type: "string", control: "textarea" } } },
    { name: "socialLinks", title: "Mạng xã hội", icon: Share2, category: "widgets", keywords: "mang xa hoi social facebook zalo youtube tiktok", kind: "atom", edit: SocialEdit, inspector: SocialInspector, create: () => makeBlock("socialLinks", { links: [{ service: "facebook", url: "https://facebook.com" }, { service: "youtube", url: "https://youtube.com" }, { service: "zalo", url: "https://zalo.me" }], size: "medium", showLabels: false }), attributes: { links: { type: "json", default: [] }, size: { type: "string", enum: ["small", "medium", "large"], default: "medium" }, align: { type: "string", enum: ["left", "center", "right"] }, showLabels: { type: "boolean", default: false } }, supports: { style: true, anchor: true, className: true } },
    { name: "tableOfContents", title: "Mục lục", icon: ListTree, category: "widgets", keywords: "muc luc table of contents toc", kind: "atom", edit: TocEdit, attributes: { title: { type: "string" }, minLevel: { type: "integer", default: 2, min: 2, max: 6 }, maxLevel: { type: "integer", default: 3, min: 2, max: 6 }, collapsible: { type: "boolean", default: false }, startCollapsed: { type: "boolean", default: false }, listStyle: { type: "string", enum: ["numbers", "bullets", "none"], default: "numbers" }, columns: { type: "integer", default: 1, min: 1, max: 3 }, smoothScroll: { type: "boolean", default: false }, highlight: { type: "boolean", default: false }, showTitle: { type: "boolean", default: true } }, supports: { style: true, anchor: true } },
  ];
}

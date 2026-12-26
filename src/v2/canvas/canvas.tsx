import { stripForeignImports } from "./strip-imports";
import { collectStyles, controlsCss, normalizeStyle, presetCss, tableRowCss, type BlockStyle } from "@ecomcx/ecomweb-content";
import { blockAssets, blockControls, blockReadyFns, onBlockPanelsChange } from "../../shared/panel-store";
import { createElement, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import { onAnimationsChange, pluginAnimations } from "../../shared/animation-store";
import { createPortal } from "react-dom";
import { forceOverTheme, settled } from "./rendered";
import { DEFAULT_BREAKPOINTS, FRAME_WIDTH, frameFit } from "./fit";
import { DocBlocks, TailOverlay } from "./block-list";
import { useFilesIn } from "./files-in";
import { BLOCKS_MIME, blocksFromClipboard, pasteIntoTable, serializeBlocks } from "../core/clipboard";
import { DocScopeProvider, useEditor, useEditorState, useUiTick } from "../context";
import { usePrefs } from "../prefs";
import { CANVAS_CSS, CONTAINER_LABEL_CSS } from "./canvas-css";
import { copyKitTokens, ensureKitStyles } from "../../kit";
import { makeBlock, type BNode } from "../core/model";
import { flatten, topLevelOrdered } from "../core/ops";
import { useTableRangeSelect } from "./table-select";
import { RangeHandles } from "./range-handles";
import { inTextRange, useTextSelect } from "./text-select";
import { watchScrollMotion } from "./scroll-motion";
import { useMoveAnimation } from "./move-animation";
import { clearCells, deleteRow, cellsInRect, selectedCellRect, tableContext } from "../core/tables";
import { focusFrame, insertSibling, now, richViews } from "../text/rich-text";
import { extendKey, extendSelection, markKey } from "../text/range-keys";

export type Device = "desktop" | "tablet" | "mobile";
export const DEVICE_WIDTH: Record<Device, number | null> = { desktop: FRAME_WIDTH.desktop, tablet: FRAME_WIDTH.tablet, mobile: FRAME_WIDTH.mobile };

export interface CanvasProps {
  /** Bỏ trống = theo `ui.device` (khổ dùng chung với tab Kiểu dáng). */
  device?: Device;
  className?: string;
  /** Class của vùng nội dung trong iframe (theme thường tạo kiểu .ecx-content / .entry-content). */
  contentClassName?: string;
  /** Vẽ thêm quanh nội dung (vd tiêu đề bài phía trên). Nằm TRONG phần tử nội dung (email). */
  before?: ReactNode;
  /** Phía trên vùng nội dung, NGOÀI phần tử nội dung (tiêu đề bài: như website, h1 là anh em đứng trước .entry-content, không là con đầu của nó). */
  header?: ReactNode;
  /** Không có cột đọc (trang toàn bề rộng, email): nội dung 100% khung. */
  fluid?: boolean;
  after?: ReactNode;
  /** Khung chỉ xem (xem trước khối / thư viện mẫu): không mang dấu nhận diện khung soạn chính (`data-ecx-canvas`). */
  preview?: boolean;
  readOnly?: boolean;
  stylePreviewCss?: string | null;
}

const SRC_DOC = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title></title></head><body class="ecx-canvas-body"></body></html>`;

/** Khung soạn: iframe mang CSS của website → soạn thấy đúng phông, màu, khoảng cách; media query theo bề rộng thiết bị. */
export function Canvas({ device: deviceProp, className, contentClassName = "ecx-content", before, header, fluid, after, preview, readOnly, stylePreviewCss }: CanvasProps) {
  const { store, ui, labels, host, prefs } = useEditor();
  const frameRef = useRef<HTMLIFrameElement>(null);
  const [doc, setDoc] = useState<Document | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [wrapW, setWrapW] = useState(0);
  const [winW, setWinW] = useState(0);
  const [wrapH, setWrapH] = useState(0);
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const win = el.ownerDocument.defaultView ?? window;
    const measure = () => { setWrapW(el.clientWidth); setWrapH(el.clientHeight); setWinW(win.innerWidth); };
    const ro = new ResizeObserver(measure);
    ro.observe(el); measure();
    win.addEventListener("resize", measure);
    return () => { ro.disconnect(); win.removeEventListener("resize", measure); };
  }, []);

  const onLoad = useCallback(() => {
    const f = frameRef.current;
    const d = f?.contentDocument;
    if (!f || !d) return;
    ui.canvasFrame = f;
    ui.canvasDoc = d;
    // Nút / ô nhập của trình soạn trong khung soạn (ô giữ chỗ, hộp AI) dùng bộ component chung: gắn CSS của nó ngay khi nạp
    ensureKitStyles(d);
    ensureKitStyles(f.ownerDocument);
    if (preview) d.documentElement.setAttribute("data-ecx-preview", "");
    setDoc(d);
    ui.bump();
  }, [ui, preview]);

  // WCAG 3.1.1 / 2.4.2: tài liệu của khung soạn mang ngôn ngữ nội dung và tiêu đề (axe html-has-lang, document-title)
  const frameLang = host.contentLang || labels.lang;
  useEffect(() => {
    if (!doc) return;
    doc.documentElement.lang = frameLang || "vi";
    doc.title = labels.canvas;
  }, [doc, frameLang, labels.canvas]);

  // srcDoc có thể đã nạp xong trước khi React gắn onLoad
  useLayoutEffect(() => {
    const d = frameRef.current?.contentDocument;
    if (d && d.readyState === "complete" && d.body?.classList.contains("ecx-canvas-body")) onLoad();
  }, [onLoad]);

  useEffect(() => {
    const frame = frameRef.current;
    return () => { if (ui.canvasFrame === frame) { ui.canvasFrame = null; ui.canvasDoc = null; } };
  }, [ui]);
  // Giao diện của trình soạn trong khung soạn (hộp AI, nút duyệt đề xuất): cùng màu / phông với trang ngoài, theo cả khi đổi sáng / tối
  useEffect(() => {
    const frame = frameRef.current;
    if (!doc || !frame) return;
    const sync = () => copyKitTokens(frame, doc.documentElement);
    sync();
    const outer = frame.ownerDocument;
    const watch = new MutationObserver(sync);
    for (const el of [outer.documentElement, outer.body]) if (el) watch.observe(el, { attributes: true, attributeFilter: ["class", "style", "data-theme"] });
    const scheme = outer.defaultView?.matchMedia?.("(prefers-color-scheme: dark)");
    scheme?.addEventListener("change", sync);
    return () => { watch.disconnect(); scheme?.removeEventListener("change", sync); };
  }, [doc]);
  useLayoutEffect(() => {
    if (!doc || !stylePreviewCss) return;
    const style = doc.createElement("style");
    style.setAttribute("data-ecx-style-preview", "");
    style.textContent = stylePreviewCss;
    doc.head.appendChild(style);
    return () => style.remove();
  }, [doc, stylePreviewCss]);

  useUiTick();
  // Không truyền device → theo khổ dùng chung của trình soạn (DeviceSwitcher, tab Kiểu dáng)
  const device = deviceProp ?? ui.device;
  // Thu nhỏ: khung soạn vẽ ở cỡ thật (máy tính 1440) rồi thu bằng transform → toạ độ kéo thả / thanh công cụ tự tính theo tỉ lệ
  const exactView = usePrefs(prefs).exactView;
  const { width, fit, zoom: zo } = frameFit(device, wrapW, ui.zoomOut, { ...DEFAULT_BREAKPOINTS, ...host.breakpoints }, winW, exactView);
  const zoom = fit * zo;
  const reportFit = preview || device !== "desktop" ? 1 : fit;
  useEffect(() => { if (!preview) ui.setFrameFit(reportFit); }, [ui, preview, reportFit]);
  useEffect(() => { if (doc && !preview) return watchScrollMotion(doc, store); }, [doc, preview, store]);
  const style = zoom === 1 ? { width: width ? `${width}px` : "100%" }
    : { width: width ? `${width}px` : `${100 / zoom}%`, height: wrapH > 0 && device === "desktop" ? `${wrapH / zoom}px` : `${100 / zoom}%`, transform: `scale(${zoom})`, transformOrigin: device === "desktop" ? "top left" : "top center", flex: "none" };
  return (
    <div ref={wrapRef} className={["ecx-canvas-wrap", `is-${device}`, zo !== 1 && "is-zoomed-out", fit !== 1 && "is-fitted", className].filter(Boolean).join(" ")}>
      <iframe ref={frameRef} className="ecx-canvas-frame" title={labels.canvas} srcDoc={SRC_DOC} onLoad={onLoad}
        style={style} {...(preview ? { "data-ecx-preview": "" } : { "data-ecx-canvas": "" })} />
      {ui.canvasBroken && (
        <div className="ecx-canvas-notice" role="alert">
          <span>{ui.themeCssOff ? labels.themeCssOffNote : labels.themeCssBroken}</span>
          <button type="button" onClick={() => ui.setThemeCssOff(!ui.themeCssOff)}>{ui.themeCssOff ? labels.themeCssOn : labels.themeCssOff}</button>
        </div>
      )}
      {doc && createPortal(<CanvasRoot doc={doc} contentClassName={contentClassName} before={before} header={header} fluid={fluid} after={after} readOnly={readOnly} />, doc.body)}
    </div>
  );
}

function CanvasRoot({ doc, contentClassName, before, header, fluid, after, readOnly }: { readOnly?: boolean; doc: Document; contentClassName: string; before?: ReactNode; header?: ReactNode; fluid?: boolean; after?: ReactNode }) {
  const { store, labels, prefs, ui, host } = useEditor();
  const spotlight = usePrefs(prefs).spotlight;
  useUiTick();
  const focus = useEditorState((s) => s.focus[s.focus.length - 1] ?? null);
  const rootId = useEditorState((s) => s.rootId);
  const frameId = useEditorState((s) => s.frameId);
  const activeId = focus ?? rootId;
  // Sửa trang trong template: vẽ template (khoá), khối "Nội dung bài" bên trong vẽ tài liệu gốc
  const viewId = !focus && frameId ? frameId : activeId;
  const mode = useEditorState(useCallback((s) => s.docs[activeId]?.mode ?? "default", [activeId]));
  const title = useEditorState(useCallback((s) => s.docs[activeId]?.title, [activeId]));
  useCanvasStyles(doc);
  useCanvasBlank(doc);
  useHoverPreview(doc);
  useCanvasKeys(doc, readOnly);
  useFilesIn(doc, readOnly);
  useCanvasEvents(doc, readOnly);
  useMoveAnimation(doc);
  useTableRangeSelect(doc);
  useTextSelect(doc, readOnly);
  const hasRange = useRangeHighlight(doc);
  useForceOverTheme(doc);
  // Đang sửa trang trong template: gốc = template (class template như website), class nội dung chỉ ở khối "Nội dung bài" bên trong
  const framed = !focus && viewId !== activeId;
  const rootClass = framed ? (host.canvasTemplateClass ?? "ecx-template") : [contentClassName, host.canvasContentClass].filter(Boolean).join(" ");
  const col = host.contentWidth ?? host.contentMaxWidth;
  const colRef = useRef<HTMLDivElement>(null);
  const isFluid = !!fluid || framed || /(^|\s)ecx-template(\s|$)/.test(rootClass);
  useOwnLayout(doc, colRef, !!host.contentWidthDeclared);
  return (
    <div ref={colRef} className={["ecx-canvas-col", isFluid && "is-fluid", !!host.contentWidthDeclared && !!col && "is-declared", framed && "is-framed", header && !focus && "has-header"].filter(Boolean).join(" ")} style={col ? ({ "--ecx-content-width": col, "--ecx-canvas-col": col } as CSSProperties) : undefined}
      onDoubleClick={() => { if (ui.zoomOut) zoomIn(store, ui); }}
      onMouseDown={(e) => {
        if (readOnly) return;
        if (ui.zoomOut) return store.clearSelection();
        // Bấm vào chỗ trống: bỏ chọn; bấm dưới khối cuối: thêm / đưa con trỏ vào đoạn trống cuối
        const t = e.target as HTMLElement;
        if (t !== e.currentTarget && !t.classList.contains("ecx-canvas-root") && !t.classList.contains("ecx-canvas-fill")) return;
        const d = store.doc(activeId);
        if (!d || d.mode !== "default") return store.clearSelection();
        const last = d.blocks[d.blocks.length - 1];
        const lastEl = last ? doc.querySelector(`[data-ecx-block="${CSS.escape(last.id)}"]`) : null;
        if (lastEl && e.clientY < lastEl.getBoundingClientRect().bottom) return store.clearSelection();
        e.preventDefault();
        // Chỉ khi NHẢ chuột tại chỗ: bấm rồi kéo ngược lên là bôi đen từ cuối bài, không thêm đoạn
        const from = { x: e.clientX, y: e.clientY };
        doc.addEventListener("mouseup", (up) => {
          if (Math.hypot(up.clientX - from.x, up.clientY - from.y) >= 4) return;
          if (last?.type === "paragraph" && !(last.inline ?? []).length) store.focusText(last.id, 0);
          else store.insert(activeId, null, d.blocks.length, [makeBlock("paragraph")]);
        }, { once: true });
      }}>
    {!focus && header}
    <div className={["ecx-canvas-root", rootClass, focus && "is-focus-mode", spotlight && "is-spotlight", ui.zoomOut && "is-zoomed-out", hasRange && "has-text-range"].filter(Boolean).join(" ")} data-ecx-doc={activeId} data-ecx-review={readOnly || undefined} tabIndex={-1}>
      {focus && <div className="ecx-focus-bar" contentEditable={false}><button type="button" className="ecx-focus-back" onClick={() => store.exitFocus()}>← {labels.back}</button><span>{title}</span></div>}
      {!focus && before}
      {viewId !== activeId
        ? <DocScopeProvider value={{ docId: viewId, mode: "disabled", depth: 0, chain: [viewId] }}><DocBlocks docId={viewId} /></DocScopeProvider>
        : <DocScopeProvider value={{ docId: activeId, mode, depth: 0 }}><DocBlocks docId={activeId} /></DocScopeProvider>}
      {!focus && after}
    </div>
    <div className="ecx-canvas-fill" aria-hidden="true" />
    <TailOverlay doc={doc} />
    {!readOnly && <RangeHandles doc={doc} />}
    </div>
  );
}


/** Theme tự dàn bố cục trên chính phần tử nội dung (grid / flex: lưới breakout…) → không bọc thêm cột đọc, theme quyết bề rộng như trên website. */
function useOwnLayout(doc: Document, colRef: { current: HTMLDivElement | null }, declared: boolean) {
  // Mỗi lần vẽ lại chỉ đo lại khi đầu vào của phép đo đổi (phần tử nội dung, khối đầu + class, theme/CSS qua MutationObserver) — không đo mỗi phím
  const last = useRef<{ root: Element | null; first: Element | null; cls: string; declared: boolean; dirty: boolean }>({ root: null, first: null, cls: "", declared, dirty: true });
  useLayoutEffect(() => {
    const col = colRef.current, root = col?.querySelector<HTMLElement>(".ecx-canvas-root");
    if (!col || !root) return;
    const win = doc.defaultView!;
    const check = () => {
      const d = win.getComputedStyle(root).display, first = root.firstElementChild;
      // Theme tự quyết bề rộng: dàn lưới / flex trên phần tử nội dung, hoặc giới hạn max-width của khối con (is-layout-constrained: `> * { max-width: contentSize; margin-inline: auto }`)
      // Theme đã khai contentWidth → luôn giữ cột; chỉ nhường khi chính phần tử nội dung là lưới nhiều cột (breakout grid)
      const multiCol = /grid/.test(d) && win.getComputedStyle(root).gridTemplateColumns.trim().split(/\s+/).filter((t) => t && t !== "none").length > 1;
      const owns = declared ? multiCol : /grid|flex/.test(d) || (!!first && win.getComputedStyle(first).maxWidth !== "none" && !first.classList.contains("ecx-nested"));
      col.toggleAttribute("data-ecx-own-layout", owns);
      // Ảnh là con trực tiếp của lưới / flex: trên website <img> trần bị blockify (không có khoảng trống baseline dưới ảnh) → img trong figure cũng block
      col.toggleAttribute("data-ecx-root-grid", /grid|flex/.test(d));
      // Viền trích dẫn: editor.css của theme có thể tô viền bằng token trung tính --ecx-color-border trong khi website dùng màu liên kết (content) →
      // chỉ khi viền đúng bằng màu trung tính đó mới đổi sang màu website (theme tự đặt màu riêng cho trích dẫn thì giữ nguyên)
      col.removeAttribute("data-ecx-quote-brand");
      const q = doc.createElement("blockquote"), n = doc.createElement("span");
      q.style.cssText = "position:absolute;visibility:hidden;pointer-events:none"; n.style.color = "var(--ecx-color-border, rgba(0, 0, 0, 0))";
      root.appendChild(q); root.appendChild(n);
      const bc = win.getComputedStyle(q).borderLeftColor, neutral = win.getComputedStyle(n).color;
      q.remove(); n.remove();
      col.toggleAttribute("data-ecx-quote-brand", neutral !== "rgba(0, 0, 0, 0)" && bc === neutral);
    };
    const run = () => { last.current.dirty = false; check(); };
    const st = last.current, first = root.firstElementChild;
    if (st.dirty || st.root !== root || st.first !== first || st.cls !== (first?.className ?? "") || st.declared !== declared) {
      st.root = root; st.first = first; st.cls = String(first?.className ?? ""); st.declared = declared;
      run();
    }
    const mo = new MutationObserver(() => { last.current.dirty = true; run(); });
    mo.observe(doc.head, { childList: true, subtree: true, characterData: true });
    const onLoad = () => { last.current.dirty = true; run(); };
    doc.addEventListener("load", onLoad, true);
    return () => { mo.disconnect(); doc.removeEventListener("load", onLoad, true); };
  });
}

/** CSS trong iframe: nền của trình soạn, CSS website (host), preset theme, kiểu dáng các khối. */
/**
 * Xem trước trạng thái rê chuột của một khối: lấy mọi quy tắc :hover có nhắc class riêng của khối (ecx-s-… / ecx-c-…), sao thành quy tắc thường
 * (`:hover` → `:not(#ecx-hv)` để thắng quy tắc nền về độ ưu tiên). Quy tắc của theme / khối khác không bị đụng.
 */
function useHoverPreview(doc: Document) {
  const { ui, store } = useEditor();
  const tick = useUiTick();
  const selected = useEditorState((s) => s.selection.ids.join(",") + "|" + (s.selection.editing ?? ""));
  // Chọn khối khác (hoặc bỏ chọn) → tự tắt xem trước
  useLayoutEffect(() => { if (ui.previewHoverId && !store.currentIds.includes(ui.previewHoverId)) ui.setPreviewHover(null); }, [selected, ui, store]);
  useLayoutEffect(() => {
    doc.getElementById("ecx-hover-preview")?.remove();
    const id = ui.previewHoverId;
    if (!id) return;
    const el = doc.querySelector<HTMLElement>(`[data-ecx-block="${CSS.escape(id)}"]`);
    if (!el) return;
    const classes = [...el.classList].filter((c) => /^ecx-(s|c)-/.test(c));
    if (!classes.length) return;
    const mine = (sel: string) => classes.some((c) => sel.includes(`.${c}`));
    const out: string[] = [];
    const walk = (rules: CSSRuleList, wrap: string[]) => {
      for (const r of Array.from(rules)) {
        // Quy tắc thuộc cửa sổ của iframe: `instanceof` với lớp của cửa sổ chính luôn sai → nhận biết bằng thuộc tính
        if ("selectorText" in r) {
          const r2 = r as CSSStyleRule;
          if (!r2.selectorText.includes(":hover") || !mine(r2.selectorText)) continue;
          const sel = r2.selectorText.split(",").filter((s) => s.includes(":hover") && mine(s)).map((s) => s.replace(/:hover/g, ":not(#ecx-hv)")).join(",");
          if (sel) out.push(wrap.reduce((css, w) => `${w}{${css}}`, `${sel}{${r2.style.cssText}}`));
        } else if ("cssRules" in r) {
          const g = r as CSSGroupingRule & { conditionText?: string };
          walk(g.cssRules, g.conditionText !== undefined && !("supportText" in r) && !("name" in r) ? [...wrap, `@media ${g.conditionText}`] : wrap);
        }
      }
    };
    for (const sheet of Array.from(doc.styleSheets)) { try { walk(sheet.cssRules, []); } catch { /* CSS từ nguồn khác: không đọc được, bỏ qua */ } }
    if (!out.length) return;
    const st = doc.createElement("style");
    st.id = "ecx-hover-preview";
    st.textContent = out.join("\n");
    doc.head.appendChild(st);
    return () => st.remove();
  }, [doc, ui, tick, ui.previewHoverId]);
}

/** CSS theme làm khung soạn rỗng (gốc hoặc mọi khối 0×0, vd `*{display:none}`) → báo để người dùng tạm tắt CSS giao diện. */
export function canvasIsBlank(doc: Document): boolean {
  const root = doc.querySelector<HTMLElement>(".ecx-canvas-root");
  if (!root) return false;
  const empty = (e: Element) => { const r = e.getBoundingClientRect(); return r.width === 0 || r.height === 0; };
  if (empty(root)) return true;
  const blocks = Array.from(root.querySelectorAll(":scope > .ecx-block, :scope > .ecx-appender"));
  return blocks.length > 0 && blocks.every(empty);
}

function useCanvasBlank(doc: Document) {
  const { host, ui } = useEditor();
  useEffect(() => {
    const win = doc.defaultView;
    if (!win || win.frameElement?.hasAttribute("data-ecx-preview")) return; // thẻ xem trước chỉ có một khối, chưa vẽ kịp thì không phải theme hỏng
    const id = win.setTimeout(() => ui.setCanvasBroken(canvasIsBlank(doc)), 600);
    return () => win.clearTimeout(id);
  }, [doc, ui, ui.themeCssOff, host.canvasStyles]);
}

const LINKED_CSS = new Map<string, string>();
const LINKED_PENDING = new Map<string, Promise<string>>();

function useCanvasStyles(doc: Document) {
  const { host, store, ui, labels } = useEditor();
  const head = doc.head;
  useLayoutEffect(() => {
    const nodes: HTMLElement[] = [];
    const add = (el: HTMLElement) => { head.appendChild(el); nodes.push(el); };
    const base = doc.createElement("style");
    base.dataset.ecx = "canvas";
    base.textContent = CANVAS_CSS + CONTAINER_LABEL_CSS;
    add(base);
    let alive = true;
    // CSS do theme khai (theme.json › editorStyles) — viết riêng cho khung soạn, nạp nguyên văn như add_editor_style của WordPress; iframe giữ giao diện quản trị không bị ảnh hưởng.
    for (const s of ui.themeCssOff ? [] : host.canvasStyles ?? []) {
      if (typeof s === "string") {
        // Nạp qua fetch rồi gắn <style> (như đường admin): chặn được @import nguồn ngoài; <link> thì trình duyệt tự nạp @import
        const st = doc.createElement("style");
        st.dataset.ecxHref = s;
        add(st);
        const apply = (css: string) => {
          const safe = stripForeignImports(css, window.location.origin);
          if (safe.blocked && alive) host.notify?.(labels.themeCssImportBlocked, "info");
          st.textContent = safe.css;
        };
        // Cache theo địa chỉ: khung dựng lại (đổi cấu hình…) có CSS ngay, không nháy trần
        const hit = LINKED_CSS.get(s);
        if (hit !== undefined) apply(hit);
        else {
          let p = LINKED_PENDING.get(s);
          if (!p) { p = fetch(s, { headers: { Accept: "text/css,*/*;q=0.1" } }).then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.text(); }).then((t) => { LINKED_CSS.set(s, t); return t; }); LINKED_PENDING.set(s, p); p.finally(() => LINKED_PENDING.delete(s)).catch(() => {}); }
          p.then((t) => { if (alive) apply(t); }).catch(() => { if (alive) host.notify?.(labels.themeCssLoadFailed, "error"); });
        }
      } else {
        const st = doc.createElement("style");
        const safe = stripForeignImports(s.css, window.location.origin);
        if (safe.blocked) host.notify?.(labels.themeCssImportBlocked, "info");
        st.textContent = safe.css;
        add(st);
      }
    }
    // Màu viền chọn / phần dùng chung theo màu của giao diện bên ngoài (thương hiệu, sáng/tối)
    const outer = doc.defaultView?.frameElement as HTMLElement | null;
    if (outer) {
      const cs = getComputedStyle(outer);
      const vars = [["--ecx-ui", "--ecx-ed-accent"], ["--ecx-ui-nested", "--ecx-ed-brand"], ["--ecx-ui-font", "--ecx-ed-font"]]
        .map(([inner, from]) => [inner, cs.getPropertyValue(from).trim()]).filter(([, v]) => v);
      if (vars.length) {
        const st = doc.createElement("style");
        st.dataset.ecx = "chrome";
        st.textContent = `:root{${vars.map(([k, v]) => `${k}:${v}`).join(";")}}`;
        add(st);
      }
    }
    if (host.presets) {
      const p = doc.createElement("style");
      p.dataset.ecx = "presets";
      p.textContent = presetCss(host.presets, ":root");
      add(p);
    }
    return () => { alive = false; nodes.forEach((n) => n.remove()); };
  }, [doc, head, host.canvasStyles, host.presets, ui.themeCssOff]);

  // Kiểu dáng khối (class ecx-s-…) gom từ mọi tài liệu đang mở — cùng hàm website dùng
  const docs = useEditorState((s) => s.docs);
  // Kiểu dáng gom theo từng cây khối (cache theo tham chiếu): gõ chữ không đổi style → không duyệt lại cả tài liệu dài
  const perTree = useRef(new WeakMap<BNode[], BlockStyle[]>());
  const controls = useSyncExternalStore(onBlockPanelsChange, blockControls, blockControls);
  const css = useMemo(() => {
    const styles: BlockStyle[] = [];
    // Ô điều khiển khai CSS của plugin — cùng hàm controlsCss website dùng
    const ctrl = new Map<string, string>();
    if (controls.length) for (const d of Object.values(docs)) for (const b of flatten(d.blocks)) { const c = controlsCss(controls, b.type, b.attrs); if (c) ctrl.set(c.cls, c.css); }
    // Hàng bảng: padding của <tr> không có tác dụng → CSS riêng chuyển xuống các ô (cùng hàm website dùng)
    for (const d of Object.values(docs)) for (const b of flatten(d.blocks)) if (b.type === "tableRow" && b.attrs.style && typeof b.attrs.style === "object") { const st = normalizeStyle(b.attrs.style); const c = st && tableRowCss(st); if (c) ctrl.set(`tr:${c}`, c); }
    for (const d of Object.values(docs)) {
      let list = perTree.current.get(d.blocks);
      if (!list) {
        list = [];
        for (const b of flatten(d.blocks)) if (b.attrs.style && typeof b.attrs.style === "object") { const st = normalizeStyle(b.attrs.style); if (st) list.push(st); }
        perTree.current.set(d.blocks, list);
      }
      styles.push(...list);
    }
    return collectStyles(styles) + [...ctrl.values()].join("");
  }, [docs, controls]);
  usePluginRuntime(doc, docs);
  void store;
  useLayoutEffect(() => {
    let el = head.querySelector<HTMLStyleElement>("style[data-ecx=blocks]");
    if (!el) { el = doc.createElement("style"); el.dataset.ecx = "blocks"; head.appendChild(el); }
    el.textContent = css;
  }, [css, doc, head]);
  // Keyframes của hiệu ứng plugin (registerAnimation) để xem thử trong khung soạn
  const animations = useSyncExternalStore(onAnimationsChange, pluginAnimations, pluginAnimations);
  useLayoutEffect(() => {
    let el = head.querySelector<HTMLStyleElement>("style[data-ecx=motion]");
    if (!el) { el = doc.createElement("style"); el.dataset.ecx = "motion"; head.appendChild(el); }
    el.textContent = animations.map((a) => a.css ?? "").join("\n");
  }, [animations, doc, head]);
}

/** Cuộn / đổi cỡ trong iframe → thanh công cụ đo lại vị trí. */
function useCanvasEvents(doc: Document, readOnly?: boolean) {
  const { ui, store } = useEditor();
  useEffect(() => {
    if (readOnly) return;
    const win = doc.defaultView!;
    let raf = 0;
    const bump = () => { win.cancelAnimationFrame(raf); raf = win.requestAnimationFrame(() => ui.bump()); };
    win.addEventListener("scroll", bump, { passive: true });
    // Rê chuột: thôi chế độ đang gõ → thanh công cụ hiện lại
    const moved = () => ui.setTyping(false);
    doc.addEventListener("mousemove", moved, { passive: true });
    document.addEventListener("mousemove", moved, { passive: true });
    win.addEventListener("resize", bump);
    const ro = new ResizeObserver(bump);
    ro.observe(doc.body);
    // Chọn cả khối (nút "Chọn khối cha", Cây khối, Esc…) trong khi tiêu điểm bàn phím còn ở ô gõ chữ bên trong:
    // đưa tiêu điểm ra khung soạn, để ⌘⇧D / Delete / ⌘C tác động lên khối đang chọn chứ không lên đoạn văn bên trong.
    const unsub = store.subscribe(() => {
      if (!store.getState().selection.ids.length) return;
      const ae = doc.activeElement as HTMLElement | null;
      if (ae?.isContentEditable) doc.querySelector<HTMLElement>(".ecx-canvas-root")?.focus({ preventScroll: true });
    });
    // Chuột phải / Shift+F10 / phím Menu trên khối → menu của khối (BlockContextMenu); Shift + chuột phải giữ menu của trình duyệt (chính tả, dán…)
    // Chuột phải làm ô chữ bên dưới nhận tiêu điểm → vùng chọn nhiều khối (vd các ô bảng bôi đen) bị thu về một khối: nhớ lại lúc nhấn
    let selAtDown: ReturnType<typeof store.getState>["selection"] | null = null;
    const rememberSel = (e: MouseEvent) => { if (e.button === 2) selAtDown = store.getState().selection; };
    // Firefox: đang ở bảng bên phải mà bấm vào chữ trong khung thì ô chữ không nhận focus → khối cũ vẫn được chọn
    const takeFocus = () => focusFrame(doc);
    doc.addEventListener("mousedown", takeFocus, true);
    doc.addEventListener("mousedown", rememberSel, true);
    const menu = (e: MouseEvent) => {
      // Trong vùng bôi đen (hoặc mở bằng bàn phím khi đang bôi đen): menu của vùng chọn
      const byKey = !e.clientX && !e.clientY;
      if (ui.canvasFrame && store.getState().range && !(e.shiftKey && e.button === 2) && (byKey || inTextRange(store, doc, e.clientX, e.clientY))) {
        e.preventDefault();
        const f = ui.canvasFrame.getBoundingClientRect();
        const scale = f.width / (ui.canvasFrame.offsetWidth || f.width) || 1;
        ui.openContextMenu({ x: f.left + (byKey ? 24 : e.clientX * scale), y: f.top + (byKey ? 24 : e.clientY * scale), ids: store.rangeBlockIds(), range: true });
        return;
      }
      const el = (e.target as Element | null)?.closest?.<HTMLElement>("[data-ecx-block]");
      const id = el?.dataset.ecxBlock;
      if (!id || !ui.canvasFrame || (e.shiftKey && e.button === 2) || store.modeOf(id) === "disabled") return;
      e.preventDefault();
      const sel = selAtDown && selAtDown.ids.length > 1 ? selAtDown : store.getState().selection;
      selAtDown = null;
      // Chuột phải bên trong khối đang chọn (vd đoạn chữ trong ô bảng đang bôi đen) → giữ nguyên vùng chọn, không thu về một khối
      const inSel = sel.ids.includes(id) || (sel.ids.length > 1 && (store.locate(id)?.ancestors ?? []).some((a) => sel.ids.includes(a)));
      const ids = inSel ? sel.ids : sel.editing === id ? [id] : null;
      if (!ids) store.select([id], { editing: null });
      else if (ids.length > 1) store.select(ids, { editing: null });
      const f = ui.canvasFrame.getBoundingClientRect();
      const scale = f.width / (ui.canvasFrame.offsetWidth || f.width) || 1;
      // Mở bằng bàn phím: không có toạ độ chuột → neo dưới góc trái của khối
      const r = !e.clientX && !e.clientY ? ui.blockRect(id) : null;
      ui.openContextMenu({ x: r ? r.left : f.left + e.clientX * scale, y: r ? r.top + Math.min(r.height, 24) : f.top + e.clientY * scale, ids: ids ?? [id] });
    };
    doc.addEventListener("contextmenu", menu);
    return () => {
      win.removeEventListener("scroll", bump); win.removeEventListener("resize", bump); ro.disconnect(); win.cancelAnimationFrame(raf); unsub();
      doc.removeEventListener("mousemove", moved); document.removeEventListener("mousemove", moved);
      doc.removeEventListener("contextmenu", menu); doc.removeEventListener("mousedown", rememberSel, true); doc.removeEventListener("mousedown", takeFocus, true);
    };
  }, [doc, ui, store, readOnly]);
}

/** Đang gõ chữ / ô nhập: phím thuộc về ô đó. */
const typing = (el: Element | null) => !!el && ((el as HTMLElement).isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));

/** Phím khi đang chọn khối (không gõ chữ): xoá, nhân bản, di chuyển, chép/cắt/dán, hoàn tác. */
function useCanvasKeys(doc: Document, readOnly?: boolean) {
  const { store, ui } = useEditor();
  useEffect(() => {
    if (readOnly) return;
    // Phím gõ khi focus ở Cây khối (trang ngoài, không phải iframe): cũng chạy như trong khung soạn
    const fromTree = (e: KeyboardEvent) => e.target instanceof Element && e.target.ownerDocument !== doc && !!e.target.closest(".ecx-listview");
    // Sau chuyển / nhân bản / xoá bằng phím: focus không rơi về body — về gốc khung soạn (khối vẫn đang chọn, phím tắt tiếp tục chạy)
    const keepFocus = (outer: boolean) => requestAnimationFrame(() => {
      const a = doc.activeElement;
      if (!outer && (!a || a === doc.body)) doc.querySelector<HTMLElement>(".ecx-canvas-root")?.focus({ preventScroll: true });
    });
    const onKey = (e: KeyboardEvent) => {
      // Ô gõ (ProseMirror) đã xử lý phím này
      if (e.defaultPrevented) return;
      // Đang đứng ở một nút trong khối (ô chọn bố cục, Tải lên, Thư viện…): Enter / phím cách là bấm nút đó, không phải lệnh cho khối
      if ((e.key === "Enter" || e.key === " ") && (e.target as Element | null)?.closest?.("button, [role=radio], [role=button], input, select, textarea, summary") && (e.target as Element).ownerDocument === doc) return;
      const outer = fromTree(e);
      const mod = e.metaKey || e.ctrlKey;
      const k = e.key.toLowerCase();
      // Vừa bấm nút ở trang ngoài (thanh đầu, ô khối của thư viện, nút bảng phải…): focus ở trang ngoài (nút Lưu tắt sau khi lưu → focus về body) — ⌘Z/⌘Y vẫn là của trình soạn
      const fromTopbar = mod && (k === "z" || k === "y") && e.target instanceof Element && e.target.ownerDocument !== doc && !typing(e.target) && !e.target.closest("[role=dialog], [role=menu], [aria-modal=true]");
      if (e.target instanceof Element && e.target.ownerDocument !== doc && !outer && !fromTopbar) return; // phím của trang ngoài ngoài Cây khối: không phải của khung soạn
      // Ô tiêu đề: ⌘Z / ⌘⇧Z hoàn tác chữ tiêu đề (của trình duyệt), không phải thân bài
      if (mod && (k === "z" || k === "y") && (e.target as Element | null)?.closest?.(".ecx-doc-title")) return; // target thuộc iframe: không dùng instanceof
      if (mod && k === "z") { e.preventDefault(); if (e.shiftKey) store.redo(); else store.undo(); return; }
      if (mod && k === "y") { e.preventDefault(); store.redo(); return; }
      if (typing(outer ? (e.target as Element) : doc.activeElement)) return;
      // Phím điều hướng của trình duyệt khi không gõ chữ (Safari: ⌘← / ⌘→ = quay lại / tới trang; Backspace ở trình duyệt cũ)
      // → chặn, không thì rời trình soạn và mất bài đang sửa
      if ((e.metaKey || e.altKey) && (e.key === "ArrowLeft" || e.key === "ArrowRight") && !store.getState().range) { e.preventDefault(); return; }
      // Đang chọn chữ qua nhiều khối: xoá / gõ đè / Enter / mở rộng / thu về
      const range = store.getState().range;
      if (range) {
        if (e.key === "Backspace" || e.key === "Delete") { e.preventDefault(); now(() => store.deleteRange()); return; }
        if (e.key === "Escape") { e.preventDefault(); store.clearSelection(); return; }
        if (e.key === "Enter") {
          e.preventDefault();
          now(() => store.batch(() => { if (store.deleteRange()) { const c = store.getState().caret; if (c) store.splitText(c.id, c.offset); } }));
          return;
        }
        const extend = extendKey(e);
        if (extend) { e.preventDefault(); now(() => extendSelection(store, range.anchor, range.head, extend.dir, extend.unit)); return; }
        if (!e.shiftKey && /^Arrow/.test(e.key)) {
          e.preventDefault();
          const info = store.rangeInfo();
          const p = info && (e.key === "ArrowDown" || e.key === "ArrowRight" ? info.to : info.from);
          if (p) store.focusText(p.id, p.offset);
          return;
        }
        // Gõ đè (cả bộ gõ: keydown "Process" / phím chết): xoá vùng chọn NGAY, con trỏ vào ô chữ, KHÔNG chặn phím
        // → chữ do trình duyệt / bộ gõ đưa thẳng vào ô, ghép dấu tiếng Việt đúng
        if (!mod && !e.altKey && (e.key.length === 1 || e.key === "Process" || e.key === "Dead" || e.keyCode === 229)) { now(() => store.deleteRange()); return; }
      }
      // Định dạng trên vùng qua nhiều khối, hoặc trên mọi chữ của các khối đang chọn (⌘A)
      const mark = markKey(e);
      if (mark && store.formatTargets().length && (mark !== "link" || range || store.getState().selection.ids.length > 1)) {
        e.preventDefault();
        if (mark === "link") ui.openLink?.("range");
        else store.toggleMark(mark);
        return;
      }
      if (e.key === "Backspace" && !store.getState().selection.ids.length) { e.preventDefault(); return; }
      const ids = store.getState().selection.ids;
      // Alt+Shift+↑ / ↓: đưa khối đang chọn lên / xuống một bước (giống nút Lên / Xuống của thanh công cụ)
      if (e.altKey && e.shiftKey && !mod && ids.length && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
        e.preventDefault();
        store.moveBy(ids, e.key === "ArrowUp" ? -1 : 1);
        keepFocus(outer);
        return;
      }
      if (mod && k === "a") {
        e.preventDefault();
        store.select(store.getState().docs[store.activeDocId].blocks.map((b) => b.id), { editing: null });
        return;
      }
      // Thu nhỏ chỉ để sắp xếp các phần: gõ chữ không được ghi đè phần đang chọn (cả danh sách / nhóm)
      if (!mod && !e.altKey && e.key.length === 1 && ids.length && ui.zoomOut) { e.preventDefault(); return; }
      if (!mod && !e.altKey && e.key.length === 1 && ids.length) {
        e.preventDefault();
        const next = makeBlock("paragraph", {}, e.key);
        now(() => store.batch(() => {
          if (ids.length > 1) store.remove(ids.slice(1), { focusNeighbor: false });
          store.replace(ids[0], [next], { select: { ids: [], editing: next.id }, caret: { id: next.id, offset: 1 } });
        }));
        return;
      }
      if (ui.zoomOut) {
        // Thu nhỏ: Enter / Esc về cỡ thường; mũi tên đi giữa các phần
        if (e.key === "Escape" || (e.key === "Enter" && ids.length)) { e.preventDefault(); zoomIn(store, ui); return; }
        if ((e.key === "ArrowDown" || e.key === "ArrowUp") && !e.shiftKey) {
          e.preventDefault();
          const top = store.getState().docs[store.activeDocId]?.blocks ?? [];
          const i = ids.length ? top.findIndex((b) => b.id === ids[0]) : -1;
          const next = top[Math.max(0, Math.min(top.length - 1, i + (e.key === "ArrowDown" ? 1 : -1)))];
          if (next) { store.select([next.id], { editing: null }); ui.blockEl(next.id)?.scrollIntoView({ block: "nearest" }); }
          return;
        }
      }
      if (!ids.length) return;
      if (e.altKey && e.key === "F10") { e.preventDefault(); ui.focusToolbar(); return; }
      // Ô / hàng của bảng: Delete xoá NỘI DUNG ô (xoá khối ô làm bảng lệch), xoá hàng bằng thao tác hàng; Esc chọn cả bảng
      const cells = selectedCellRect(store, ids);
      const rows = !cells && ids.every((id) => store.block(id)?.type === "tableRow") ? ids : null;
      if (cells || rows) {
        if (e.key === "Backspace" || e.key === "Delete") {
          e.preventDefault();
          if (cells) clearCells(store, cells.table, ids);
          else store.batch(() => { for (const id of [...rows!].reverse()) { const first = store.block(id)?.content?.[0]; const ctx = first && tableContext(store, first.id); if (ctx) deleteRow(store, ctx); } });
          return;
        }
        if (e.key === "Escape") { e.preventDefault(); const t = cells?.table.id ?? store.locate(ids[0])?.parent?.id; if (t) store.select([t], { editing: null }); return; }
      }
      // Khối nằm trong ô bảng (đoạn văn trong ô sau khi thôi gõ): Esc chọn cả bảng
      if (e.key === "Escape" && ids.length === 1) {
        const loc = store.locate(ids[0]);
        const table = loc && [...loc.ancestors].reverse().find((a) => store.block(a)?.type === "table");
        if (table) { e.preventDefault(); store.select([table], { editing: null }); return; }
      }
      if (e.key === "Backspace" || e.key === "Delete") { e.preventDefault(); store.remove(ids); keepFocus(outer); return; }
      if (e.key === "Escape") { e.preventDefault(); store.clearSelection(); ui.openInserter(null); return; }
      if (e.key === "Enter" && ids.length === 1) {
        e.preventDefault();
        const b = store.block(ids[0]);
        if (b?.inline) store.focusText(b.id, -1);
        else insertSibling(store, ids[0], 1);
        return;
      }
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const dir = e.key === "ArrowDown" ? 1 : -1;
        const loc = store.locate(ids[dir > 0 ? ids.length - 1 : 0]);
        if (!loc) return;
        const order = flatten(store.getState().docs[loc.docId].blocks).filter((b) => !HIDDEN_NAV.has(b.type));
        const i = order.findIndex((b) => b.id === loc.block.id);
        const next = order[i + dir];
        if (!next) return;
        if (e.shiftKey) store.selectRange(next.id); else store.select([next.id], { editing: null });
        if (outer) document.querySelector<HTMLElement>(`.ecx-listview [data-block="${next.id}"]`)?.focus(); // đang ở Cây khối: giữ focus ở cây
        else ui.blockEl(next.id)?.focus({ preventScroll: false });
        return;
      }
      if (mod && e.shiftKey && k === "d") { e.preventDefault(); store.duplicate(ids); keepFocus(outer); return; }
      if (e.altKey && e.shiftKey && k === "z") { e.preventDefault(); store.remove(ids); keepFocus(outer); return; }
      // ⇧⌥⌘T / ⇧⌥⌘Y: chuyển khối lên / xuống (trượt về chỗ mới — move-animation)
      if (mod && e.altKey && e.shiftKey && (e.code === "KeyT" || e.code === "KeyY")) { e.preventDefault(); store.moveBy(ids, e.code === "KeyT" ? -1 : 1); keepFocus(outer); return; }
      if (mod && e.altKey && k === "t") { e.preventDefault(); insertSibling(store, ids[0], 0); return; }
      if (mod && e.altKey && k === "y") { e.preventDefault(); insertSibling(store, ids[ids.length - 1], 1); return; }
    };
    const selectedNodes = (): BNode[] => {
      if (store.getState().range) return store.rangeContent();
      const ids = store.getState().selection.ids;
      const loc = ids.length ? store.locate(ids[0]) : null;
      if (!loc) return [];
      return topLevelOrdered(store.getState().docs[loc.docId].blocks, ids).map((id) => store.block(id)!).filter(Boolean);
    };
    const onCopy = (e: ClipboardEvent, cut = false) => {
      if (typing(doc.activeElement) || !e.clipboardData) return;
      const nodes = selectedNodes();
      if (!nodes.length) return;
      const s = serializeBlocks(nodes);
      e.clipboardData.setData(BLOCKS_MIME, s.json);
      e.clipboardData.setData("text/html", s.html);
      e.clipboardData.setData("text/plain", s.text);
      e.preventDefault();
      if (cut && store.getState().range) store.deleteRange();
      else if (cut) store.remove(nodes.map((n) => n.id));
    };
    const onPaste = (e: ClipboardEvent) => {
      if (e.defaultPrevented) return; // ô gõ đã dán (vd đường dẫn → video: khối đổi, focus đã rời ô gõ)
      if (typing(doc.activeElement) || !e.clipboardData) return;
      const nodes = blocksFromClipboard(e.clipboardData);
      if (!nodes.length) return;
      e.preventDefault();
      // Dán đè lên dải chữ: xoá rồi chèn sau khối còn lại (một lần hoàn tác)
      if (store.getState().range && store.batch(() => { const c = store.deleteRange() ? store.getState().caret : null; if (c) store.insertAfter(c.id, nodes, { replaceEmpty: true }); return !!c; })) return;
      const ids = store.getState().selection.ids;
      // Đang chọn ô bảng: điền vùng dán từ ô đầu của vùng chọn
      const cells = selectedCellRect(store, ids);
      if (ids.length && pasteIntoTable(store, cells ? cellsInRect(cells.table, cells.rect)[0].id : ids[0], nodes)) return;
      if (ids.length) store.insertAfter(ids[ids.length - 1], nodes, { replaceEmpty: false });
      else {
        const docId = store.activeDocId;
        store.insert(docId, null, store.getState().docs[docId].blocks.length, nodes);
      }
    };
    const cut = (e: ClipboardEvent) => onCopy(e, true);
    doc.addEventListener("keydown", onKey);
    document.addEventListener("keydown", onKey); // Cây khối nằm ở trang ngoài
    doc.addEventListener("copy", onCopy as EventListener);
    doc.addEventListener("cut", cut as EventListener);
    doc.addEventListener("paste", onPaste as EventListener);
    return () => {
      doc.removeEventListener("keydown", onKey);
      document.removeEventListener("keydown", onKey);
      doc.removeEventListener("copy", onCopy as EventListener);
      doc.removeEventListener("cut", cut as EventListener);
      doc.removeEventListener("paste", onPaste as EventListener);
    };
  }, [doc, store, ui, readOnly]);
}

/** Khối không chọn riêng bằng phím mũi tên (đi thẳng vào chữ bên trong). */
const HIDDEN_NAV = new Set(["listItem", "tableRow"]);

/** Thôi thu nhỏ: phần đang chọn cuộn vào giữa màn hình. */
export function zoomIn(store: { getState(): { selection: { ids: string[] } } }, ui: { setZoomOut(v: boolean): void; blockEl(id: string): HTMLElement | null }) {
  ui.setZoomOut(false);
  const id = store.getState().selection.ids[0];
  if (id) requestAnimationFrame(() => ui.blockEl(id)?.scrollIntoView({ block: "center" }));
}

/** Người dùng vừa chỉnh kiểu của khối đang chọn mà theme đang đè: ép đúng thuộc tính đó để chỉnh là thấy đổi. */
function useForceOverTheme(doc: Document) {
  const { store } = useEditor();
  useEffect(() => {
    const last = new Map<string, unknown>();
    const timers = new Map<string, number>();
    const look = () => {
      const { ids, editing } = store.getState().selection;
      for (const id of editing ? [...ids, editing] : ids) {
        const attrs = store.block(id)?.attrs;
        // Lần đầu thấy khối chỉ ghi nhớ; hoàn tác / làm lại trả đúng bản cũ nên không sửa thêm
        if (last.has(id) && attrs && last.get(id) !== attrs && !store.canRedo) {
          clearTimeout(timers.get(id));
          timers.set(id, window.setTimeout(async () => {
            const el = () => doc.querySelector(`[data-ecx-block="${CSS.escape(id)}"]`);
            await settled(el());
            forceOverTheme(store, id, el());
          }, 150));
        }
        last.set(id, attrs);
      }
    };
    look();
    const stop = store.subscribe(look);
    return () => { stop(); timers.forEach((t) => clearTimeout(t)); };
  }, [store, doc]);
}

/**
 * Tô dải chữ chọn qua nhiều khối: CSS Custom Highlight (không đụng vùng chọn / focus của ô gõ); khối nguyên ở giữa (ảnh…)
 * có viền chọn. Trình duyệt chưa có Highlight → tô cả khối chữ.
 */
function useRangeHighlight(doc: Document): boolean {
  const { store, ui } = useEditor();
  const tick = useUiTick();
  const state = useEditorState(s => s);
  const range = state.range;
  useLayoutEffect(() => {
    const win = doc.defaultView as (Window & { Highlight?: new (...r: Range[]) => unknown; CSS: { highlights?: Map<string, unknown> } }) | null;
    const marked: HTMLElement[] = [];
    const overlay: HTMLElement[] = [];
    const info = range ? store.rangeInfo() : null;
    const selected = store.selectedText();
    const highlights = win?.CSS?.highlights;
    const ranges = selected.flatMap(({ id, from, to }) => {
      const view = richViews.get(id);
      if (!view || !highlights || !win?.Highlight) return [];
      try {
        const r = doc.createRange();
        const start = view.domAtPos(Math.min(from, view.state.doc.content.size));
        const end = view.domAtPos(Math.min(to, view.state.doc.content.size));
        r.setStart(start.node, start.offset);
        r.setEnd(end.node, end.offset);
        return [r];
      } catch { return []; }
    });
    if (ranges.length && win?.Highlight) highlights?.set("ecx-range", new win.Highlight(...ranges));
    // Trình duyệt chưa có Highlight (Firefox cũ): vẽ lớp tô theo từng dòng chữ đã chọn, không tô cả khối
    if (range && !(highlights && win?.Highlight)) for (const part of selected) {
      const view = richViews.get(part.id);
      if (!view) continue;
      const r = doc.createRange();
      const start = view.domAtPos(Math.min(part.from, view.state.doc.content.size)), end = view.domAtPos(Math.min(part.to, view.state.doc.content.size));
      r.setStart(start.node, start.offset);
      r.setEnd(end.node, end.offset);
      for (const box of r.getClientRects()) {
        const el = doc.createElement("div");
        el.className = "ecx-range-rect";
        el.style.cssText = `left:${box.left + doc.defaultView!.scrollX}px;top:${box.top + doc.defaultView!.scrollY}px;width:${box.width}px;height:${box.height}px`;
        doc.documentElement.appendChild(el);
        overlay.push(el);
      }
    }
    // Khối nằm trọn giữa vùng chọn mà không có chữ (ảnh, khoảng cách…) thì đóng khung; khối chữ đã được tô chữ
    const bare = (info?.whole ?? []).flatMap((id) => { const b = store.block(id); return b ? flatten([b]) : []; }).filter((b) => !b.inline && !b.content?.length);
    for (const { id } of bare) {
      const el = ui.blockEl(id);
      if (el) { el.classList.add("is-in-range"); marked.push(el); }
    }
    return () => {
      win?.CSS?.highlights?.delete("ecx-range");
      for (const el of marked) el.classList.remove("is-in-range");
      for (const el of overlay) el.remove();
    };
  }, [state, range, doc, store, ui, tick]);
  return !!range;
}

/**
 * onBlockReady + asset theo nhu cầu của plugin trong khung soạn (iframe): gọi lại khi khối đổi thuộc tính (dọn bản cũ trước),
 * dọn khi khối rời DOM; asset nạp một lần khi nội dung có khối / class khớp.
 */
function usePluginRuntime(doc: Document, docs: Record<string, { blocks: BNode[] }>) {
  const ready = useSyncExternalStore(onBlockPanelsChange, blockReadyFns, blockReadyFns);
  const assets = useSyncExternalStore(onBlockPanelsChange, blockAssets, blockAssets);
  const live = useRef(new Map<HTMLElement, { attrs: unknown; cleanups: Array<void | (() => void)> }>());
  useEffect(() => {
    const byId = new Map<string, BNode>();
    for (const d of Object.values(docs)) for (const b of flatten(d.blocks)) byId.set(b.id, b);
    if (assets.length) {
      const types = new Set([...byId.values()].map((b) => b.type));
      const classes = [...byId.values()].flatMap((b) => (typeof b.attrs.className === "string" ? b.attrs.className.split(/\s+/) : []));
      for (const a of assets) {
        const hit = a.when.blocks?.some((t) => types.has(t)) || (!!a.when.className && classes.some((c) => c.startsWith(a.when.className!)));
        if (!hit || doc.head.querySelector(`[data-ecx-asset="${CSS.escape(a.src)}"]`)) continue;
        const el = a.kind === "style" ? Object.assign(doc.createElement("link"), { rel: "stylesheet", href: a.src }) : Object.assign(doc.createElement("script"), { src: a.src, async: true });
        el.dataset.ecxAsset = a.src;
        doc.head.append(el);
      }
    }
    const run = () => {
      const seen = new Set<HTMLElement>();
      if (ready.length) for (const el of doc.querySelectorAll<HTMLElement>("[data-ecx-block]")) {
        const b = byId.get(el.dataset.ecxBlock!);
        if (!b) continue;
        const fns = ready.filter((r) => r.type === "*" || r.type === b.type);
        if (!fns.length) continue;
        seen.add(el);
        const cur = live.current.get(el);
        if (cur && cur.attrs === b.attrs) continue;
        cur?.cleanups.forEach((c) => { try { c?.(); } catch { /* bỏ qua */ } });
        live.current.set(el, { attrs: b.attrs, cleanups: fns.map((r) => { try { return r.fn(el, b.attrs); } catch (e) { console.warn("[ecomweb-editor] onBlockReady", b.type, e); } }) });
      }
      for (const [el, v] of live.current) if (!seen.has(el)) { v.cleanups.forEach((c) => { try { c?.(); } catch { /* bỏ qua */ } }); live.current.delete(el); }
    };
    run();
    if (!ready.length) return;
    // Khối vẽ lại / thêm / bỏ mà tài liệu không đổi tham chiếu (vd ServerBlock tải xong)
    const mo = new MutationObserver(run);
    mo.observe(doc.body, { childList: true, subtree: true });
    return () => mo.disconnect();
  }, [doc, docs, ready, assets]);
  useEffect(() => () => { for (const v of live.current.values()) v.cleanups.forEach((c) => { try { c?.(); } catch { /* bỏ qua */ } }); live.current.clear(); }, []);
}

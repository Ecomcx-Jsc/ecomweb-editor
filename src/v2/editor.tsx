import { ensurePresets, localBlockPresets } from "./core/block-presets";
import { numberKeys, rovingKeys } from "./ui/roving";
import type { RichNode } from "@ecomcx/ecomweb-content";
import { normalizeContent, CONTENT_VERSION } from "@ecomcx/ecomweb-content";
import { Check, Command as CommandIcon, ListTree, Monitor, Plus, Redo2, Smartphone, Sparkle, Tablet, Undo2, X, PanelRight, ZoomOut } from "lucide-react";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { coreBlockTypes, registerCoreBlocks } from "./blocks";
import { registeredPatterns, syncPluginBlocks } from "./blocks/compat";
import { registerCorePatterns } from "../shared/patterns";
import { registerCoreBindingSources } from "./core/bindings";
import { Canvas, type Device } from "./canvas/canvas";
import { EditorContext, EditorUi, useEditor, useEditorState, useUiTick, type EditorContextValue } from "./context";
import type { EditorHost } from "./core/host";
import { setPreviewRenderer } from "./ui/block-live-preview";
import { previewDynamic } from "./core/block-examples";
import { InserterPanel, InserterPopover } from "./ui/inserter";
import { EditorShortcuts } from "./ui/editor-shortcuts";
import { CommandPalette } from "./ui/command-palette";
import { FindBar, type FindRequest } from "./ui/find-bar";
import { SectionAdder } from "./ui/section-adder";
import { AiWrite } from "./ui/ai";
import { AiReview } from "./ai/review-ui";
import { AiStage } from "./ai/fx";
import { motionBlocks } from "./canvas/scroll-motion";
import { showOnPage } from "./ai/view";
import { runAiOps, AiSession, type AiRunOptions } from "./ai/run-ops";
import { buildSection, type AiBuildOptions, type AiBuildSpec } from "./ai/build";
import { prefersReducedMotion } from "./ai/fx";
import { AiChatPanel, type AiChatPanelProps } from "./ai/chat/panel";
import { chatText } from "./ai/chat/text";
import { labelsV2, type V2Labels } from "./labels";
import { localesVersion, onLocalesChange } from "../i18n";
import { blocksFromDoc, docFromBlocks, type BNode } from "./core/model";
import { BlockTypeRegistry } from "./core/registry";
import { Inspector } from "./ui/inspector";
import { ListView } from "./ui/list-view";
import { PatternLibraryButton } from "./ui/pattern-library";
import { PrefsStore, usePrefs, type PrefsStorage } from "./prefs";
import { Breadcrumbs, CodeEditor, MoreMenu } from "./ui/options";
import { isPhone, useKeyboardHeight, usePhone } from "./ui/use-phone";
import { EditorStore, type DocRecord } from "./core/store";
import { BlockContextMenu, BlockToolbar, DropIndicator, MenuItem, ToolButton } from "./ui/toolbar";
import { richViews } from "./text/rich-text";
import { Button, ensureKitStyles } from "../kit";

const cx = (...c: unknown[]) => c.filter((x): x is string => typeof x === "string" && x !== "").join(" ");

/** Nội dung lưu (ContentDoc, cây doc RichNode, HTML cũ) → khối cấp cao nhất. */
export function blocksFromContent(value: unknown): BNode[] {
  return splitContent(value).blocks;
}
/**
 * Tách nội dung lưu: khối soạn được (richtext) + các khối khác giữ nguyên (HTML nhập từ hệ thống cũ, khối của plugin cấp ContentDoc)
 * — truyền lại `extra` cho contentFromBlocks để lưu không mất dữ liệu.
 */
export function splitContent(value: unknown): { blocks: BNode[]; extra: Array<{ type: string; data: unknown; id?: string }> } {
  if (value == null) return { blocks: [], extra: [] };
  const { doc } = normalizeContent(value);
  const rich = doc.blocks.find((b) => b.type === "richtext")?.data as RichNode | undefined;
  return { blocks: blocksFromDoc(rich), extra: doc.blocks.filter((b) => b.type !== "richtext") };
}
/** Khối → nội dung lưu (ContentDoc chuẩn của CMS). */
export function contentFromBlocks(blocks: BNode[], extra: Array<{ type: string; data: unknown; id?: string }> = []) {
  return { version: CONTENT_VERSION, blocks: [{ type: "richtext", data: docFromBlocks(blocks) }, ...extra] };
}

export interface EditorProviderProps {
  /** Store có sẵn (tự quản lý) — hoặc truyền `value` để tạo mới. */
  store?: EditorStore;
  value?: unknown;
  /** Loại tài liệu gốc (post, template, part…) — template part, template hiện khối giao diện. */
  kind?: string;
  title?: string;
  host?: EditorHost;
  labels?: Partial<V2Labels>;
  /** Mã ngôn ngữ giao diện: "vi", "en" hoặc ngôn ngữ đã đăng ký bằng registerLocale. Mặc định "vi". */
  lang?: string;
  registry?: BlockTypeRegistry;
  /** Cho chèn khối giao diện (tên website, menu, danh sách bài, phần dùng chung). */
  dynamicBlocks?: boolean;
  /**
   * Template bao quanh khi sửa trang (template khoá): template hiện nhưng khoá, khối "Nội dung bài"
   * là chỗ sửa trang. Có nút bật/tắt hiện template.
   */
  frame?: { content: unknown; title?: string };
  /** Nơi lưu tuỳ chọn trình soạn của người dùng (mặc định localStorage). */
  prefsStorage?: PrefsStorage;
  /** Tuỳ chọn tạo sẵn (ứng dụng cần đọc tuỳ chọn ở ngoài trình soạn, vd bố cục trang theo "không phân tâm"). */
  prefs?: PrefsStore;
  /** Nội dung tài liệu gốc đổi (định dạng lưu). */
  onChange?(content: ReturnType<typeof contentFromBlocks>, blocks: BNode[]): void;
  children: ReactNode;
}

export function EditorProvider({ store: given, value, kind, title, host = {}, labels, lang, registry: givenRegistry, dynamicBlocks, frame, prefsStorage, prefs: givenPrefs, onChange, children }: EditorProviderProps) {
  const localeTick = useSyncExternalStore(onLocalesChange, localesVersion, localesVersion);
  const base = useMemo(() => labelsV2(lang), [lang, localeTick]);
  const allLabels = useMemo(() => ({ ...base, ...labels }), [base, labels]);
  const registry = useMemo(() => {
    if (givenRegistry) return givenRegistry;
    const r = new BlockTypeRegistry();
    registerCoreBlocks(r, allLabels, { dynamic: dynamicBlocks });
    return r;
  }, [givenRegistry, allLabels, dynamicBlocks]);
  const storeRef = useRef<EditorStore | null>(given ?? null);
  if (!storeRef.current) storeRef.current = new EditorStore({ kind, title, blocks: blocksFromContent(value) });
  const store = given ?? storeRef.current;
  useEffect(() => {
    if (!frame) { store.setFrame(null); return; }
    store.putDoc({ id: "frame", kind: "template", title: frame.title, blocks: blocksFromContent(frame.content), mode: "disabled" });
    store.setFrame("frame");
  }, [frame, store]);
  const ui = useMemo(() => new EditorUi(), []);
  ui.currentIds = () => store.currentIds;
  ui.selectBlock = (id) => store.select([id]);
  ui.onDeviceChange = () => store.breakMerge();
  // API cho ứng dụng: AI thao tác khối / dựng section (plan 72). Đợt sau gộp vào đợt chưa duyệt: dấu lề chung một thanh.
  // Màu của website (tên → mã) để lệnh AI hiểu "màu thương hiệu" như ô chọn màu
  const brand = Object.fromEntries(Object.entries(((host.presets as { colors?: Record<string, unknown> } | undefined)?.colors ?? {})).filter(([, v]) => typeof v === "string")) as Record<string, string>;
  const aiCtx = { store, registry, ui, labels: allLabels, colors: brand,
    createPattern: host.createPattern ? (blocks: BNode[]) => host.createPattern!(contentFromBlocks(blocks)) : undefined };
  const newSession = () => { const s = ui.aiSession ?? new AiSession(); s.skipped = []; return s; };
  ui.runAiOps = async (ops: unknown[], opts: AiRunOptions = {}) => {
    const session = newSession();
    const stage = opts.fx === undefined && typeof document !== "undefined" ? new AiStage({ store, ui, labels: allLabels }) : null;
    const was = new Map(motionBlocks(store).map((x) => [x.id, JSON.stringify(x.motion)]));
    const res = await runAiOps(aiCtx, ops, { ...opts, fx: opts.fx ?? stage ?? false }, session);
    if (session.pending.length) ui.setAiSession(session); else if (ui.aiSession === session) ui.setAiSession(null);
    // AI vừa đặt hiệu ứng: chạy thử ngay như khi người dùng tự chọn ở bảng thiết lập
    const moved = motionBlocks(store).filter((x) => was.get(x.id) !== JSON.stringify(x.motion)).map((x) => x.id);
    if (moved.length) window.setTimeout(() => showOnPage(aiCtx, { do: "play", ids: moved }), 150);
    return res;
  };
  ui.runAiBuild = async (spec: AiBuildSpec, opts: AiBuildOptions = {}) => {
    const session = newSession();
    const stage = opts.fx === undefined && typeof document !== "undefined" && !prefersReducedMotion() ? new AiStage({ store, ui, labels: allLabels }) : null;
    const res = await buildSection(aiCtx, spec, { ...opts, fx: opts.fx ?? stage ?? false });
    if (session.pending.length) ui.setAiSession(session);
    return res;
  };
  const ownPrefs = useMemo(() => (givenPrefs ? null : new PrefsStore(prefsStorage)), [givenPrefs, prefsStorage]);
  const prefs = givenPrefs ?? ownPrefs!;
  // Đang mở trình soạn: focus không ở ô nhập nào (vd Tab ra khỏi khung soạn) thì Backspace / ⌘← / ⌘→ là lệnh quay lại /
  // tới trang của trình duyệt (Safari) → chặn để không rời trang mất bài đang sửa
  useEffect(() => {
    const guard = (e: KeyboardEvent) => {
      const a = document.activeElement as HTMLElement | null;
      if (a && a !== document.body && (a.isContentEditable || /^(INPUT|TEXTAREA|SELECT|IFRAME)$/.test(a.tagName))) return;
      if ((e.key === "Backspace" && !e.metaKey && !e.ctrlKey) || ((e.metaKey || e.altKey) && (e.key === "ArrowLeft" || e.key === "ArrowRight"))) e.preventDefault();
    };
    document.addEventListener("keydown", guard);
    return () => document.removeEventListener("keydown", guard);
  }, []);
  // Khối của plugin (registerBlock) + mẫu có sẵn của lõi
  useEffect(() => syncPluginBlocks(registry), [registry]);
  // Kiểu đặt sẵn / mặc định khi chèn: nạp ngay khi mở trình soạn (khối chèn đầu tiên đã nhận mặc định)
  useEffect(() => ensurePresets((host.blockPresets ?? localBlockPresets).load), [host]);
  useEffect(() => { registerCoreBindingSources(allLabels.lang); }, [allLabels.lang]);
  useEffect(() => { if (!registeredPatterns().some((p) => p.name.startsWith("core/"))) registerCorePatterns(allLabels.lang); }, [allLabels.lang]);
  registry.hideControls = host.controls?.hide;
  const ctx: EditorContextValue = useMemo(() => ({ store, registry, host, labels: allLabels, ui, prefs }), [store, registry, host, allLabels, ui, prefs]);

  // Báo nội dung gốc đổi
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  useEffect(() => {
    let last = store.getState().docs[store.getState().rootId].blocks;
    return store.subscribe(() => {
      const blocks = store.getState().docs[store.getState().rootId].blocks;
      if (blocks === last) return;
      last = blocks;
      onChangeRef.current?.(contentFromBlocks(blocks), blocks);
    });
  }, [store]);

  return <EditorContext.Provider value={ctx}>{children}</EditorContext.Provider>;
}

/** Lưu mọi tài liệu có thay đổi: gốc qua `saveRoot`, tài liệu lồng (header, mẫu…) qua host.documents.save. */
export async function saveAll(ctx: EditorContextValue, saveRoot?: (content: ReturnType<typeof contentFromBlocks>, doc: DocRecord) => Promise<void>) {
  const { store, host } = ctx;
  ctx.ui.keepAiChanges?.(); // lưu / đăng khi còn thay đổi AI chưa duyệt = Giữ tất cả
  const dirty = store.dirtyDocs();
  const errors: string[] = [];
  await Promise.all(dirty.map(async (d) => {
    const sent = d.blocks;
    try {
      if (d.id === store.getState().rootId) { if (saveRoot) await saveRoot(contentFromBlocks(sent), d); else return; }
      else if (host.documents?.save) await host.documents.save({ kind: d.kind, ref: d.ref }, sent, contentFromBlocks(sent));
      else return;
      store.markSaved(d.id, sent);
    } catch (e) {
      errors.push(`${d.title ?? d.id}: ${(e as Error)?.message ?? e}`);
    }
  }));
  if (errors.length) throw new Error(errors.join("\n"));
}

function renderPreviewCanvas(ctx: EditorContextValue, value: { version: number; blocks: unknown[] }, store?: EditorStore) {
  return <EditorProvider value={value} store={store} kind="pattern-preview" registry={ctx.registry} labels={ctx.labels} host={{ ...ctx.host, documents: undefined, ai: undefined, queryPosts: undefined, dynamic: previewDynamic(ctx.labels.lang) }}><Canvas preview readOnly /></EditorProvider>;
}
setPreviewRenderer(renderPreviewCanvas);

export interface BlockEditorProps extends Omit<EditorProviderProps, "children"> {
  className?: string;
  /** Lưu tài liệu gốc (nút Lưu, ⌘S). Tài liệu lồng lưu qua host.documents.save. Không có → ẩn nút Lưu. */
  onSave?(content: ReturnType<typeof contentFromBlocks>): Promise<void>;
  /** Phần đầu thanh trên cùng (tên trang, nút quay lại…). */
  header?: ReactNode;
  /** Nút thêm của ứng dụng ở cuối thanh trên cùng, trước nút Lưu (lịch sử, đặt lại…). */
  actions?: ReactNode;
  /** Điện thoại (dưới 768px): nút của ứng dụng nằm ở thanh công cụ dưới (vd trợ lý AI riêng). */
  mobileActions?: ReactNode;
  /** Mục riêng của ứng dụng trong menu ⋮ Tuỳ chọn. */
  menuExtra?: (close: () => void) => ReactNode;
  /** Vẽ thêm trên nội dung trong khung soạn (ô tiêu đề bài). */
  canvasBefore?: ReactNode;
  /** Tiêu đề bài phía trên vùng nội dung, NGOÀI phần tử nội dung (như website). */
  canvasHeader?: ReactNode;
  /** Không có cột đọc (mẫu toàn bề rộng). */
  canvasFluid?: boolean;
  /** Thay khung soạn bằng lớp xem trước của ứng dụng. */
  canvasOverride?: ReactNode;
  canvasStylePreview?: string | null;
  defaultDevice?: Device;
  /** Kiểu biến thể khối của theme (theme.json › blockStyles). */
  blockStyles?: Record<string, Array<{ name: string; label: string }>>;
  /** Tay cầm lưu từ bên ngoài (nút "Lưu tất cả" của ứng dụng): trình soạn gắn hàm lưu vào `current` — cùng việc với nút Lưu / ⌘S. */
  saveHandle?: { current: (() => Promise<void>) | null };
  /** Báo khi có / hết thay đổi chưa lưu (kể cả tài liệu lồng). */
  onDirtyChange?(dirty: boolean): void;
  /**
   * Bảng cài đặt (bên phải) do ứng dụng điều khiển: ứng dụng có bảng riêng cùng phía (vd trợ lý AI) thì cho hai bảng dùng chung
   * một chỗ thay vì cùng mở và bóp khung soạn. Bỏ trống → trình soạn tự giữ trạng thái như cũ.
   */
  settingsOpen?: boolean;
  /** Người dùng bật / tắt bảng cài đặt (nút trên thanh, bảng lệnh). */
  onSettingsOpenChange?(open: boolean): void;
  /** Trợ lý AI ở bảng bên phải: chỉ cần `port`, phần còn lại tuỳ chọn. Không có thì không hiện nút. */
  chat?: Omit<AiChatPanelProps<any>, "open" | "onOpenChange" | "mount" | "waiting" | "reviewMount" | "closable" | "id" | "className" | "style">;
}

/** Trình soạn đầy đủ: thanh trên cùng, thư viện khối / cây khối, khung soạn, bảng cài đặt. */
export function BlockEditor({ className, onSave, header, actions, mobileActions, menuExtra, canvasBefore, canvasHeader, canvasFluid, canvasOverride, canvasStylePreview, defaultDevice = "desktop", blockStyles, saveHandle, onDirtyChange, settingsOpen, onSettingsOpenChange, chat, ...provider }: BlockEditorProps) {
  return (
    <EditorProvider {...provider}>
      <EditorShell className={className} onSave={onSave} header={header} actions={actions} mobileActions={mobileActions} menuExtra={menuExtra} canvasBefore={canvasBefore} canvasHeader={canvasHeader} canvasFluid={canvasFluid} canvasOverride={canvasOverride} canvasStylePreview={canvasStylePreview} defaultDevice={defaultDevice} blockStyles={blockStyles} saveHandle={saveHandle} onDirtyChange={onDirtyChange} settingsOpen={settingsOpen} onSettingsOpenChange={onSettingsOpenChange} chat={chat} />
    </EditorProvider>
  );
}

function EditorShell({ className, onSave, header, actions, mobileActions, menuExtra, canvasBefore, canvasHeader, canvasFluid, canvasOverride, canvasStylePreview, defaultDevice, blockStyles, saveHandle, onDirtyChange, settingsOpen, onSettingsOpenChange, chat }: Pick<BlockEditorProps, "chat" | "settingsOpen" | "onSettingsOpenChange" | "saveHandle" | "onDirtyChange" | "className" | "onSave" | "header" | "actions" | "mobileActions" | "menuExtra" | "canvasBefore" | "canvasHeader" | "canvasFluid" | "canvasOverride" | "canvasStylePreview" | "defaultDevice" | "blockStyles">) {
  const ctx = useEditor();
  const previewRender = (value: { version: number; blocks: unknown[] }) => renderPreviewCanvas(ctx, value);
  ctx.ui.renderPreview = previewRender;
  const { store, labels } = ctx;
  const p = usePrefs(ctx.prefs);
  const [palette, setPalette] = useState(false);
  const [find, setFind] = useState<FindRequest | null>(null);
  const openFind = (replace: boolean) => {
    // Chữ đang bôi đen trong một khối = chữ cần tìm
    const view = store.getState().selection.editing ? richViews.get(store.getState().selection.editing!) : undefined;
    const sel = view?.state.selection;
    const query = sel && !sel.empty ? view!.state.doc.textBetween(sel.from, sel.to, "\n") : "";
    setFind((f) => ({ at: (f?.at ?? 0) + 1, replace, query: query.includes("\n") ? "" : query }));
  };
  const openFindRef = useRef(openFind);
  openFindRef.current = openFind;
  useEffect(() => { ctx.ui.openFind = (replace) => openFindRef.current(replace); return () => { ctx.ui.openFind = null; }; }, [ctx.ui]);
  const [inserterQuery, setInserterQuery] = useState<string | undefined>(undefined);
  const [left, setLeft] = useState<"inserter" | "list" | null>(() => (ctx.prefs.get().showListView ? "list" : null));
  useEffect(() => { ctx.ui.browseAll = () => setLeft("inserter"); return () => { ctx.ui.browseAll = null; }; }, [ctx.ui]);
  // Điện thoại: bảng bên phải mở đè lên canvas nên mặc định đóng (mở bằng nút ở thanh trên)
  const [ownRight, setOwnRight] = useState(() => typeof window === "undefined" || !isPhone());
  // Trợ lý AI và bảng cài đặt dùng chung một chỗ: mở cái này thì cái kia nhường
  const [chatOpen, setChatOpen] = useState(false);
  const [chatSlot, setChatSlot] = useState<HTMLElement | null>(null);
  const [reviewSlot, setReviewSlot] = useState<HTMLElement | null>(null);
  const chatOpenRef = useRef(chatOpen);
  chatOpenRef.current = chatOpen;
  const chatShown = !!chat?.port && chatOpen && !p.distractionFree;
  const right = (settingsOpen ?? ownRight) && !chatShown;
  const rightRef = useRef(right);
  rightRef.current = right;
  const setRight = (next: boolean | ((open: boolean) => boolean)) => {
    const open = typeof next === "function" ? next(rightRef.current) : next;
    if (open) setChatOpen(false);
    if (settingsOpen === undefined) setOwnRight(open);
    onSettingsOpenChange?.(open);
  };
  useEffect(() => { ctx.ui.openInspector = () => { if (!rightRef.current) setRight(true); }; return () => { ctx.ui.openInspector = null; }; }); // eslint-disable-line react-hooks/exhaustive-deps
  // Khổ ban đầu do ứng dụng chọn; sau đó dùng chung qua ui.device (DeviceSwitcher, tab Kiểu dáng)
  useEffect(() => { if (defaultDevice) ctx.ui.setDevice(defaultDevice); }, [ctx.ui, defaultDevice]);
  const [saving, setSaving] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [error, setError] = useState<string | null>(null);
  useEditorState((s) => s.revision);
  const dirty = store.isDirty();

  const save = async () => {
    if (saving === "saving") return;
    setSaving("saving");
    setError(null);
    try {
      await saveAll(ctx, onSave ? (c) => onSave(c) : undefined);
      setSaving("saved");
    } catch (e) {
      setSaving("error");
      setError((e as Error).message);
    }
  };
  const saveRef = useRef(save);
  saveRef.current = save;
  useEffect(() => {
    if (!saveHandle) return;
    saveHandle.current = () => saveRef.current();
    return () => { saveHandle.current = null; };
  }, [saveHandle]);
  useEffect(() => { onDirtyChange?.(dirty); }, [dirty]); // eslint-disable-line react-hooks/exhaustive-deps
  // Khung soạn sẵn sàng sau lần vẽ đầu: theo dõi để ⌘S, ⌘F, ⌘K trong khung chạy ngay, không đợi lần sửa đầu tiên
  const canvasDoc = useSyncExternalStore(ctx.ui.subscribe, () => ctx.ui.canvasDoc, () => null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === "s") { e.preventDefault(); (document.activeElement as HTMLElement | null)?.blur?.(); setTimeout(() => void saveRef.current(), 30); }
      // Tìm (Ctrl+F) / thay thế (Ctrl+H; Mac ⌘⇧H vì ⌘H là ẩn ứng dụng). Đang ở ô tìm mà bấm nữa thì nhường ô tìm của trình duyệt.
      const k = e.key.toLowerCase();
      if (mod && !e.altKey && ctx.prefs.get().mode === "visual" && !(e.target as Element | null)?.closest?.("[data-ecx-find], [role=dialog]") && ((k === "f" && !e.shiftKey) || (k === "h" && e.shiftKey === e.metaKey))) { e.preventDefault(); openFindRef.current(k === "h"); return; }
      // Bảng lệnh: ⌘⇧P luôn mở; ⌘K chỉ khi không đang gõ chữ (trong ô chữ ⌘K là chèn liên kết)
      const t = e.target as HTMLElement | null;
      const typing = !!t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
      // Đang bôi đen qua nhiều khối / chọn nhiều khối: ⌘K là chèn liên kết vào phần đó
      const linking = !!store.getState().range || store.getState().selection.ids.length > 1;
      if (mod && ((e.shiftKey && e.key.toLowerCase() === "p") || (!e.shiftKey && !e.altKey && e.key.toLowerCase() === "k" && !typing && !linking))) { e.preventDefault(); setPalette(true); }
    };
    document.addEventListener("keydown", onKey);
    canvasDoc?.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("keydown", onKey); canvasDoc?.removeEventListener("keydown", onKey); };
  }, [canvasDoc]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (dirty && saving === "saved") setSaving("idle"); }, [dirty, saving]);

  const dirtyDocs = store.dirtyDocs();
  // Điện thoại: một hàng trên (quay lại, hoàn tác, xem, lưu, thêm) + hàng công cụ dưới; phần còn lại vào menu ⋮
  const phone = usePhone();
  const keyboard = useKeyboardHeight(phone);
  useEffect(() => {
    if (!keyboard) return;
    const frame = requestAnimationFrame(() => document.activeElement?.scrollIntoView({ block: "nearest" }));
    return () => cancelAnimationFrame(frame);
  }, [keyboard]);
  const hasFrame = useEditorState((s) => !!s.docs.frame);
  const frameOn = useEditorState((s) => s.frameId === "frame");
  const ui = ctx.ui;
  // Hai bảng đều phủ lên khung soạn: mở cái này thì đóng cái kia
  const toggleLeft = (tab: "inserter" | "list") => { if (left !== tab) { setRight(false); setChatOpen(false); } setLeft(left === tab ? null : tab); };
  const openPalette = `${labels.commandPalette} (${/Mac|iPhone|iPad/.test(typeof navigator === "undefined" ? "" : navigator.platform) ? "⌘⇧P" : "Ctrl+Shift+P"})`;
  const saveGroup = (onSave || ctx.host.documents?.save) && (
    <div data-ecx-region="save" role="group" aria-label={labels.save} tabIndex={-1}><Button variant="primary" className="ecx-save" disabled={!dirty || saving === "saving"} onClick={() => void save()} title={dirtyDocs.map((d) => d.title ?? d.id).join(", ")}>
      {saving === "saving" ? labels.saving : dirty ? `${labels.save}${dirtyDocs.length > 1 ? ` (${dirtyDocs.length})` : ""}` : labels.saved}
    </Button></div>
  );
  const phoneMenu = (close: () => void) => (
    <>
      {!p.distractionFree && <MenuItem icon={CommandIcon} label={labels.commandPalette} onClick={() => { close(); setPalette(true); }} />}
      {hasFrame && <MenuItem icon={frameOn ? Check : undefined} label={labels.showTemplate} onClick={() => { close(); store.setFrame(frameOn ? null : "frame"); }} />}
      {p.mode === "visual" && <MenuItem icon={ZoomOut} label={labels.zoomOut} onClick={() => { close(); ui.setZoomOut(!ui.zoomOut); }} />}
      {([["desktop", Monitor, labels.deviceDesktop], ["tablet", Tablet, labels.deviceTablet], ["mobile", Smartphone, labels.deviceMobile]] as const).map(([d, icon, text]) =>
        <MenuItem key={d} icon={icon} label={text} onClick={() => { close(); ui.setDevice(d); }} />)}
      {menuExtra?.(close)}
    </>
  );
  return (
    <div ref={(el) => { if (el) ensureKitStyles(el.ownerDocument); }} className={cx("ecx-editor", className, p.fullscreen && "is-fullscreen", p.distractionFree && "is-distraction-free", p.showIconLabels && "show-labels")} style={keyboard ? { maxHeight: keyboard } : undefined}>
      <div className={cx("ecx-topbar", phone && "ecx-topbar--compact")} data-ecx-region="toolbar" tabIndex={-1} role="toolbar" aria-label={labels.editor}>
        {phone ? <>
          <div className="ecx-topbar-start">
            {header}
            <ToolButton label={labels.undo} disabled={!store.canUndo} onClick={() => store.undo()}><Undo2 className="ecx-icon" /></ToolButton>
            <ToolButton label={labels.redo} disabled={!store.canRedo} onClick={() => store.redo()}><Redo2 className="ecx-icon" /></ToolButton>
          </div>
          <div className="ecx-topbar-end">
            {actions}
            {saveGroup}
            <MoreMenu extra={phoneMenu} />
          </div>
        </> : <>
        <div className="ecx-topbar-start">
          {header}
          {!p.distractionFree && <ToolButton label={labels.addBlock} active={left === "inserter"} className="ecx-tool-primary" onClick={() => setLeft(left === "inserter" ? null : "inserter")}>{left === "inserter" ? <X className="ecx-icon" /> : <Plus className="ecx-icon" />}</ToolButton>}
          {!p.distractionFree && <ToolButton label={`${labels.commandPalette} (${/Mac|iPhone|iPad/.test(typeof navigator === "undefined" ? "" : navigator.platform) ? "⌘⇧P" : "Ctrl+Shift+P"})`} onClick={() => setPalette(true)}><CommandIcon className="ecx-icon" /></ToolButton>}
          <ToolButton label={labels.undo} disabled={!store.canUndo} onClick={() => store.undo()}><Undo2 className="ecx-icon" /></ToolButton>
          <ToolButton label={labels.redo} disabled={!store.canRedo} onClick={() => store.redo()}><Redo2 className="ecx-icon" /></ToolButton>
          {!p.distractionFree && <ToolButton label={labels.listView} active={left === "list"} onClick={() => setLeft(left === "list" ? null : "list")}><ListTree className="ecx-icon" /></ToolButton>}
          {!p.distractionFree && p.mode === "visual" && <PatternLibraryButton renderPreview={previewRender} />}
          <FrameToggle />
          {p.mode === "visual" && <ZoomToggle />}
        </div>
        <div className="ecx-topbar-end">
          <DeviceSwitcher />
          {!p.distractionFree && <ToolButton label={labels.settings} active={right} onClick={() => setRight(!right)}><PanelRight className="ecx-icon" /></ToolButton>}
          {chat?.port && !p.distractionFree && <ToolButton label={chatText("aiChat.title", undefined, labels.lang)} active={chatOpen} aria-expanded={chatOpen} data-ai-menu onClick={() => setChatOpen(!chatOpen)}><Sparkle className="ecx-icon" /></ToolButton>}
          {actions}
          <MoreMenu extra={menuExtra} />
          {saveGroup}
        </div>
        </>}
      </div>
      <CommandPalette open={palette} onClose={() => setPalette(false)} actions={{
        save: () => void saveRef.current(), toggleList: () => setLeft((l) => (l === "list" ? null : "list")), toggleSettings: () => setRight((r) => !r),
        find: () => openFind(true),
        openInserter: (q) => { setInserterQuery(q); setLeft("inserter"); },
      }} />
      {error && <div className="ecx-notice is-error" role="alert">{error}</div>}
      {p.fixedToolbar && p.mode === "visual" && <div className="ecx-fixed-toolbar"><BlockToolbar placement="fixed" /></div>}
      <div className="ecx-body">
        {left && !p.distractionFree && <aside className="ecx-left" data-ecx-region="list" tabIndex={-1} aria-label={left === "list" ? labels.listView : labels.addBlock}>{left === "inserter" ? <InserterPanel key={inserterQuery ?? ""} initialQuery={inserterQuery} onClose={() => setLeft(null)} onInserted={() => { /* Điện thoại: bảng đè lên canvas nên chèn xong thì đóng để tiếp tục soạn */ if (isPhone()) setLeft(null); }} /> : <ListView onClose={() => setLeft(null)} />}</aside>}
        <main className="ecx-main" data-ecx-region="canvas" tabIndex={-1} aria-label={labels.canvas}>{find && !canvasOverride && p.mode === "visual" && <FindBar request={find} onClose={() => setFind(null)} />}{canvasOverride ?? (p.mode === "code" ? <CodeEditor header={canvasHeader} /> : <Canvas before={canvasBefore} header={canvasHeader} fluid={canvasFluid} stylePreviewCss={canvasStylePreview} />)}</main>
        {right && !p.distractionFree && <aside className="ecx-right" data-ecx-region="settings" tabIndex={-1} aria-label={labels.settings} onKeyDown={(e) => { rovingKeys(e); numberKeys(e); }}><Inspector blockStyles={blockStyles} />{chat?.port && <div ref={setReviewSlot} className="ecx-right-foot" />}</aside>}
        {chatShown && <aside ref={setChatSlot} className="ecx-right ecx-right--chat" data-ecx-region="settings" data-ecx-ai-cover="" tabIndex={-1} />}
        {chat?.port && <AiChatPanel {...chat} closable open={chatShown} mount={chatSlot} waiting={!chatSlot} reviewMount={reviewSlot} onOpenChange={setChatOpen}
          // AI mở bảng cài đặt để chỉnh khối: xong thì về lại khung chat
          onTurn={() => {
            const after = chat.onTurn?.();
            const wasOpen = chatOpenRef.current;
            return () => { after?.(); if (wasOpen) setChatOpen(true); };
          }} />}
      </div>
      {p.showBreadcrumbs && !keyboard && !p.distractionFree && p.mode === "visual" && <Breadcrumbs />}
      {phone && !p.distractionFree && <div className="ecx-mobile-bar" data-mobile-bar hidden={!!keyboard} role="toolbar" aria-label={labels.tools}>
        {p.mode === "visual" && <PatternLibraryButton renderPreview={previewRender} label={labels.barPatterns} className="ecx-mobile-item" />}
        <ToolButton label={labels.addBlock} active={left === "inserter"} className="ecx-mobile-item" onClick={() => toggleLeft("inserter")}><Plus className="ecx-icon" /></ToolButton>
        <ToolButton label={labels.barOutline} active={left === "list"} className="ecx-mobile-item" onClick={() => toggleLeft("list")}><ListTree className="ecx-icon" /></ToolButton>
        {mobileActions}
        {chat?.port && <ToolButton label={labels.barAi} active={chatOpen} aria-expanded={chatOpen} data-ai-menu className="ecx-mobile-item" onClick={() => { setLeft(null); setChatOpen(!chatOpen); }}><Sparkle className="ecx-icon" /></ToolButton>}
        <ToolButton label={labels.barSettings} active={right} className="ecx-mobile-item" onClick={() => { setLeft(null); setRight(!right); }}><PanelRight className="ecx-icon" /></ToolButton>
      </div>}
      <EditorOverlays />
    </div>
  );
}

/** Chọn khổ màn hình đang soạn (máy tính / máy tính bảng / điện thoại): khung soạn và tab Kiểu dáng cùng theo. */
export function DeviceSwitcher() {
  const { ui, labels, prefs } = useEditor();
  const p = usePrefs(prefs);
  useUiTick();
  return (
    <div className="ecx-tool-group" role="group" aria-label={labels.devices}>
      {([["desktop", Monitor, labels.deviceDesktop], ["tablet", Tablet, labels.deviceTablet], ["mobile", Smartphone, labels.deviceMobile]] as const).map(([d, I, text]) =>
        <ToolButton key={d} label={text} active={ui.device === d} aria-pressed={ui.device === d} onClick={() => ui.setDevice(d)}><I className="ecx-icon" /></ToolButton>)}
    {ui.device === "desktop" && p.exactView && ui.frameFit < 0.995 && (
        <button type="button" className="ecx-exact-view" data-ecx-exact-view aria-pressed="true" title={`${labels.exactView} — ${labels.exactViewOff}`} onMouseDown={(e) => e.preventDefault()} onClick={() => prefs.set({ exactView: false })}>{labels.scaledTo.replace("{n}", String(Math.round(ui.frameFit * 100)))}</button>
      )}
    </div>
  );
}

/** Bật / tắt hiện template quanh trang (khi có template bao quanh). */
function ZoomToggle() {
  const { ui, labels } = useEditor();
  useUiTick();
  return <ToolButton label={labels.zoomOut} active={ui.zoomOut} onClick={() => { ui.setZoomOut(!ui.zoomOut); if (ui.zoomOut) ui.announce(labels.zoomOutHint); }}><ZoomOut className="ecx-icon" /></ToolButton>;
}

function FrameToggle() {
  const { store, labels } = useEditor();
  const hasFrame = useEditorState((s) => !!s.docs.frame);
  const on = useEditorState((s) => s.frameId === "frame");
  if (!hasFrame) return null;
  return (
    <label className="ek-check ecx-frame-toggle">
      <input type="checkbox" checked={on} onChange={(e) => store.setFrame(e.target.checked ? "frame" : null)} /> {labels.showTemplate}
    </label>
  );
}

/** Vùng thông báo cho trình đọc màn hình (đã chép, đã chèn…). */
function LiveRegion() {
  const { ui, store, labels } = useEditor();
  useUiTick();
  // Báo khi chèn / xoá / chuyển khối (so danh sách id của tài liệu đang soạn; gộp theo nhịp 150ms để không tính mỗi phím gõ)
  useEffect(() => {
    const ids = () => { const out: string[] = []; const walk = (l: BNode[]) => l.forEach((b) => { out.push(b.id); if (b.content) walk(b.content); }); walk(store.getState().docs[store.activeDocId]?.blocks ?? []); return out; };
    let prev = ids(); let prevDoc = store.activeDocId; let timer: ReturnType<typeof setTimeout> | undefined;
    const check = () => {
      const cur = ids();
      if (store.activeDocId === prevDoc) {
        const a = new Set(prev); const b = new Set(cur);
        const added = cur.filter((i) => !a.has(i)).length; const removed = prev.filter((i) => !b.has(i)).length;
        if (added && !removed) ui.announce(labels.announceInserted.replace("{n}", String(added)));
        else if (removed && !added) ui.announce(labels.announceRemoved.replace("{n}", String(removed)));
        else if (!added && !removed && prev.some((i, k) => cur[k] !== i)) ui.announce(labels.announceMoved);
      }
      prev = cur; prevDoc = store.activeDocId;
    };
    const off = store.subscribe(() => { clearTimeout(timer); timer = setTimeout(check, 150); });
    return () => { off(); clearTimeout(timer); };
  }, [store, ui, labels]);
  return <div className="ecx-sr-only" aria-live="polite" role="status">{ui.announcement}</div>;
}

/** Lớp nổi phía trên khung soạn: thanh công cụ khối, popover chèn, đường thả. Dùng khi tự dựng bố cục riêng. */
export function EditorOverlays() {
  return (
    <>
      <BlockToolbar />
      <BlockContextMenu />
      <InserterPopover />
      <SectionAdder />
      <AiWrite />
      <DropIndicator />
      <AiReview />
      <LiveRegion />
      <EditorShortcuts />
    </>
  );
}

export { coreBlockTypes };

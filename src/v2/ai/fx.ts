import type { RichNode } from "@ecomcx/ecomweb-content";
import type { EditorStore } from "../core/store";
import type { EditorUi } from "../context";
import type { V2Labels } from "../labels";
import { flatten } from "../core/ops";
import { inlineNodes } from "../core/markdown";
import { kindOf, type BNode } from "../core/model";
import { pathGet } from "../ui/device-style";
import { styleTabOf, type AiApplied, type AiFx, type AiOp, type AiSession } from "./run-ops";
import { commandTargets } from "./commands";

/**
 * Hiệu ứng "AI làm như người thật" (plan 72 · B): con trỏ AI là một lớp phủ riêng (position: fixed, chỉ transform) — không vẽ lại khung soạn.
 * Khối trong khung soạn chỉ nhận thuộc tính `data-ecx-ai` (React không đụng) + WAAPI transform / opacity.
 */
export interface StageCtx { store: EditorStore; ui: EditorUi; labels: V2Labels }

const LAYER_ID = "ecx-ai-layer";
const clamp = (n: number, a: number, b: number) => Math.max(a, Math.min(b, n));
/** Inspector dựng lại theo khối vừa chọn ở lượt sau (useDeferredValue): chờ tới khi đúng khối, tối đa ~600 ms. */
async function inspectorOf(id: string) {
  for (let i = 0; i < 36; i++) {
    const e = document.querySelector(".ecx-inspector");
    // Chưa có bảng (ứng dụng đang mở tab chứa nó) → chờ tiếp; không có sau ~600 ms → thôi, op vẫn áp
    if (e && e.getAttribute("data-ecx-block") === id) return;
    await frames(1);
  }
}
/** Màn hẹp: bảng Thuộc tính che khung soạn → mở nó làm bố cục nhảy (CLS); chỉ cuộn tới khối và nháy viền. */
const roomForInspector = (ui: EditorUi) => (ui.canvasFrame?.getBoundingClientRect().width ?? window.innerWidth) >= 600 && window.innerWidth >= 900;
const frames = (n = 1) => new Promise<void>((r) => { const go = (k: number) => requestAnimationFrame(() => (k <= 1 ? r() : go(k - 1))); go(n); });

export const prefersReducedMotion = (win: Window = window) => !!win.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/**
 * Chỗ đứng của con trỏ cạnh một khối / ô mà không che chữ trong đó: lề phải, không đủ thì lề trái, không đủ nữa thì chỉ còn
 * mũi tên (ẩn chữ "AI") ở khoảng trống phía trên.
 */
export function cursorSpot(rect: { left: number; right: number; top: number }, width: number): { x: number; y: number; compact?: true } {
  if (rect.right + 60 <= width) return { x: rect.right + 4, y: rect.top };
  if (rect.left - 60 >= 0) return { x: rect.left - 60, y: rect.top };
  return { x: Math.max(0, Math.min(width - 18, rect.right - 18)), y: Math.max(0, rect.top - 22), compact: true };
}
/** Đứng yên quá lâu = xong việc → tự ẩn (dù nơi gọi quên). */
const IDLE_HIDE_MS = 2500;

/** Lớp phủ + con trỏ AI dùng chung (duyệt "Xem từng chỗ" cũng dùng). */
export class AiCursor {
  readonly layer: HTMLElement;
  private el: HTMLElement;
  private x = 0; private y = 0; private placed = false;
  private idle: ReturnType<typeof setTimeout> | undefined;
  visible = false;
  /** Khung soạn đi theo AI (plan 78 mục 6); người dùng tự cuộn → false, nút "Tới chỗ AI đang sửa" bật lại. */
  follow = true;
  /** Khối AI đang sửa (nút "Tới chỗ AI đang sửa" cuộn tới). */
  target: string | null = null;
  constructor(private doc: Document, private ui: EditorUi) {
    let layer = doc.getElementById(LAYER_ID);
    if (!layer) {
      layer = doc.createElement("div");
      layer.id = LAYER_ID;
      layer.className = "ecx-ai-layer";
      layer.setAttribute("data-ecx-ai-ui", "");
      doc.body.appendChild(layer);
    }
    this.layer = layer;
    this.el = doc.createElement("div");
    this.el.className = "ecx-ai-cursor";
    this.el.setAttribute("aria-hidden", "true");
    this.el.innerHTML = `<svg width="18" height="22" viewBox="0 0 18 22"><path d="M1 1l15 9.5-6.8 1.3L6 19z" fill="#f26251" stroke="#fff" stroke-width="1.5" stroke-linejoin="round"/></svg><span>AI</span>`;
    this.el.style.opacity = "0";
    layer.appendChild(this.el);
  }
  place(x: number, y: number) { this.x = x; this.y = y; this.el.style.transform = `translate3d(${x}px,${y}px,0)`; if (this.visible) this.arm(); }
  private arm() { clearTimeout(this.idle); this.idle = setTimeout(() => this.hide(), IDLE_HIDE_MS); }
  show() {
    if (!this.placed) {
      const f = this.ui.canvasFrame?.getBoundingClientRect();
      this.place(f ? f.right - 40 : 200, f ? f.top + 60 : 120);
      this.placed = true;
    }
    this.el.style.opacity = "1";
    this.visible = true;
    this.arm();
  }
  hide() { this.visible = false; clearTimeout(this.idle); this.el.style.opacity = "0"; }
  grab(on: boolean) { this.el.classList.toggle("is-grab", on); }
  remove() { clearTimeout(this.idle); this.el.remove(); }
  /** Bay theo đường cong êm 250–450 ms theo khoảng cách (tới ~120 ms khi nhịp nhanh). */
  fly(x: number, y: number, speed = 1, instant = false, over?: DOMRect): Promise<void> {
    this.show();
    // Điểm đích nằm trên chữ (khối đang sửa, hoặc ô được chỉ): đứng cạnh, không đè lên
    const rect = over ?? (this.target ? this.ui.blockRect?.(this.target) : null);
    const inside = !!rect && x >= rect.left - 4 && x <= rect.right && y >= rect.top - 4 && y <= rect.bottom;
    const spot = inside ? cursorSpot(rect!, this.doc.defaultView?.innerWidth ?? 1200) : null;
    if (spot) ({ x, y } = spot);
    this.el.classList.toggle("is-compact", !!spot?.compact);
    const d = Math.hypot(x - this.x, y - this.y);
    const dur = instant ? 0 : clamp(250 + d * 0.35, 250, 450) * clamp(speed, 0.2, 1);
    if (!dur || d < 2) { this.place(x, y); return Promise.resolve(); }
    const sx = this.x, sy = this.y, mx = (sx + x) / 2 + (y - sy) * 0.18, my = (sy + y) / 2 - (x - sx) * 0.18;
    const t0 = performance.now();
    const win = this.doc.defaultView!;
    return new Promise((res) => {
      const step = (now: number) => {
        let t = Math.min(1, (now - t0) / dur);
        t = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
        const u = 1 - t;
        this.place(u * u * sx + 2 * u * t * mx + t * t * x, u * u * sy + 2 * u * t * my + t * t * y);
        if (now - t0 < dur) win.requestAnimationFrame(step); else { this.place(x, y); res(); }
      };
      win.requestAnimationFrame(step);
    });
  }
  /** Bay tới khối (cuộn êm nếu khuất). */
  async goTo(id: string, speed = 1, instant = false) {
    const el = this.ui.blockEl(id);
    if (!el) return null;
    this.target = id;
    if (!instant && this.follow) await scrollTo(el, this.ui, id);
    const r = this.ui.blockRect(id);
    if (!r) return el;
    const win = this.doc.defaultView;
    // Không theo (người dùng đang xem chỗ khác): con trỏ dừng ở mép khung nhìn phía khối
    const y = clamp(r.top + Math.min(18, r.height / 2), 8, (win?.innerHeight ?? 800) - 30);
    await this.fly(r.left + r.width * 0.7, y, speed, instant);
    return el;
  }
}

/** Đáy khung nhìn bị che (khung chat dạng tấm dưới ở màn hẹp): ứng dụng đánh dấu bằng [data-ecx-ai-cover]. */
export function coverTop(doc: Document = document): number {
  const win = doc.defaultView!;
  let top = win.innerHeight;
  for (const e of Array.from(doc.querySelectorAll<HTMLElement>("[data-ecx-ai-cover]"))) {
    const r = e.getBoundingClientRect();
    if (r.height > 0 && r.width >= win.innerWidth * 0.6 && r.top > win.innerHeight * 0.2 && r.top < top) top = r.top;
  }
  return top;
}
/** Khối đã nằm gọn trong phần nhìn thấy (trừ phần bị che ở đáy). */
export function inView(r: { top: number; bottom: number; height: number }, viewBottom: number, margin = 48) {
  const room = viewBottom - margin;
  return r.top >= margin && (r.bottom <= room || (r.height > room - margin && r.top <= room - 120));
}

/** Khung cuộn chứa khối: trong khung soạn (iframe) nếu nó tự cuộn, không thì khung cuộn gần nhất bên ngoài. */
function scrollerOf(el: HTMLElement): { node: Element; scale: number } {
  const doc = el.ownerDocument;
  const inner = doc.scrollingElement;
  const frame = doc.defaultView?.frameElement as HTMLElement | null;
  const scale = frame ? frame.getBoundingClientRect().width / (frame.offsetWidth || 1) || 1 : 1;
  for (let n: Element | null = el.parentElement; n && n !== doc.documentElement; n = n.parentElement) {
    const st = doc.defaultView!.getComputedStyle(n);
    // Khung chỉ cuộn ngang (bảng rộng) cũng báo overflow-y: auto và thừa vài px chiều cao: không phải khung cuộn trang
    if (/(auto|scroll)/.test(st.overflowY) && n.scrollHeight > n.clientHeight + 24) return { node: n, scale };
  }
  if (inner && inner.scrollHeight > inner.clientHeight + 1) return { node: inner, scale };
  for (let n: Element | null = frame?.parentElement ?? null; n; n = n.parentElement) {
    const st = getComputedStyle(n);
    if (/(auto|scroll)/.test(st.overflowY) && n.scrollHeight > n.clientHeight + 1) return { node: n, scale: 1 };
  }
  return { node: document.scrollingElement ?? document.documentElement, scale: 1 };
}

/** Cuộn êm tới khối nếu nó khuất (hoặc sát mép, hoặc dưới tấm chat che đáy); chờ cuộn xong. */
async function scrollTo(el: HTMLElement, ui: EditorUi, id?: string) {
  const win = el.ownerDocument.defaultView;
  if (!win) return;
  const rect = () => (id && ui.blockRect(id)) || el.getBoundingClientRect();
  const r = rect();
  const bottom = coverTop();
  if (inView(r, bottom)) return;
  const top = Math.max(48, ui.canvasFrame?.getBoundingClientRect().top ?? 0);
  const room = bottom - 48 - top;
  // Khối cao: đầu khối lên gần mép trên; còn lại: giữa phần nhìn thấy (trên tấm chat nếu có)
  const delta = r.height > room * 0.7 ? r.top - top - 12 : r.top + r.height / 2 - (top + room / 2);
  // Tấm chat che đáy: thêm chỗ trống cuối bài để khối cuối cuộn lên được trên tấm chat
  const covered = Math.max(0, window.innerHeight - bottom);
  // (giữ sau lượt AI: bỏ ngay thì bài co lại, khối vừa sửa rơi xuống dưới tấm chat; tấm chat đóng → lần sau về 0)
  if (covered) el.ownerDocument.documentElement.style.setProperty("--ecx-ai-cover", `${covered}px`);
  else el.ownerDocument.documentElement.style.removeProperty("--ecx-ai-cover");
  if (covered) await frames(1);
  const { node, scale } = scrollerOf(el);
  // Ở rất xa: nhảy thẳng tới, cuộn êm qua cả bài dài vừa chậm vừa hay bị ngắt giữa chừng
  const far = Math.abs(delta) > 1.5 * room;
  node.scrollBy({ top: delta / scale, behavior: far || prefersReducedMotion(win) ? "instant" : "smooth" });
  let last = -1, stable = 0;
  for (let i = 0; i < 40 && stable < 3; i++) {
    await Promise.race([frames(), new Promise((res) => setTimeout(res, 50))]);
    const now = rect().top;
    stable = Math.abs(now - last) < 0.5 ? stable + 1 : 0;
    last = now;
  }
  // Cuộn hụt (bị ngắt, khung lồng nhau): trình duyệt tự đưa tới
  const end = rect();
  if (end.bottom < top || end.top > bottom) el.scrollIntoView({ block: covered ? "start" : "center", behavior: "instant" });
  ui.bump();
}

/** Lấy n ký tự đầu của chữ có định dạng (giữ đậm / nghiêng / liên kết). */
export function sliceInline(nodes: RichNode[], n: number): RichNode[] {
  const out: RichNode[] = [];
  let left = n;
  for (const x of nodes) {
    if (left <= 0) break;
    if (x.type === "text") { const t = x.text ?? ""; out.push(t.length <= left ? x : { ...x, text: t.slice(0, left) }); left -= t.length; }
    else { out.push(x); left -= 1; }
  }
  return out;
}
const inlineLen = (nodes: RichNode[] | undefined) => (nodes ?? []).reduce((n, x) => n + (x.type === "text" ? (x.text ?? "").length : 1), 0);
/** Lệnh viết chữ: chữ hiện dần ngay trong khung soạn (plan 78 mục 7). */
const WRITES = new Set(["doc.write", "section.write", "block.insert", "text.set"]);

const mapInline = (blocks: BNode[], id: string, inline: RichNode[]): BNode[] => blocks.map((b) => (b.id === id ? { ...b, inline } : b.content ? { ...b, content: mapInline(b.content, id, inline) } : b));
const removeIds = (blocks: BNode[], ids: Set<string>): BNode[] => blocks.filter((b) => !ids.has(b.id)).map((b) => (b.content ? { ...b, content: removeIds(b.content, ids) } : b));

const setAi = (el: Element | null | undefined, v: string | null) => { if (el) { if (v) el.setAttribute("data-ecx-ai", v); else el.removeAttribute("data-ecx-ai"); } };

/** Đổi giá trị thành chữ ngắn cho "Trước: …". */
export function fmtValue(v: unknown): string {
  if (v === undefined || v === null || v === "") return "—";
  if (typeof v === "boolean") return v ? "bật" : "tắt";
  if (typeof v === "object") { const s = JSON.stringify(v); return s.length > 36 ? s.slice(0, 35) + "…" : s; }
  const s = String(v);
  return s.length > 36 ? s.slice(0, 35) + "…" : s;
}

const typeNodes = (type: string, level: unknown, md: string): RichNode[] => [
  type === "heading" ? { type: "heading", attrs: { level: Number(level) || 2 }, content: inlineNodes(md) } : { type: "paragraph", content: inlineNodes(md) },
];

export class AiStage implements AiFx {
  private cursor: AiCursor;
  private paused = false;
  private idle = 0;
  private stopped = false;
  private waiters: Array<() => void> = [];
  private gateWait: ((v: "go" | "stop") => void) | null = null;
  private speed = 1;
  private reduced: boolean;
  private applying = false;
  private touchedIds = new Set<string>();
  private cleanups: Array<() => void> = [];
  private pill: HTMLElement | null = null;
  private followBtn: HTMLElement | null = null;
  /** runAiOps gán: chat biết đang tạm dừng / chạy tiếp (không còn quay "Bước 1/2…" khi pill hiện). */
  onPausedChange: ((paused: boolean) => void) | null = null;
  session: AiSession | null = null;
  constructor(private c: StageCtx) {
    this.reduced = prefersReducedMotion();
    this.cursor = new AiCursor(document, c.ui);
  }
  get ui() { return this.c.ui; }
  get layer() { return this.cursor.layer; }

  // ----------------------------------------------------------------- vòng đời
  begin(total: number, session?: AiSession, signal?: AbortSignal) {
    this.session = session ?? null;
    // Bấm Dừng trong chat: dừng ngay cả lúc đang viết chữ (phần đã viết giữ lại)
    if (signal) { const onAbort = () => this.stop(); if (signal.aborted) this.stopped = true; else { signal.addEventListener("abort", onAbort); this.cleanups.push(() => signal.removeEventListener("abort", onAbort)); } }
    // Nhịp: mỗi op ~0,9 s; nhiều op thì tự nhanh dần để cả đợt ≤ ~8 s
    this.speed = clamp(8000 / Math.max(1, total) / 900, 0.3, 1);
    const doc = this.ui.canvasDoc;
    doc?.documentElement.setAttribute("data-ecx-ai-run", "");
    if (!this.reduced) this.cursor.show();
    const store = this.c.store;
    // Người dùng chen vào: gõ / bấm / kéo (trong khung soạn hoặc bảng của trình soạn) → tạm dừng
    const onInput = (e: Event) => {
      if (this.applying) return;
      const t = e.target as Element | null;
      if (!t?.closest || t.closest("[data-ecx-ai-ui]")) return;
      const inCanvas = t.ownerDocument === this.ui.canvasDoc;
      if (!inCanvas && !t.closest(".ecx-inspector, .ecx-toolbar, .ecx-left, .ecx-context-menu, .ecx-inserter")) return;
      const own = t.closest?.("[data-ecx-block]")?.getAttribute("data-ecx-block");
      if (own) this.touchedIds.add(own);
      for (const id of store.currentIds) this.touchedIds.add(id);
      this.pause();
      // Không đụng gì thêm thì tự làm tiếp, khỏi bắt người dùng tìm nút
      window.clearTimeout(this.idle);
      this.idle = window.setTimeout(() => this.resume(), 5000);
    };
    this.cleanups.push(() => window.clearTimeout(this.idle));
    const evs = ["keydown", "pointerdown", "dragstart", "paste", "cut"] as const;
    const docs = [document, doc].filter((d): d is Document => !!d);
    for (const d of docs) for (const ev of evs) { d.addEventListener(ev, onInput, true); this.cleanups.push(() => d.removeEventListener(ev, onInput, true)); }
    // Người dùng tự cuộn (bánh xe / vuốt) trong lúc AI chạy: thôi theo, hiện nút "Tới chỗ AI đang sửa"
    const onScroll = (e: Event) => { if (!(e.target as Element | null)?.closest?.("[data-ecx-ai-ui], [data-ecx-ai-cover]")) this.unfollow(); };
    for (const d of docs) for (const ev of ["wheel", "touchmove"] as const) { d.addEventListener(ev, onScroll, { capture: true, passive: true }); this.cleanups.push(() => d.removeEventListener(ev, onScroll, true)); }
    // Sửa không qua sự kiện (vd phím tắt): khối đổi mà AI không ghi → người sửa
    let prev = store.getState().docs;
    const off = store.subscribe(() => {
      const next = store.getState().docs;
      if (next === prev) return;
      if (!this.applying) {
        for (const [id, d] of Object.entries(next)) {
          const p = prev[id];
          if (!p || p.blocks === d.blocks) continue;
          const old = new Map(flatten(p.blocks).map((b) => [b.id, b]));
          for (const b of flatten(d.blocks)) if (old.get(b.id) !== b) this.touchedIds.add(b.id);
        }
      }
      prev = next;
    });
    this.cleanups.push(off);
  }
  end() {
    for (const f of this.cleanups.splice(0)) f();
    this.pill?.remove(); this.pill = null;
    this.followBtn?.remove(); this.followBtn = null;
    this.ui.setAiGhost(null);
    this.ui.canvasDoc?.querySelectorAll("[data-ecx-ai]").forEach((e) => e.removeAttribute("data-ecx-ai"));
    this.ui.canvasDoc?.documentElement.removeAttribute("data-ecx-ai-run");
    this.layer.querySelectorAll(".ecx-ai-drop, .ecx-ai-plus, .ecx-ai-chip").forEach((e) => e.remove());
    this.cursor.hide();
    window.setTimeout(() => this.cursor.remove(), 600);
  }
  touched() { return this.touchedIds; }
  get following() { return this.cursor.follow; }

  // ----------------------------------------------------------------- theo AI (mục 6)
  unfollow() {
    if (!this.cursor.follow || this.stopped) return;
    this.cursor.follow = false;
    const b = document.createElement("button");
    b.type = "button";
    b.className = "ecx-ai-follow";
    b.setAttribute("data-ecx-ai-ui", "");
    b.textContent = this.c.labels.aiGoToAi;
    b.addEventListener("click", () => { void this.refollow(); });
    // Màn hẹp: nút nằm trên tấm chat che đáy
    const covered = window.innerHeight - coverTop();
    if (covered > 0) b.style.bottom = `${covered + 16}px`;
    document.body.appendChild(b);
    this.followBtn = b;
  }
  async refollow() {
    this.cursor.follow = true;
    this.followBtn?.remove(); this.followBtn = null;
    const id = this.cursor.target;
    const el = id ? this.ui.blockEl(id) : null;
    if (el && id) await scrollTo(el, this.ui, id);
  }

  // ----------------------------------------------------------------- tạm dừng
  private pause() {
    if (this.paused || this.stopped) return;
    this.paused = true;
    const l = this.c.labels;
    const pill = document.createElement("div");
    pill.className = "ecx-ai-pause";
    pill.setAttribute("data-ecx-ai-ui", "");
    pill.setAttribute("role", "status");
    pill.innerHTML = `<span></span><button type="button" data-act="go"></button><button type="button" data-act="stop"></button>`;
    (pill.firstChild as HTMLElement).textContent = l.aiOpsPaused;
    (pill.querySelector("[data-act=go]") as HTMLElement).textContent = l.aiOpsResume;
    (pill.querySelector("[data-act=stop]") as HTMLElement).textContent = l.aiOpsStop;
    pill.addEventListener("click", (e) => { const a = (e.target as HTMLElement).getAttribute("data-act"); if (a === "go") this.resume(); else if (a === "stop") this.stop(); });
    document.body.appendChild(pill);
    this.pill = pill;
    this.onPausedChange?.(true);
  }
  resume() { if (this.paused) this.onPausedChange?.(false); this.paused = false; this.pill?.remove(); this.pill = null; this.waiters.splice(0).forEach((w) => w()); this.gateWait?.("go"); this.gateWait = null; }
  stop() { this.stopped = true; this.resume(); }
  get isPaused() { return this.paused; }
  private async alive() { while (this.paused && !this.stopped) await new Promise<void>((r) => this.waiters.push(r)); }
  private async wait(ms: number) {
    if (this.reduced) return;
    await this.alive();
    await new Promise((r) => setTimeout(r, ms * this.speed));
    await this.alive();
  }
  async gate(): Promise<"go" | "stop"> {
    if (this.paused && !this.stopped) await new Promise<void>((r) => this.waiters.push(r));
    return this.stopped ? "stop" : "go";
  }

  // ----------------------------------------------------------------- một op
  async perform(op: AiOp, _i: number, n: number, apply: () => AiApplied | null): Promise<AiApplied | null> {
    const t0 = performance.now();
    try { return await this.performOne(op, apply); } finally {
      // Tự nhanh dần: op nào quá ngân sách (8 s / số op) thì các op sau gấp hơn; nhanh hơn thì nới lại
      if (!this.reduced && !this.paused) this.speed = clamp(this.speed * clamp((8000 / Math.max(1, n)) / Math.max(1, performance.now() - t0), 0.6, 1.15), 0.12, 1);
    }
  }
  private async performOne(op: AiOp, apply: () => AiApplied | null): Promise<AiApplied | null> {
    const run = () => { this.applying = true; try { return apply(); } finally { this.applying = false; } };
    try {
      if (this.reduced) {
        // Giảm chuyển động: không bay / không gõ chữ; vẫn tới chỗ sửa và hiện cả đoạn một lần
        const r = run();
        if (r) { const id = r.ids.find((x) => this.c.store.block(x)); const el = id ? await this.blockAppears(id) : null; if (el && id && this.cursor.follow) { this.cursor.target = id; await scrollTo(el, this.ui, id); } await this.flash(r.ids); }
        return r;
      }
      switch (op.op) {
        case "insert": case "duplicate": case "wrap": return await this.insert(op, run);
        case "move": return await this.move(op, run);
        case "remove": return await this.remove(op, run);
        case "text": return await this.text(op, run);
        default: return op.op.includes(".") && (op.op as string) !== "block.set" ? await this.command(op, run) : await this.attrs(op, run);
      }
    } finally {
      this.layer.querySelectorAll(".ecx-ai-drop, .ecx-ai-plus, .ecx-ai-chip").forEach((e) => e.remove());
      this.cursor.grab(false);
    }
  }

  /** Reduced motion: chỉ nháy viền 1 lần. */
  private async flash(ids: string[]) {
    await frames(2);
    const els = ids.map((id) => this.ui.blockEl(id));
    els.forEach((e) => setAi(e, "flash"));
    // Không chặn op kế: viền chỉ nháy 1 lần rồi tự tắt
    window.setTimeout(() => els.forEach((e) => { if (e?.getAttribute("data-ecx-ai") === "flash") setAi(e, null); }), 650);
  }

  private async blockAppears(id: string) {
    for (let i = 0; i < 20; i++) { const el = this.ui.blockEl(id); if (el) return el; await frames(); }
    return null;
  }

  /** Vị trí khe thả (toạ độ màn hình) trước khi áp: giữa hai khối kề nhau của danh sách cha. */
  private gap(parentId: string | null, index: number, ids: string[] = []): { x: number; y: number; w: number } | null {
    const { store, ui } = this.c;
    const docs = store.getState().docs;
    const list: BNode[] = parentId ? store.block(parentId)?.content ?? [] : docs[store.activeDocId]?.blocks ?? [];
    const rest = list.filter((b) => !ids.includes(b.id));
    const shift = list.slice(0, index).filter((b) => ids.includes(b.id)).length;
    const i = clamp(index - shift, 0, rest.length);
    const prev = rest[i - 1] && ui.blockRect(rest[i - 1].id), next = rest[i] && ui.blockRect(rest[i].id);
    if (prev) return { x: prev.left, y: prev.bottom + 3, w: prev.width };
    if (next) return { x: next.left, y: next.top - 3, w: next.width };
    const p = parentId && ui.blockRect(parentId);
    return p ? { x: p.left, y: p.top + 6, w: p.width } : null;
  }

  private mark(cls: string, x: number, y: number, w = 0): HTMLElement {
    const e = document.createElement("div");
    e.className = cls;
    e.style.transform = `translate3d(${x}px,${y}px,0)`;
    if (w) e.style.width = `${w}px`;
    this.layer.appendChild(e);
    return e;
  }

  private async typeInto(set: (nodes: RichNode[] | null) => void, type: string, level: unknown, md: string) {
    const total = clamp(md.length * 14, 220, 1100);
    const t0 = performance.now();
    while (true) {
      await this.alive();
      const p = Math.min(1, (performance.now() - t0) / (total * this.speed));
      set(typeNodes(type, level, md.slice(0, Math.max(1, Math.ceil(md.length * p)))));
      if (p >= 1 || this.stopped) break;
      await frames(2);
    }
  }

  private async insert(op: AiOp, run: () => AiApplied | null) {
    const { store, ui } = this.c;
    const spec = op.op === "insert" ? op.block : null;
    const parentId = op.op === "insert" ? op.parent ?? null : null;
    const docId = (parentId && store.locate(parentId)?.docId) || store.activeDocId;
    let index = op.op === "insert" && Number.isInteger(op.index) ? op.index! : (parentId ? store.block(parentId)?.content?.length : store.getState().docs[docId]?.blocks.length) ?? 0;
    let anchor: string | null = null;
    if (op.op === "duplicate") { const loc = store.locate(op.id); anchor = op.id; if (loc) { index = loc.index + 1; } }
    const loc = anchor ? store.locate(anchor) : null;
    const g = this.gap(loc ? loc.parent?.id ?? null : parentId, index);
    if (anchor) await this.cursor.goTo(anchor, this.speed);
    if (g) {
      await this.cursor.fly(g.x + g.w / 2 + 14, g.y + 10, this.speed);
      const plus = this.mark("ecx-ai-plus", g.x + g.w / 2 - 13, g.y - 13);
      plus.textContent = "+";
      await this.wait(420);
      plus.remove();
    }
    // Khối chữ: chạy chữ như khối nháp (ai-ghost), rồi chèn khối thật
    const typed = !!spec && kindOf(spec.type) === "text" && typeof spec.text === "string" && spec.text.length > 0;
    if (typed) {
      const ghost = { docId, parentId, index, nodes: [] as RichNode[], writing: true };
      await this.typeInto((nodes) => ui.setAiGhost({ ...ghost, nodes: nodes ?? [] }), spec!.type, spec!.attrs?.level, spec!.text!);
      ui.setAiGhost(null);
    }
    const r = run();
    if (!r) return null;
    const el = await this.blockAppears(r.ids[0]);
    if (el) {
      const br = ui.blockRect(r.ids[0]);
      if (br) { this.cursor.target = r.ids[0]; void this.cursor.fly(br.left + Math.min(60, br.width / 2), br.top + 10, this.speed); }
      setAi(el, "focus");
      if (!typed) {
        const isMedia = kindOf(el.getAttribute("data-type") ?? "") === "atom";
        if (isMedia) setAi(el, "skel");
        el.animate?.([{ opacity: 0, transform: "translateY(6px) scale(.98)" }, { opacity: 1, transform: "none" }], { duration: 260 * this.speed + 40, easing: "cubic-bezier(.2,.8,.2,1)" });
        if (isMedia) { await this.wait(420); setAi(el, "focus"); el.animate?.([{ opacity: 0.35 }, { opacity: 1 }], { duration: 300 * this.speed + 40 }); }
      }
      await this.wait(typed ? 300 : 360);
      setAi(el, null);
    }
    return r;
  }

  private async move(op: Extract<AiOp, { op: "move" }>, run: () => AiApplied | null) {
    const { store } = this.c;
    const ids = op.ids;
    const el = await this.cursor.goTo(ids[0], this.speed);
    if (el) { setAi(el, "lift"); this.cursor.grab(true); await this.wait(220); }
    const g = this.gap(op.parent ?? null, Number.isInteger(op.index) ? op.index : 0, ids);
    if (g) {
      const line = this.mark("ecx-ai-drop", g.x, g.y - 1.5, g.w);
      await this.cursor.fly(g.x + g.w * 0.7, g.y + 8, this.speed);
      await this.wait(120);
      line.remove();
    }
    void store;
    const r = run();
    if (!r) { setAi(el, null); return null; }
    await this.wait(340);
    for (const id of r.ids) setAi(this.ui.blockEl(id), null);
    this.cursor.grab(false);
    return r;
  }

  private async remove(op: Extract<AiOp, { op: "remove" }>, run: () => AiApplied | null) {
    const { ui } = this.c;
    const els = op.ids.map((id) => ui.blockEl(id));
    await this.cursor.goTo(op.ids[0], this.speed);
    els.forEach((e) => setAi(e, "del"));
    await this.wait(520);
    const rect = (() => {
      const rs = op.ids.map((id) => ui.blockRect(id)).filter((r): r is DOMRect => !!r);
      if (!rs.length) return null;
      const top = Math.min(...rs.map((r) => r.top)), bottom = Math.max(...rs.map((r) => r.bottom));
      return { left: rs[0].left, top, width: rs[0].width, height: bottom - top };
    })();
    const snippet = (els[0]?.textContent ?? "").trim().slice(0, 40);
    const r = run();
    if (!r) { els.forEach((e) => setAi(e, null)); return null; }
    // Vạch "Đã xoá" do canvas vẽ trong luồng (AiTombView) từ phiên duyệt; ở lại tới khi giữ / bỏ / lưu
    if (rect) this.c.ui.aiTombHeights.set(op.ids[0], rect.height);
    this.session?.emit();
    this.c.ui.reviewChanged();
    await this.wait(300);
    return r;
  }

  private async text(op: Extract<AiOp, { op: "text" }>, run: () => AiApplied | null) {
    const { store, ui } = this.c;
    const loc = store.locate(op.id);
    const el = await this.cursor.goTo(op.id, this.speed);
    setAi(el, "focus");
    if (loc && typeof op.markdown === "string" && op.markdown) {
      const ghost = { docId: loc.docId, parentId: loc.parent?.id ?? null, index: loc.index, replaces: op.id, nodes: [] as RichNode[], writing: true };
      await this.typeInto((nodes) => ui.setAiGhost({ ...ghost, nodes: nodes ?? [] }), loc.block.type, loc.block.attrs.level, op.markdown);
      ui.setAiGhost(null);
    }
    const r = run();
    await this.wait(260);
    setAi(this.ui.blockEl(op.id), null);
    return r;
  }

  /** Khối lệnh nhắm tới trước khi chạy (để con trỏ + khung soạn tới đó). */
  private anchorOf(o: Record<string, any>): string | null {
    const { store } = this.c;
    const top = store.getState().docs[store.activeDocId]?.blocks ?? [];
    const fold = (x: string) => x.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    const text = (b: BNode): string => (b.inline ? b.inline.map((n) => n.text ?? "").join("") : (b.content ?? []).map(text).join(" "));
    if (o.op === "doc.write") return top[0]?.id ?? null;
    if (o.op === "section.write") { const h = fold(String(o.heading ?? "")); return top.find((b) => b.type === "heading" && fold(text(b)) === h)?.id ?? top.at(-1)?.id ?? null; }
    if (o.to === "end" || o.position === "end") return top.at(-1)?.id ?? null;
    if (o.to === "start" || o.position === "start") return top[0]?.id ?? null;
    return commandTargets(o).find((id) => store.locate(id)) ?? (o.op === "block.insert" ? top.at(-1)?.id ?? null : null);
  }

  /** Lệnh ý định (plan 78): con trỏ + khung soạn tới chỗ sửa (mục 6), chạy, rồi tới kết quả; lệnh viết chữ thì chữ hiện dần (mục 7). */
  private async command(op: AiOp, run: () => AiApplied | null) {
    const { store } = this.c;
    const o = op as unknown as Record<string, any>;
    const pre = this.anchorOf(o);
    const el = pre ? await this.cursor.goTo(pre, this.speed) : null;
    setAi(el, "focus");
    await this.wait(160);
    const r = run();
    setAi(el, null);
    if (!r) return null;
    const ids = r.ids.filter((id) => store.block(id));
    if (r.typeText && WRITES.has(op.op)) { await this.write(ids); return r; }
    const id = ids[0];
    const out = id ? await this.blockAppears(id) : null;
    if (out && id) {
      await this.cursor.goTo(id, this.speed);
      setAi(out, "focus");
      if (r.kind === "insert") out.animate?.([{ opacity: 0, transform: "translateY(6px) scale(.98)" }, { opacity: 1, transform: "none" }], { duration: 260 * this.speed + 40, easing: "cubic-bezier(.2,.8,.2,1)" });
      await this.wait(300);
      setAi(out, null);
    }
    return r;
  }

  /**
   * Chữ hiện dần như đang gõ (mục 7): khối mới / viết lại hiện lần lượt, chữ gõ dần trong khung soạn, con trỏ + khung soạn chạy theo.
   * Bấm Dừng giữa chừng: giữ phần đã viết (khối chưa hiện bỏ đi, khối đang gõ giữ chữ đã gõ) — vẫn trong cùng một bước hoàn tác.
   */
  private async write(ids: string[]) {
    const { store, ui } = this.c;
    const els = await Promise.all(ids.map(async (id, n) => (n === 0 ? null : this.blockAppears(id))));
    els.forEach((e) => setAi(e, "wait"));
    const left = new Set(ids);
    try {
      for (const id of ids) {
        if (this.stopped) break;
        const loc = store.locate(id);
        if (!loc) { left.delete(id); continue; }
        setAi(ui.blockEl(id), null);
        const el = await this.blockAppears(id);
        const b = loc.block;
        if (el) await this.cursor.goTo(id, this.speed);
        if ((b.type === "paragraph" || b.type === "heading") && b.inline?.length) {
          const total = inlineLen(b.inline);
          const ghost = { docId: loc.docId, parentId: loc.parent?.id ?? null, index: loc.index, replaces: id, writing: true };
          const node = (n: number): RichNode[] => [b.type === "heading" ? { type: "heading", attrs: { level: Number(b.attrs.level) || 2 }, content: sliceInline(b.inline!, n) } : { type: "paragraph", content: sliceInline(b.inline!, n) }];
          const dur = clamp(total * 14, 220, 1100);
          const t0 = performance.now();
          let shown = 0;
          while (true) {
            await this.alive();
            if (this.stopped) break;
            shown = Math.max(1, Math.ceil(total * Math.min(1, (performance.now() - t0) / (dur * this.speed))));
            ui.setAiGhost({ ...ghost, nodes: node(shown) });
            // Con trỏ chạy theo dòng chữ; dòng mới xuống dưới phần nhìn thấy thì khung soạn cuộn theo
            const gr = ui.blockRect(id) ?? (ui.canvasDoc?.querySelector(".ecx-ai-ghost") as HTMLElement | null)?.getBoundingClientRect();
            if (gr && this.cursor.follow && gr.bottom > coverTop() - 48) await this.cursor.goTo(id, 1, true);
            if (shown >= total) break;
            await frames(2);
          }
          ui.setAiGhost(null);
          if (this.stopped && shown < total) {
            // Giữ phần đã gõ
            this.applying = true;
            try { store.commit(loc.docId, mapInline(store.getState().docs[loc.docId].blocks, id, sliceInline(b.inline, shown)), { structural: false, select: undefined }); } finally { this.applying = false; }
          }
        } else if (el) {
          el.animate?.([{ opacity: 0, transform: "translateY(6px)" }, { opacity: 1, transform: "none" }], { duration: 260 * this.speed + 40, easing: "cubic-bezier(.2,.8,.2,1)" });
          await this.wait(240);
        }
        left.delete(id);
      }
    } finally {
      ui.setAiGhost(null);
      if (this.stopped && left.size) {
        this.applying = true;
        try {
          const docId = store.locate([...left][0])?.docId;
          if (docId) store.commit(docId, removeIds(store.getState().docs[docId].blocks, left));
        } finally { this.applying = false; }
      }
      ids.forEach((id) => setAi(ui.blockEl(id), null));
    }
  }

  /** Thuộc tính: mở Inspector đúng khối + đúng tab, ô đổi sáng + "Trước: …". */
  private async attrs(op: AiOp, run: () => AiApplied | null) {
    const { store, ui, labels } = this.c;
    // Một lệnh cho nhiều khối: con trỏ tới khối đầu, các khối còn lại cùng nháy viền
    const id = (op as { id?: string }).id ?? (op as { ids?: string[] }).ids![0];
    const el = await this.cursor.goTo(id, this.speed);
    setAi(el, "focus");
    // Tách từng bước ra từng khung: chọn khối → mở Inspector → đổi tab (dựng cả bảng trong một khung có thể > 50 ms)
    // Đang ở khung chat (bảng thiết lập không hiện): chỉ diễn trên bài, không giật người dùng sang bảng khác
    const panel = roomForInspector(ui) && (!ui.aiDocked || !!document.querySelector(".ecx-inspector"));
    // Không có chỗ cho bảng thiết lập (đang ở khung chat): giữ nguyên phần người dùng đang chọn / bôi đen
    if (panel && (!store.currentIds.includes(id) || store.currentIds.length !== 1)) ui.selectBlock?.(id);
    await frames(1);
    if (panel) { ui.openInspector?.(); await frames(1); await inspectorOf(id); }
    const predicted = predictTab(op);
    if (panel) ui.requestInspectorTab(predicted);
    await this.wait(180);
    const before = store.block(id);
    void before;
    const r = run();
    if (!r) { setAi(el, null); return null; }
    const newId = r.ids[0];
    if (panel && newId !== id) ui.selectBlock?.(newId);
    if (r.ids.length > 1) void this.flash(r.ids.slice(1));
    if (panel) {
      await inspectorOf(newId);
      if (r.tab && r.tab !== predicted) ui.requestInspectorTab(r.tab);
    }
    await frames(3);
    const key = (r.keys ?? []).find((k) => k !== "style") ?? r.keys?.[0] ?? "";
    let field = panel ? this.findField(key, r.keys ?? []) : null;
    let restoreState: HTMLElement | null = null;
    // Ô nằm trong mục đang gập: mở từng mục như người dùng cho tới khi thấy ô
    if (!field && panel) {
      let opened = 0;
      for (const b of Array.from(document.querySelectorAll<HTMLElement>('.ecx-inspector .ecx-style-section-toggle[aria-expanded="false"]'))) {
        if (++opened > 8) break;
        b.click(); await frames(2);
        field = this.findField(key, r.keys ?? []);
        if (field) break;
      }
    }
    // Ô thuộc trạng thái Rê chuột: con trỏ bấm thẻ "Rê chuột" của mục chứa ô, chỉnh xong trả về thẻ cũ
    if (!field && panel && (r.keys ?? []).some((k) => k.startsWith("hover.") || k === "link.hover")) {
      const root = document.querySelector(".ecx-inspector");
      for (const tl of Array.from(root?.querySelectorAll<HTMLElement>(".ecx-state-tabs") ?? [])) {
        const tabs = Array.from(tl.querySelectorAll<HTMLElement>('[role="tab"]'));
        const cur = tabs.find((t) => t.getAttribute("aria-selected") === "true"), hov = tabs[1];
        if (!hov || hov === cur) continue;
        const tr = hov.getBoundingClientRect();
        await this.cursor.fly(tr.left + tr.width / 2, tr.top + tr.height / 2, this.speed);
        hov.click(); await frames(3);
        field = this.findField(key, r.keys ?? []);
        if (field) { restoreState = cur ?? null; break; }
        cur?.click(); await frames(2);
      }
    }
    setAi(this.ui.blockEl(newId) ?? el, "fix");
    if (field) {
      field.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
      await frames(2);
      const fr = field.getBoundingClientRect();
      await this.cursor.fly(fr.left + Math.min(40, fr.width / 2), fr.top + Math.min(14, fr.height / 2), this.speed, false, fr);
      setAi(field, "hl");
      const fk = field.getAttribute("data-ecx-key") ?? key;
      let prev: unknown = r.before ? ("style" in r.before ? pathGet(r.before.style, fk) : r.before[key]) : undefined;
      if (prev && typeof prev === "object" && "base" in prev) prev = (prev as { base: unknown }).base;
      const chip = this.mark("ecx-ai-chip", fr.left + 8, fr.bottom - 2);
      chip.textContent = `${labels.aiOpsBefore}: ${fmtValue(prev)}`;
      await this.stepValue(field, prev);
      await this.wait(450);
      setAi(field, null);
      chip.remove();
    } else await this.wait(480);
    if (restoreState?.isConnected) {
      const rr = restoreState.getBoundingClientRect();
      await this.cursor.fly(rr.left + rr.width / 2, rr.top + rr.height / 2, this.speed);
      restoreState.click(); await frames(2);
    }
    setAi(this.ui.blockEl(newId) ?? el, null);
    return r;
  }

  /** Giá trị chạy như người chỉnh (≈450 ms, ease-out): ô màu chuyển màu, thanh trượt chạy núm, công tắc gạt; con trỏ đi theo núm. */
  private async stepValue(field: HTMLElement, prev: unknown) {
    const D = 450, ease = (t: number) => 1 - Math.pow(1 - t, 3);
    const range = field.querySelector<HTMLInputElement>('input[type="range"]');
    const sw = field.querySelector<HTMLInputElement>('input[type="checkbox"]');
    const dot = field.querySelector<HTMLElement>(".ecx-color-dot");
    if (range) {
      const to = Number(range.value), min = Number(range.min || 0), max = Number(range.max || 100);
      // chưa có giá trị cũ: chạy từ giá trị mặc định (0 nằm trong khoảng, không thì đầu mút gần nhất)
      const p0 = parseFloat(String(prev ?? "")), from = Number.isFinite(p0) ? p0 : Math.min(max, Math.max(min, 0));
      if (from === to) return;
      const rr = range.getBoundingClientRect();
      const xOf = (v: number) => rr.left + 8 + ((v - min) / Math.max(1e-9, max - min)) * Math.max(0, rr.width - 16);
      this.cursor.grab(true);
      await this.cursor.fly(xOf(from), rr.top + rr.height / 2, this.speed);
      const t0 = performance.now();
      await new Promise<void>((res) => {
        const step = (now: number) => {
          const t = Math.min(1, (now - t0) / D), v = from + (to - from) * ease(t);
          range.value = String(v);
          this.cursor.place(xOf(v), rr.top + rr.height / 2);
          if (t < 1) requestAnimationFrame(step); else { range.value = String(to); res(); }
        };
        requestAnimationFrame(step);
      });
      this.cursor.grab(false);
    } else if (sw) {
      const to = sw.checked;
      const from = typeof prev === "boolean" ? prev : !to;
      if (from === to) return;
      const r = sw.getBoundingClientRect();
      await this.cursor.fly(r.left + r.width / 2, r.top + r.height / 2, this.speed);
      sw.style.transition = "none"; sw.checked = from; void sw.offsetWidth; sw.style.transition = "";
      await frames(2);
      sw.checked = to;
      await this.wait(D);
    } else if (dot) {
      const to = getComputedStyle(dot).backgroundColor;
      const p = typeof prev === "string" && CSS.supports("color", prev) ? prev : "transparent";
      dot.animate?.([{ backgroundColor: p }, { backgroundColor: to }], { duration: D, easing: "ease-out" });
      await this.wait(D);
    }
  }

  private findField(key: string, keys: string[]): HTMLElement | null { return findInspectorField(key, keys); }
}

/** Ô của Inspector theo khoá (data-ecx-key), hoặc ô con khi chỉ biết khoá cha. */
export function findInspectorField(key: string, keys: string[] = []): HTMLElement | null {
  const root = document.querySelector(".ecx-inspector");
  if (!root) return null;
  for (const k of [key, ...keys, key.split(".")[0]]) {
    if (!k) continue;
    const w = root.querySelector<HTMLElement>(`[data-ecx-key="${CSS.escape(k)}"]`);
    if (w) return w;
  }
  for (const k of [key, ...keys]) {
    if (!k) continue;
    const w = root.querySelector<HTMLElement>(`[data-ecx-key^="${CSS.escape(k)}."]`);
    if (w) return w;
  }
  return null;
}

/**
 * Bấm một dòng Trước/Sau (plan 78 mục 11): chọn khối, mở Inspector đúng tab, mở nhóm đang gập, cuộn tới và nháy sáng ô;
 * con trỏ AI bay tới ô. Không có ô (chữ, cấu trúc): cuộn tới khối và nháy viền.
 */
export async function revealControl(ui: EditorUi, blockId: string, key: string, tab: "settings" | "style" | "advanced", hold = false) {
  const cursor = new AiCursor(document, ui);
  try {
    const el = await cursor.goTo(blockId, 1);
    if (!key || key === "text" || key === "content" || !roomForInspector(ui)) {
      if (!hold) {
        setAi(el, "flash");
        window.setTimeout(() => { if (el?.getAttribute("data-ecx-ai") === "flash") setAi(el, null); }, 900);
      }
      return null;
    }
    ui.selectBlock?.(blockId);
    await frames(1);
    ui.openInspector?.(true);
    await frames(1);
    await inspectorOf(blockId);
    ui.requestInspectorTab(tab);
    await frames(3);
    let field = findInspectorField(key);
    if (!field) {
      let opened = 0;
      for (const b of Array.from(document.querySelectorAll<HTMLElement>('.ecx-inspector .ecx-style-section-toggle[aria-expanded="false"]'))) {
        if (++opened > 8) break;
        b.click(); await frames(2);
        field = findInspectorField(key);
        if (field) break;
      }
    }
    if (!field) return null;
    field.scrollIntoView?.({ block: "center", behavior: prefersReducedMotion() ? "auto" : "smooth" });
    await frames(6);
    const fr = field.getBoundingClientRect();
    await cursor.fly(fr.left + Math.min(40, fr.width / 2), fr.top + Math.min(14, fr.height / 2), 1, prefersReducedMotion(), fr);
    if (!hold) {
      setAi(field, "hl");
      const f = field;
      window.setTimeout(() => setAi(f, null), 1600);
    }
    return field;
  } finally {
    window.setTimeout(() => { cursor.hide(); window.setTimeout(() => cursor.remove(), 400); }, 900);
  }
}

export function predictTab(op: AiOp): "settings" | "style" | "advanced" {
  switch (op.op) {
    case "style": return styleTabOf(Object.keys(op.parts));
    case "blockStyle": return "style";
    case "bind": return "settings";
    case "set": return Object.keys(op.attrs).every((k) => k === "anchor" || k === "className") ? "advanced" : "settings";
    default: return "settings";
  }
}

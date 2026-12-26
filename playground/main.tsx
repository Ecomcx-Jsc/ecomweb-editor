import { useRef, useState } from "react";
import { ChatProbe } from "./chat";
import { createRoot } from "react-dom/client";
import contentCss from "@ecomcx/ecomweb-content/style.css?url";
import "../src/v2/editor.css";
import { BlockEditor, NoteMarks, type NoteMark, ChangePreview, DocTitle, makeBlock, useEditor, type ChangeDecisions, type ChangeMarks, EditorStore, blocksFromContent, contentFromBlocks, fixTree, flatten, inlineText, registerAnimation, AiKey, registerBlock, registerBlockPanel, registerIcons, registerPattern, type EditorHost } from "../src/v2";
import { defineBlock } from "@ecomcx/ecomweb-content";
import { registerBindingSource } from "../src/v2/ui/bindings";

/**
 * Playground: trình soạn template "Trang chủ" có header/footer là phần dùng chung (tài liệu lồng), dữ liệu thật cho khối động.
 * `?doc=post` → soạn bài viết thường; `?empty=1` → tài liệu trống; `?lang=en` → tiếng Anh.
 * Test E2E đọc/ghi qua window.__ecx (store, các lần lưu).
 */
const params = new URLSearchParams(location.search);
const p = (text: string) => ({ type: "paragraph", content: text ? [{ type: "text", text }] : undefined });
const h = (level: number, text: string) => ({ type: "heading", attrs: { level }, content: [{ type: "text", text }] });

const parts: Record<string, unknown> = {
  header: { type: "doc", content: [{ type: "group", attrs: { padding: "small" }, content: [{ type: "siteTitle" }, { type: "navigation", attrs: { location: "primary" } }] }] },
  footer: { type: "doc", content: [p("Chân trang © ECOMCX"), { type: "copyright" }] },
};

const template = {
  type: "doc",
  content: [
    { type: "templatePart", attrs: { slug: "header", tagName: "header" } },
    h(1, "Chào mừng tới website"),
    p("Đây là đoạn văn đầu tiên."),
    { type: "bulletList", content: [{ type: "listItem", content: [p("Mục một")] }, { type: "listItem", content: [p("Mục hai")] }] },
    { type: "columns", content: [{ type: "column", content: [p("Cột trái")] }, { type: "column", content: [p("Cột phải")] }] },
    { type: "templatePart", attrs: { slug: "footer", tagName: "footer" } },
  ],
};
// Lõi không có mẫu dựng sẵn: `?patterns=1` đăng ký vài mẫu thử để kiểm giao diện thư viện mẫu / trình chèn
if (params.get("patterns") === "1") {
  const g = (title: string, category: string, ...content: object[]) => registerPattern({ name: `test/${category}-${title}`, title, category, content });
  g("Ba tính năng", "features", h(2, "Tính năng"), { type: "columns", content: [1, 2, 3].map((n) => ({ type: "column", content: [h(3, `Mục ${n}`), p("Mô tả")] })) });
  for (const n of [1, 2, 3]) g(`Gói ${n}`, "pricing", { type: "group", content: [h(3, `Gói ${n}`), p("Giá")] });
  g("Câu hỏi thường gặp", "faq", h(2, "Hỏi đáp"), { type: "details", attrs: { summary: "Câu hỏi?" }, content: [p("Trả lời")] });
}
const post = { type: "doc", content: [h(2, "Tiêu đề bài"), p("Nội dung bài viết."), p("Đoạn thứ hai.")] };
if (params.has("aiLink")) post.content[1] = {
  type: "paragraph", content: [
    { type: "text", text: "Xem " },
    { type: "text", text: "giơi thiệu", marks: [{ type: "link", attrs: { href: "/about" } }, { type: "bold" }] },
    { type: "text", text: " hôm nay." },
  ] as typeof post.content[number]["content"],
};
const cell = (t: string, header = false) => ({ type: header ? "tableHeader" : "tableCell", content: [p(t)] });
const rich = {
  type: "doc",
  content: [
    p("Mở đầu"),
    { type: "table", content: [{ type: "tableRow", content: [cell("A", true), cell("B", true)] }, { type: "tableRow", content: [cell("a1"), cell("b1")] }] },
    { type: "columns", content: [{ type: "column", attrs: { width: 50 }, content: [p("Trái")] }, { type: "column", attrs: { width: 50 }, content: [p("Phải")] }] },
    { type: "image", attrs: { src: `${location.origin}/sample.svg`, alt: "Ảnh mẫu", width: 400, height: 200 } },
    { type: "buttons", content: [{ type: "button", attrs: { text: "Nút 1", variant: "primary" } }] },
    p("Kết"),
  ],
};
// Khung template quanh trang (?frame=1): header + nội dung trang + footer
const frameTemplate = { type: "doc", content: [{ type: "templatePart", attrs: { slug: "header", tagName: "header" } }, { type: "postTitle" }, { type: "postContent" }, { type: "templatePart", attrs: { slug: "footer", tagName: "footer" } }] };

// ?serverBlock=1: khối của plugin không có `edit` (acme/fact) — website vẽ giúp qua host.renderBlock (xem e2e/w13-states)
if (params.get("serverBlock")) registerBlock(defineBlock({ name: "acme/fact", title: "Số liệu Acme", keywords: "so lieu acme fact", attributes: { n: { type: "string", default: "1" } } }));
// Khối của plugin viết cho bản 1.x (?plugin=1): defineBlock + registerBlock + panel
if (params.get("plugin")) {
  registerBlock(defineBlock({ name: "acme/notice", title: "Thông báo Acme", keywords: "thong bao acme notice", content: "blocks", attributes: { level: { type: "string", enum: ["info", "warn"], default: "info", label: "Mức" } } }), {
    variations: [{ name: "warn", title: "Cảnh báo", attrs: { level: "warn" } }],
    edit: ({ attrs, children }) => <div className={`acme-notice is-${attrs.level}`} style={{ border: "2px solid orange", padding: 8 }}><b>ACME {String(attrs.level)}</b>{children}</div>,
  });
  registerBindingSource({ name: "acme/product", label: "Sản phẩm Acme", fields: [{ value: "price", label: "Giá" }, { value: "stock", label: "Tồn kho" }], preview: async (args) => { await new Promise((r) => setTimeout(r, 20)); return args.field === "price" ? "199.000 ₫" : "12 cái"; } });
  registerBlockPanel({ id: "acme/notice-p", title: "Acme thông báo", blocks: ["acme/notice"], component: ({ attrs, setAttrs }) => <AiKey name="acmeNote"><label>ghi chú <input data-testid="acme-note" value={String(attrs.acmeNote ?? "")} onChange={(e) => setAttrs({ acmeNote: e.target.value || undefined })} /></label></AiKey> });
  registerBlockPanel({ id: "acme/seo", title: "Acme SEO", blocks: ["heading"], component: ({ attrs, setAttrs }) => <label>noindex <input type="checkbox" checked={!!attrs.acmeNoindex} onChange={(e) => setAttrs({ acmeNoindex: e.target.checked || undefined })} /></label> });
}

const saves: Array<{ kind: string; ref: unknown; content: unknown }> = [];
const queries: unknown[] = [];
const uploads: string[] = [];
const POSTS = [
  { title: "Khai trương cửa hàng", date: "30/10/2026", terms: ["tin-tuc"] },
  { title: "Bộ sưu tập mùa đông", date: "28/10/2026", terms: ["san-pham"] },
  { title: "Giảm giá cuối tuần", date: "25/10/2026", terms: ["tin-tuc"] },
  { title: "Hướng dẫn chọn size", date: "20/10/2026", terms: ["huong-dan"] },
];
function PlaygroundTitle() { const [v, setV] = useState(params.get("title") === "empty" ? "" : params.get("titleText") ?? "Mô hình lẩu băng chuyền KICHI và giải pháp thiết bị lạnh ICYMAX"); return <DocTitle value={v} onChange={setV} placeholder="Thêm tiêu đề" />; }
const DEMO_POSTS: Record<number, { title: string; date: string; author: string; excerpt: string; image: string; category: string; comments: number }> = {
  1: { title: "5 cách chọn quà sinh nhật cho bé trai", date: "12/11/2026", author: "Minh Anh", category: "Mẹo mua sắm", comments: 8, image: `${location.origin}/demo-post-1.svg`, excerpt: "Không biết chọn quà gì cho bé? Dưới đây là năm gợi ý dễ mua, an toàn và được các bé yêu thích nhất trong năm nay." },
  2: { title: "Hướng dẫn giặt đồ len không bị co", date: "03/12/2026", author: "Thanh Hà", category: "Chăm sóc quần áo", comments: 21, image: `${location.origin}/demo-post-2.svg`, excerpt: "Giặt tay hay giặt máy? Nước lạnh hay nước ấm? Bài viết giải thích từng bước để áo len luôn mềm và giữ form như mới." },
  3: { title: "Khuyến mãi cuối năm: giảm đến 40%", date: "08/12/2026", author: "Admin", category: "Tin khuyến mãi", comments: 0, image: `${location.origin}/demo-post-3.svg`, excerpt: "Từ 10 đến 25/12, toàn bộ sản phẩm giảm đến 40% và miễn phí giao hàng cho đơn từ 500.000đ." },
};
const host: EditorHost = {
  // Giả lập cửa sổ xác nhận nguồn ngoài: ghi lại lời hỏi, trả lời theo window.__allowAnswer (mặc định đồng ý) — cho test E2E
  allowSource: async (req) => { const w = window as unknown as { __allowCalls?: unknown[]; __allowAnswer?: boolean }; (w.__allowCalls ??= []).push(req); return w.__allowAnswer ?? true; },
  // ?content=1 thử như soạn bài thật (bảng chèn gọn); mặc định hiện hết để các test cũ chèn được mọi khối
  showAllBlocks: !params.get("content"),
  // ?cssUrl=a.css,b.css: CSS của theme nạp như website; ?contentWidth=…: bề rộng cột đọc theme khai
  canvasStyles: [contentCss, ...(params.get("cssUrl")?.split(",") ?? []), ...(params.get("wrapper") === "flex" ? [{ css: ".flex{display:flex}.gap-8{gap:2rem}.w-80{width:20rem}.sticky{position:sticky;top:0}.mx-auto{margin-inline:auto;max-width:80rem;padding:2rem}.flex-1{flex:1 1 0%}" }] : []), ...(params.get("wrapper") === "grid" ? [{ css: ".grid{display:grid}.gap-8{gap:2rem}.mx-auto{margin-inline:auto}@media(min-width:1024px){.lg\\:grid-cols-\\[minmax\\(0\\,1fr\\)_minmax\\(300px\\,320px\\)\\]{grid-template-columns:minmax(0,1fr) minmax(300px,320px)}}.mx-auto{max-width:80rem}" }] : []), ...(params.get("bare") ? [] : [{ css: "body { font-family: Georgia, serif; color: #222; } .ecx-site-title { font-weight: 700; } .ecx-navigation-menu { display: flex; gap: 1rem; list-style: none; padding: 0; margin: 0; } header .ecx-group { display: flex; justify-content: space-between; align-items: center; }" }]), ...(params.get("css") ? [{ css: params.get("css")! }] : [])],
  // ?contentClass=…: class của vùng soạn như website đặt (vd ecx-template), ?css=…: CSS của theme — kiểm CSS theme thắng mặc định của trình soạn
  // ?wrapper=grid: khung bao giả lập Tailwind của theme (lưới 2 cột, cột phải 320px trống trong trình soạn)
  ...(params.get("wrapper") === "grid" ? { canvasWrapper: [{ tag: "div", attrs: { class: "mx-auto" } }, { tag: "div", attrs: { class: "grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(300px,320px)]" } }, { tag: "article", attrs: { class: "prose" } }] } : {}),
  ...(params.get("wrapper") === "flex" ? { canvasWrapper: [{ tag: "div", attrs: { class: "mx-auto" } }, { tag: "div", attrs: { class: "flex gap-8" } }, { tag: "main", attrs: { class: "flex-1" } }, { tag: "article", attrs: { class: "prose" } }] } : {}),
  ...(params.get("serverBlock") ? { renderBlock: async (node: { type: string; attrs?: Record<string, unknown> }) => (node.type === "acme/fact" ? `<div class="site-fact">Số liệu ${String(node.attrs?.n ?? "")}</div>` : null) } : {}),
  ...(params.get("contentWidth") ? { contentWidth: params.get("contentWidth")! } : {}),
  // ?declared=1: contentWidth là cột chữ thật của website (theme khai) — không trừ gutter của trình soạn
  ...(params.get("declared") ? { contentWidthDeclared: true } : {}),
  ...(params.get("titleClass") ? { titleClassName: params.get("titleClass")! } : {}),
  ...(params.get("contentClass") ? { canvasContentClass: params.get("contentClass")! } : {}),
  ...(params.get("templateClass") ? { canvasTemplateClass: params.get("templateClass")! } : {}),
  // ?hide=overlay,customCss,…: nơi dùng ẩn bớt mục / ô của bảng tinh chỉnh (host.controls.hide)
  ...(params.get("hide") ? { controls: { hide: params.get("hide")!.split(",") } } : {}),
  presets: params.get("bare") ? undefined : { colors: { primary: "#1a597b", accent: "#f26251", muted: "#757575" }, gradients: { brand: "linear-gradient(135deg, #1a597b, #f26251)" }, shadows: { soft: "0 2px 8px rgb(0 0 0 / .12)" } },
  dynamic: {
    site: { title: "ECOMCX Demo", tagline: "Website mẫu" },
    menus: { primary: [{ title: "Trang chủ" }, { title: "Giới thiệu" }, { title: "Liên hệ" }] },
    // ?post=1|2|3: chọn bài mẫu để xem cùng một mẫu trang hiện ra khác nhau theo từng bài (mặc định: bài mẫu ngắn)
    post: { ...(DEMO_POSTS[Number(params.get("post"))] ?? { title: "Bài viết mẫu", date: "01/11/2026", author: "Admin", excerpt: "Tóm tắt bài viết mẫu." }), ...(params.has("postCategory") ? { category: params.get("postCategory") || undefined } : {}) },
  },
  // ?ai=1: AI giả lập — "custom" với mảng JSON thì trả mảng chữ hoa (thư viện mẫu), còn lại trả chữ hoa
  ...(params.get("ai") ? { ai: {
    // ?ai=stream: trả chữ từng mẩu chậm (onText) để thấy / kiểm tra chữ hiện dần trong bài
    async run(task: string, text: string, opts?: { signal?: AbortSignal; onText?: (text: string) => void }) {
      const wait = (ms: number) => new Promise<void>((resolve, reject) => {
        const timer = setTimeout(resolve, ms);
        opts?.signal?.addEventListener("abort", () => {
          clearTimeout(timer);
          document.documentElement.dataset.aiAborted = "true";
          reject(new DOMException("Aborted", "AbortError"));
        }, { once: true });
      });
      await wait(params.get("ai") === "slow" ? 5000 : 30);
      const answer = (() => {
        if (task === "write" && /demo-md/.test(text)) return "## Vì sao chọn chúng tôi\n\nGiao hàng **nhanh** trong 24 giờ.\n\n- Miễn phí đổi trả\n- Bảo hành 12 tháng\n\n1. Chọn sản phẩm\n2. Thanh toán";
        if (task === "write" && /demo-fail/.test(text)) throw new Error("AI chưa được bật hoặc thiếu nhà cung cấp, model, khoá API (Cài đặt › AI)");
        if (task === "fix") return text.replace("giơi", "giới");
        try {
          const value = JSON.parse(text);
          if (Array.isArray(value)) return `Đây: ${JSON.stringify(value.map((item) => `AI ${String(item).toUpperCase()}`))}`;
        } catch { /* chữ thường */ }
        return text.toUpperCase();
      })();
      if (opts?.onText && params.get("ai") === "stream") {
        const pieces = answer.match(/[\s\S]{1,12}/g) ?? [];
        for (let i = 1; i <= pieces.length; i++) { opts.onText(pieces.slice(0, i).join("")); await wait(120); }
      }
      return answer;
    },

  } } : {}),
  // ?links=1: tìm trang / bài viết của website
  ...(params.get("links") ? { async searchLinks() {
    await new Promise((r) => setTimeout(r, 60));
    return [{ title: "Giới thiệu", url: "/gioi-thieu", type: "Trang" }, { title: "Liên hệ", url: "/lien-he", type: "Trang" }, { title: "Bảng giá 2026", url: "/bang-gia", type: "Bài viết" }];
  } } : {}),
  // ?media=1: thư viện media giả lập (chọn / tải lên trả về ảnh mẫu)
  ...(params.get("media") ? { media: {
    async pick() { return [{ id: 7, url: `${location.origin}/sample.svg`, alt: "Ảnh thư viện", fileName: "sample.svg", mimeType: "image/svg+xml", width: 400, height: 200, webpUrl: `${location.origin}/sample.svg?f=webp`, sizes: { medium: { url: `${location.origin}/sample.svg?w=200`, width: 200, height: 100, webpUrl: `${location.origin}/sample.svg?w=200&f=webp` } } }]; },
    async list({ kind, search }: { kind: string; search?: string }) {
      const all = kind === "image" ? [1, 2, 3].map((i) => ({ id: 20 + i, url: `${location.origin}/sample.svg?n=${i}`, alt: `Ảnh mẫu ${i}`, fileName: `anh-${i}.svg`, mimeType: "image/svg+xml", width: 400, height: 200 }))
        : kind === "video" ? [{ id: 30, url: `${location.origin}/clip.mp4`, fileName: "clip.mp4", mimeType: "video/mp4" }] : [];
      return all.filter((m) => !search || m.fileName.includes(search));
    },
    async upload(files: File[]) { uploads.push(...files.map((f) => f.name)); return files.map((f, i) => ({ id: 100 + i, url: `${location.origin}/sample.svg`, alt: f.name.replace(/\.[^.]+$/, ""), fileName: f.name, mimeType: f.type, width: 400, height: 200 })); },
  } } : {}),
  choices(kind, args) {
    switch (kind) {
      case "menuLocation": return [{ value: "primary", label: "Menu chính" }, { value: "footer", label: "Chân trang — chưa gán menu" }];
      case "postType": return [{ value: "post", label: "Bài viết" }, { value: "page", label: "Trang" }];
      case "taxonomy": return [{ value: "category", label: "Chuyên mục" }, { value: "post_tag", label: "Thẻ" }];
      case "term": return args?.taxonomy === "category" ? [{ value: "tin-tuc", label: "Tin tức" }, { value: "san-pham", label: "Sản phẩm" }, { value: "huong-dan", label: "Hướng dẫn" }] : [{ value: "noi-bat", label: "Nổi bật" }];
      case "templatePart": return [{ value: "header", label: "Đầu trang (header)" }, { value: "footer", label: "Chân trang (footer)" }];
      default: return [];
    }
  },
  async queryPosts(q) {
    await new Promise((r) => setTimeout(r, 20));
    queries.push(q);
    let list = POSTS.filter((x) => !q.category || x.terms.includes(q.category));
    if (q.orderBy === "title") list = [...list].sort((a, b) => a.title.localeCompare(b.title, "vi") * (q.order === "asc" ? 1 : -1));
    return list.slice(0, q.perPage);
  },
  documents: {
    async load(ref) {
      await new Promise((r) => setTimeout(r, 30));
      if (ref.kind === "part" && parts[String(ref.ref)]) return { title: String(ref.ref), content: parts[String(ref.ref)] };
      // Mẫu đồng bộ thử (?doc có khối syncedPattern ref 7): một tiêu đề + một nút cho phép sửa riêng, một đoạn cố định
      if (ref.kind === "pattern" && Number(ref.ref) === 7) return { title: "Khối khuyến mãi", content: { version: 2, blocks: [{ id: "main", type: "richtext", data: { type: "doc", content: [
        { type: "heading", attrs: { level: 2, overrideKey: "tieu-de" }, content: [{ type: "text", text: "Giảm giá mùa hè" }] },
        { type: "paragraph", content: [{ type: "text", text: "Đoạn cố định của mẫu" }] },
        { type: "button", attrs: { text: "Mua ngay", href: "/mua", overrideKey: "nut" } },
      ] } }] } };
      return null;
    },
    async save(ref, _blocks, content) {
      await new Promise((r) => setTimeout(r, 30));
      if (params.get("failSave") === "part") throw new Error("Lưu phần dùng chung thất bại");
      saves.push({ kind: ref.kind, ref: ref.ref, content });
    },
  },
};

// Tài liệu lớn (đo hiệu năng): ?blocks=2000 → đoạn văn, tiêu đề, danh sách, nhóm xen kẽ
const big = Number(params.get("blocks") ?? 0);
const bigDoc = big ? { type: "doc", content: Array.from({ length: big }, (_, i) =>
  i % 50 === 0 ? h(2, `Mục ${i / 50 + 1}`)
  : i % 25 === 0 ? { type: "bulletList", content: [{ type: "listItem", content: [p(`Ý ${i}.1`)] }, { type: "listItem", content: [p(`Ý ${i}.2`)] }] }
  : i % 30 === 0 ? { type: "group", content: [p(`Nhóm ${i}`), p("Chữ trong nhóm")] }
  : p(`Đoạn ${i}: Tiếng Việt có dấu để đo tốc độ gõ và vẽ lại khi tài liệu rất dài.`)) } : null;
const doc = params.get("doc");
// ?doc=bind&post=1|2|3: mẫu trang bài viết dùng gắn dữ liệu — tiêu đề, tác giả, ngày, ảnh, tóm tắt đều lấy từ bài (đổi post= để thấy nội dung đổi)
const bnd = (field: string) => ({ source: "core/post", args: { field } });
const bindDemo = { type: "doc", content: [
  { type: "heading", attrs: { level: 1, bindings: { content: bnd("title") } }, content: [{ type: "text", text: "Tiêu đề" }] },
  { type: "paragraph", attrs: { bindings: { content: bnd("author") } }, content: [{ type: "text", text: "Tác giả" }] },
  { type: "paragraph", attrs: { bindings: { content: bnd("date") } }, content: [{ type: "text", text: "Ngày" }] },
  { type: "image", attrs: { src: "", alt: "", bindings: { src: bnd("featuredImage"), alt: bnd("title") } } },
  { type: "paragraph", attrs: { bindings: { content: bnd("excerpt") } }, content: [{ type: "text", text: "Tóm tắt" }] },
] };
// ?doc=loop: template có "Danh sách bài" (bài lấy qua host.queryPosts)
const loop = { type: "doc", content: [h(1, "Tin tức"), { type: "query", attrs: { inherit: false, perPage: 3 }, content: [{ type: "postTemplate", attrs: { layout: "list" }, content: [{ type: "postTitle", attrs: { level: 2 } }, { type: "postDate" }, p("Đọc thêm")] }, { type: "pagination" }] }] };
// Test parity: nội dung nạp từ ngoài (window.__INJECT_DOC__) để so với website
const injected = (window as unknown as { __INJECT_DOC__?: unknown }).__INJECT_DOC__;
const initial = injected ?? bigDoc ?? (params.get("empty") ? null : doc === "post" || params.get("frame") ? post : doc === "rich" ? rich : doc === "loop" ? loop : doc === "bind" ? bindDemo : template);
const store = new EditorStore({ kind: injected || doc === "post" || doc === "rich" || doc === "bind" || params.get("frame") ? "post" : "template", title: "Trang chủ", blocks: blocksFromContent(initial) });
const frame = params.get("frame") ? { content: frameTemplate, title: "Trang đơn" } : undefined;
let changes = 0;
/** Kiểm tra bất biến (test fuzz): cây hợp lệ, định danh không trùng, chữ trên màn hình khớp dữ liệu từng khối. */
function check(): string[] {
  const errors: string[] = [];
  const frame = document.querySelector<HTMLIFrameElement>("iframe[data-ecx-canvas]")?.contentDocument;
  for (const d of Object.values(store.getState().docs)) {
    if (fixTree(d.blocks) !== d.blocks) errors.push(`${d.id}: cây không hợp lệ`);
    const all = flatten(d.blocks);
    if (new Set(all.map((b) => b.id)).size !== all.length) errors.push(`${d.id}: trùng định danh`);
    for (const b of all) {
      if (!b.inline || !frame) continue;
      const el = frame.querySelector<HTMLElement>(`[data-ecx-block="${b.id}"][data-ecx-rich], [data-ecx-block="${b.id}"] > [data-ecx-rich]:not([data-ecx-field])`);
      if (!el) continue;
      if (!el.getClientRects().length || el.closest("details:not([open])")) continue; // nằm trong mục đóng (details / popup / tab ẩn): không có gì hiện trên màn hình để so
      const dom = (el.innerText ?? "").replace(/\u00a0/g, " ").replace(/\n$/, "");
      const data = inlineText(b.inline);
      if (dom !== data) errors.push(`${b.type} ${b.id}: màn hình "${dom}" ≠ dữ liệu "${data}"`);
    }
  }
  return errors;
}
(window as unknown as { __ecx: unknown }).__ecx = { content: () => contentFromBlocks(store.getState().docs.root.blocks), store, saves, queries, uploads, registerAnimation, registerIcons, check, get changes() { return changes; } };

function PreviewExample() {
  const { store, labels } = useEditor();
  const [base] = useState(() => store.doc(store.getState().rootId)!.blocks);
  const [added] = useState(() => makeBlock("paragraph", {}, [{ type: "text", text: labels.changeNew }]));
  const [proposed] = useState(() => [added, { ...base[1], inline: [{ type: "text", text: labels.changeEdit }] }, ...base.slice(2)]);
  const [marks] = useState<ChangeMarks>(() => ({ [added.id]: "new", [base[0].id]: "removed", [base[1].id]: "edit" }));
  const [decisions, setDecisions] = useState<ChangeDecisions>({});
  const [compare, setCompare] = useState<Record<string, "before" | "after">>({});
  return <ChangePreview base={base} proposed={proposed} marks={marks} decisions={decisions} compare={compare}
    onCompare={(id, value) => setCompare({ ...compare, [id]: value })}
    onDecide={(id, decision) => setDecisions({ ...decisions, [id]: decision })} />;
}

/** Test AI thao tác khối (plan 72): lộ API runAiOps / buildSection cho e2e. */
function AiProbe() {
  const { ui } = useEditor();
  (window as unknown as { __ecx: Record<string, unknown> }).__ecx.ai = {
    run: (ops: unknown[], opts?: unknown) => ui.runAiOps!(ops, opts as never),
    build: (spec: unknown, opts?: unknown) => ui.runAiBuild!(spec as never, opts as never),
    get session() { return ui.aiSession; },
    ui,
    /** Kiểm mọi ô trên trang thật (e2e/ai-rendered.spec.ts). */
    contract: async () => {
      const [c, r, a] = await Promise.all([import("../src/v2/ai/contract"), import("../src/v2/canvas/rendered"), import("../src/v2/ai/controls")]);
      return { ...c, ...r, ...a };
    },
  };
  return null;
}

/** ?notes=1: góp ý (cột góp ý thật nằm ở ứng dụng). */
function NotesProbe() {
  const [notes, setNotes] = useState<NoteMark[]>([]);
  const [active, setActive] = useState<string | null>(null);
  const places = useRef<unknown>(null);
  Object.assign((window as unknown as { __ecx: Record<string, unknown> }).__ecx, { notes: { list: notes, active, setActive, get places() { return Object.fromEntries(places.current as Map<string, unknown>); } } });
  return <NoteMarks notes={notes} active={active} onActive={setActive} onPlaces={(p) => { places.current = p; }}
    onAdd={(anchor) => { const id = `n${notes.length + 1}`; setNotes([...notes, { id, anchor }]); setActive(id); }} />;
}

createRoot(document.getElementById("root")!).render(
  <BlockEditor canvasFluid={params.has("fluid")} canvasHeader={params.has("title") ? <PlaygroundTitle /> : undefined} store={store} host={host} lang={params.get("lang") === "en" ? "en" : "vi"} dynamicBlocks frame={frame} canvasOverride={params.has("changePreview") && store.doc("root")!.blocks.length > 1 ? <PreviewExample /> : undefined}
    onChange={() => { changes++; }}
    onSave={async (content) => { await new Promise((r) => setTimeout(r, 30)); saves.push({ kind: "root", ref: null, content }); }}
    header={<><AiProbe />{params.has("notes") && <NotesProbe />}{params.get("aiChat") ? <ChatProbe noPort={params.get("aiChat") === "noport"} /> : null}<strong style={{ padding: "0 8px" }}>Trang chủ</strong></>} />,
);

import { makeBlock, type BNode } from "./model";

/**
 * Nội dung MẪU cho thẻ xem trước ở bảng chèn (như `example` trong block.json của WordPress): đủ dữ liệu để thấy khối trông ra sao.
 * Chỉ dùng để xem trước — chèn khối thật vẫn dùng create(). Ảnh mẫu là PNG nhỏ tự sinh (data URI, không gọi mạng; SVG bị chặn bởi isSafeUrl).
 */

const T = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (b: number[]) => { let c = 0xffffffff; for (const x of b) c = T[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const chunk = (type: string, data: number[]) => { const t = [...type].map((ch) => ch.charCodeAt(0)); return [...u32(data.length), ...t, ...data, ...u32(crc([...t, ...data]))]; };
const cache = new Map<string, string>();

/** PNG chéo màu a→b, 16×12 (co giãn mượt bằng object-fit nên thành nền chuyển sắc). */
export function samplePng(a: [number, number, number], b: [number, number, number], w = 16, h = 12): string {
  const key = `${a}|${b}|${w}|${h}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const raw: number[] = [];
  for (let y = 0; y < h; y++) {
    raw.push(0);
    for (let x = 0; x < w; x++) { const t = (x / (w - 1) + y / (h - 1)) / 2; for (let i = 0; i < 3; i++) raw.push(Math.round(a[i] + (b[i] - a[i]) * t)); }
  }
  // zlib: khối "stored" (không nén) + adler32
  let s1 = 1, s2 = 0;
  for (const x of raw) { s1 = (s1 + x) % 65521; s2 = (s2 + s1) % 65521; }
  const z = [0x78, 0x01, 0x01, raw.length & 255, raw.length >> 8, ~raw.length & 255, (~raw.length >> 8) & 255, ...raw, ...u32(((s2 << 16) | s1) >>> 0)];
  const bytes = [137, 80, 78, 71, 13, 10, 26, 10, ...chunk("IHDR", [...u32(w), ...u32(h), 8, 2, 0, 0, 0]), ...chunk("IDAT", z), ...chunk("IEND", [])];
  const uri = `data:image/png;base64,${btoa(String.fromCharCode(...bytes))}`;
  cache.set(key, uri);
  return uri;
}

const PALETTE: Array<[[number, number, number], [number, number, number]]> = [
  [[99, 102, 241], [236, 72, 153]], [[14, 165, 233], [34, 197, 94]], [[249, 115, 22], [234, 179, 8]], [[168, 85, 247], [59, 130, 246]], [[20, 184, 166], [132, 204, 22]], [[244, 63, 94], [251, 146, 60]],
];
const img = (i: number) => samplePng(...PALETTE[i % PALETTE.length]);
const p = (t: string, attrs: Record<string, unknown> = {}) => makeBlock("paragraph", attrs, t);
const li = (t: string) => makeBlock("listItem", {}, [p(t)]);
const soon = (days: number) => { const d = new Date(Date.now() + days * 86_400_000); const z = (n: number) => String(n).padStart(2, "0"); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}T23:59`; };

type Make = (attrs?: Record<string, unknown>) => BNode;
const WAV = "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=";

/** Ví dụ theo tên khối (vi / en). Khối không có ở đây → dùng create() (đã có dữ liệu mẫu hoặc khung chung). */
export function blockExampleMakers(lang: string): Record<string, () => BNode> {
  const vi = lang !== "en";
  const L = (v: string, e: string) => (vi ? v : e);
  const field = (kind: string, name: string, label: string, extra: Record<string, unknown> = {}) => makeBlock("formField", { kind, name, label, ...extra });
  return {
    paragraph: () => p(L("Một đoạn văn bản mẫu: bấm vào để gõ, chọn chữ để đổi kiểu, kéo để sắp xếp.", "A sample paragraph: click to type, select text to style it, drag to rearrange.")),
    heading: () => makeBlock("heading", { level: 2 }, L("Tiêu đề của trang", "A page heading")),
    bulletList: () => makeBlock("bulletList", {}, [li(L("Giao hàng nhanh", "Fast delivery")), li(L("Đổi trả trong 30 ngày", "30-day returns")), li(L("Hỗ trợ 24/7", "24/7 support"))]),
    orderedList: () => makeBlock("orderedList", {}, [li(L("Chọn sản phẩm", "Pick a product")), li(L("Điền thông tin", "Enter your details")), li(L("Thanh toán", "Pay"))]),
    blockquote: () => makeBlock("blockquote", { citation: L("Nguyễn Minh Anh", "Jane Cooper") }, [p(L("Dịch vụ rất tốt, tôi sẽ quay lại lần sau.", "Great service, I will definitely come back."))]),
    codeBlock: () => makeBlock("codeBlock", { language: "js" }, "const total = items.reduce((s, i) => s + i.price, 0);"),
    group: () => makeBlock("group", { background: "#f3f4f6", padding: "large" }, [makeBlock("heading", { level: 3 }, L("Nhóm khối", "A group")), p(L("Gom nhiều khối lại để đặt nền, viền, khoảng cách chung.", "Wrap blocks to give them a shared background, border and spacing."))]),
    columns: () => makeBlock("columns", {}, [0, 1].map((i) => makeBlock("column", {}, [makeBlock("heading", { level: 4 }, L(`Cột ${i + 1}`, `Column ${i + 1}`)), p(L("Nội dung của cột.", "Column content."))]))),
    buttons: () => makeBlock("buttons", { align: "center" }, [makeBlock("button", { text: L("Mua ngay", "Buy now"), variant: "primary" }), makeBlock("button", { text: L("Xem thêm", "Learn more"), variant: "outline" })]),
    spacer: () => makeBlock("group", {}, [p(L("Phía trên", "Above")), makeBlock("spacer", { height: "md", line: true, lineStyle: "solid", lineWeight: 1, lineWidth: 100, lineAlign: "center" }), p(L("Phía dưới", "Below"))]),
    popup: () => makeBlock("popup", { triggerText: L("Xem chi tiết", "View details"), triggerAlign: "center" }, [makeBlock("heading", { level: 3 }, L("Nội dung cửa sổ", "Popup content")), p(L("Hiện khi bấm nút.", "Shown on click."))]),
    testimonials: () => makeBlock("testimonials", { columns: 2 }, [[L("Nguyễn Minh Anh", "Jane Cooper"), L("Giao nhanh, đóng gói cẩn thận.", "Fast delivery, careful packing.")], [L("Trần Quốc Bảo", "Alex Morgan"), L("Chất lượng đúng như mô tả.", "Quality exactly as described.")]].map(([name, quote]) => makeBlock("testimonial", { name, quote, role: L("Khách hàng", "Customer"), rating: 5 }))),
    details: () => makeBlock("details", { summary: L("Chính sách đổi trả?", "What is the return policy?") }, [p(L("Đổi trả miễn phí trong 30 ngày kể từ ngày nhận hàng.", "Free returns within 30 days of delivery."))]),
    cover: () => makeBlock("cover", { src: img(0), opacity: 40, minHeight: "220px", contentAlign: "center" }, [makeBlock("heading", { level: 2, textAlign: "center", textColor: "#ffffff" }, L("Ảnh bìa nổi bật", "A striking cover"))]),
    image: () => makeBlock("image", { src: img(1), alt: "", caption: L("Chú thích ảnh", "Image caption"), size: "large", ratio: "3/2" }),
    gallery: () => makeBlock("gallery", { layout: "grid", columns: 3, imageCrop: true, images: [0, 1, 2, 3, 4, 5].map((i) => ({ src: img(i), alt: "" })) }),
    // Không gọi mạng và SVG/video data bị chặn → nguồn là PNG mẫu: khung trình phát hiện đủ nút điều khiển (đen), không phải ô tải lên trống
    video: () => makeBlock("video", { src: img(3), poster: img(3), controls: true }),
    audio: () => makeBlock("audio", { src: WAV, name: L("Bản nhạc mẫu", "Sample track") }),
    file: () => makeBlock("file", { src: "https://example.com/bao-gia.pdf", name: L("Bao-gia.pdf", "Price-list.pdf"), mime: "application/pdf", size: 245760 }),
    embed: () => makeBlock("embed", { url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" }),
    customHtml: () => makeBlock("customHtml", { html: `<div style="padding:16px;border:1px dashed #9ca3af;border-radius:8px;text-align:center">${L("HTML tuỳ chỉnh", "Custom HTML")}</div>` }),
    shortcode: () => makeBlock("shortcode", { name: "contact-form", args: { id: "1" } }),
    countdown: () => makeBlock("countdown", { target: soon(3), label: L("Khuyến mãi kết thúc sau", "Sale ends in"), layout: "block", pad: true, showDays: true, showSeconds: true }),
    progressBar: () => makeBlock("progressBar", { label: L("Mức độ hài lòng", "Satisfaction"), value: 70, showValue: true }),
    socialLinks: () => makeBlock("socialLinks", { links: [{ service: "facebook", url: "https://facebook.com" }, { service: "youtube", url: "https://youtube.com" }, { service: "zalo", url: "https://zalo.me" }], size: "medium", align: "center" }),
    tableOfContents: () => makeBlock("group", {}, [makeBlock("tableOfContents", { title: L("Mục lục", "Contents"), minLevel: 2, maxLevel: 3, showTitle: true }), makeBlock("heading", { level: 2 }, L("Giới thiệu", "Introduction")), makeBlock("heading", { level: 2 }, L("Cách dùng", "Usage")), makeBlock("heading", { level: 3 }, L("Cài đặt", "Setup"))]),
    formField: () => field("text", "name", L("Họ và tên", "Full name"), { placeholder: L("Nguyễn Văn A", "Jane Cooper") }),
    iconBox: () => makeBlock("iconBox", { icon: "star", title: L("Giao hàng nhanh", "Fast delivery"), text: L("Nhận hàng trong 24 giờ nội thành.", "Delivered within 24 hours in the city."), iconStyle: "circle", textAlign: "center", position: "top" }),
    imageOverlay: () => makeBlock("imageOverlay", { src: img(2), title: L("Bộ sưu tập mới", "New collection"), subtitle: L("Xem ngay", "Shop now"), overlayColor: "#111827", overlayOpacity: 45, ratio: "4/3", subtitleMode: "always" }),
    lottie: () => makeBlock("lottie", { src: "https://example.com/animation.lottie", poster: img(4), height: 160, label: L("Hoạt ảnh", "Animation") }),
    map: () => makeBlock("map", { address: L("Hồ Hoàn Kiếm, Hà Nội", "Hoan Kiem Lake, Hanoi"), height: 220 }),
    icon: () => makeBlock("icon", { name: "star", size: 48, stroke: 2, iconStyle: "circle", label: L("Nổi bật", "Featured") }),
    search: () => makeBlock("search", { placeholder: L("Tìm sản phẩm…", "Search products…"), buttonText: L("Tìm", "Search"), buttonStyle: "text", buttonPosition: "right" }),
  };
}

/** Khối mẫu để xem trước: có ví dụ riêng thì dùng, không thì tạo khối thường (create). */
export function exampleOf(name: string, lang: string, create: Make): BNode {
  const make = blockExampleMakers(lang)[name];
  if (make) { try { return make(); } catch { /* ví dụ hỏng → khối thường */ } }
  return create();
}

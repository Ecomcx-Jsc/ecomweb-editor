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

type Rgb = [number, number, number];
const mix = (a: Rgb, b: Rgb, t: number): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const TEAL: Rgb = [26, 89, 123], DEEP: Rgb = [15, 52, 74], MIST: Rgb = [214, 230, 239], CORAL: Rgb = [242, 98, 81], SAND: Rgb = [250, 238, 226], SKY: Rgb = [150, 196, 218], SLATE: Rgb = [226, 232, 237];

/** PNG từ hàm màu (x, y ∈ 0..1), nén kiểu "stored" — tự dựng, không gọi mạng. */
export function pngFrom(color: (x: number, y: number) => Rgb, w = 64, h = 48, key = ""): string {
  const hit = key ? cache.get(key) : undefined;
  if (hit) return hit;
  const raw: number[] = [];
  for (let y = 0; y < h; y++) {
    raw.push(0);
    for (let x = 0; x < w; x++) {
      // Lấy mẫu 3×3 mỗi điểm ảnh → mép tròn / đồi mượt, không răng cưa
      let r = 0, g = 0, b = 0;
      for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) { const c = color((x + (i + 0.5) / 3) / w, (y + (j + 0.5) / 3) / h); r += c[0]; g += c[1]; b += c[2]; }
      raw.push(Math.round(r / 9), Math.round(g / 9), Math.round(b / 9));
    }
  }
  let s1 = 1, s2 = 0;
  for (const x of raw) { s1 = (s1 + x) % 65521; s2 = (s2 + s1) % 65521; }
  const z = [0x78, 0x01, 0x01, raw.length & 255, raw.length >> 8, ~raw.length & 255, (~raw.length >> 8) & 255, ...raw, ...u32(((s2 << 16) | s1) >>> 0)];
  const bytes = [137, 80, 78, 71, 13, 10, 26, 10, ...chunk("IHDR", [...u32(w), ...u32(h), 8, 2, 0, 0, 0]), ...chunk("IDAT", z), ...chunk("IEND", [])];
  const uri = `data:image/png;base64,${btoa(String.fromCharCode(...bytes))}`;
  if (key) cache.set(key, uri);
  return uri;
}

/** PNG chéo màu a→b (giữ cho tương thích). */
export function samplePng(a: Rgb, b: Rgb, w = 16, h = 12): string { return pngFrom((x, y) => mix(a, b, (x + y) / 2), w, h, `g|${a}|${b}|${w}|${h}`); }

const disc = (x: number, y: number, cx: number, cy: number, r: number) => Math.hypot((x - cx) * 4 / 3, y - cy) < r;
/** Sáu minh hoạ trừu tượng (trời, mặt trời, đồi) theo màu thương hiệu: teal / coral / xám — hài hoà, không ảnh thật. */
const ART: Array<(x: number, y: number) => Rgb> = [
  (x, y) => { const hill = 0.68 + 0.08 * Math.sin(x * 6); if (disc(x, y, 0.72, 0.3, 0.14)) return CORAL; if (y > hill) return mix(TEAL, DEEP, (y - hill) * 3); return mix(MIST, SKY, y); },
  (x, y) => { if (disc(x, y, 0.3, 0.55, 0.3)) return TEAL; if (disc(x, y, 0.62, 0.45, 0.2)) return CORAL; return mix(SAND, SLATE, x); },
  (x, y) => { const h1 = 0.6 + 0.1 * Math.sin(x * 5 + 1), h2 = 0.78 + 0.06 * Math.sin(x * 7); if (y > h2) return DEEP; if (y > h1) return TEAL; if (disc(x, y, 0.25, 0.28, 0.12)) return SAND; return mix(CORAL, SAND, y); },
  (x, y) => { const d = (x + y) * 6; if (disc(x, y, 0.8, 0.25, 0.1)) return CORAL; return Math.floor(d) % 2 ? mix(TEAL, DEEP, y) : mix(TEAL, [38, 112, 150], x); },
  (x, y) => { if (disc(x, y, 0.4, 0.5, 0.26)) return TEAL; if (disc(x, y, 0.6, 0.5, 0.26)) return [242, 98, 81].map((v, i) => (v + SAND[i]) / 2) as Rgb; return SAND; },
  (x, y) => { const wave = 0.55 + 0.12 * Math.sin(x * 9) + 0.05 * Math.sin(x * 17); if (y > wave) return mix(TEAL, DEEP, (y - wave) * 2); if (disc(x, y, 0.2, 0.25, 0.1)) return SAND; return mix(SLATE, MIST, y); },
];
const img = (i: number) => pngFrom(ART[i % ART.length], 80, 60, `art${i % ART.length}`);
/** Logo mẫu: ô vuông bo teal + chấm coral. */
const logo = () => pngFrom((x, y) => (Math.hypot(x - 0.68, y - 0.34) < 0.13 ? CORAL : Math.abs(x - 0.5) < 0.42 && Math.abs(y - 0.5) < 0.42 ? TEAL : [255, 255, 255]), 48, 48, "logo");
const p = (t: string, attrs: Record<string, unknown> = {}) => makeBlock("paragraph", attrs, t);
const li = (t: string) => makeBlock("listItem", {}, [p(t)]);
const soon = (days: number) => { const d = new Date(Date.now() + days * 86_400_000); const z = (n: number) => String(n).padStart(2, "0"); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}T23:59`; };
const WAV = "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=";

type Make = (attrs?: Record<string, unknown>) => BNode;
const ago = (days: number, lang: string) => new Date(Date.now() - days * 86_400_000).toLocaleDateString(lang === "en" ? "en" : "vi");

/** Dữ liệu động mẫu cho khối giao diện (tên website, menu, bài…) trong thẻ xem trước: chung cho mọi loại website, không gắn site cụ thể. */
export function previewDynamic(lang: string) {
  const vi = lang !== "en";
  const L = (v: string, e: string) => (vi ? v : e);
  const post = (i: number) => ({
    title: [L("5 mẹo chọn quà tặng ý nghĩa", "5 tips for choosing a thoughtful gift"), L("Hướng dẫn chăm sóc để dùng bền hơn", "A simple care guide to make it last"), L("Câu chuyện đằng sau mỗi sản phẩm", "The story behind every product")][i % 3],
    excerpt: L("Gợi ý ngắn gọn giúp bạn chọn đúng cho từng dịp, từ sinh nhật đến ngày lễ.", "Short, practical ideas to pick the right thing for every occasion."),
    date: ago(3 + i * 5, lang), author: L("Minh Anh", "Jane Cooper"), image: img(i), terms: [L("Mẹo hay", "Tips"), L("Hướng dẫn", "Guides")], category: L("Mẹo hay", "Tips"), comments: 12 - i * 4, link: "#",
  });
  return {
    site: { title: L("Tên website của bạn", "Your site name"), tagline: L("Chia sẻ câu chuyện và sản phẩm của chúng tôi", "Sharing our stories and products"), logo: logo() },
    menus: {
      primary: [L("Trang chủ", "Home"), L("Giới thiệu", "About"), L("Dịch vụ", "Services"), L("Tin tức", "News"), L("Liên hệ", "Contact")].map((title) => ({ title, url: "#" })),
      footer: [L("Chính sách", "Policies"), L("Điều khoản", "Terms"), L("Liên hệ", "Contact")].map((title) => ({ title, url: "#" })),
    },
    post: post(0), posts: [post(0), post(1), post(2)],
    archive: { title: L("Tin tức", "News"), description: L("Những bài viết mới nhất về hoạt động và kiến thức hữu ích.", "The latest articles on what we do and what we have learned.") },
    languages: ["vi", "en"],
  };
}

/** Ví dụ theo tên khối (vi / en): mỗi khối ở cấu hình đẹp, điển hình nhất. Chung cho mọi loại website. Khối không có ở đây → dùng create(). */
export function blockExampleMakers(lang: string): Record<string, () => BNode> {
  const vi = lang !== "en";
  const L = (v: string, e: string) => (vi ? v : e);
  const field = (kind: string, name: string, label: string, extra: Record<string, unknown> = {}) => makeBlock("formField", { kind, name, label, ...extra });
  const h = (level: number, t: string, attrs: Record<string, unknown> = {}) => makeBlock("heading", { level, ...attrs }, t);
  const btn = (text: string, variant = "primary") => makeBlock("button", { text, variant });
  const person = [L("Lan Phương", "Jane Cooper"), L("Quốc Bảo", "Alex Morgan"), L("Thu Hà", "Sam Rivera")];
  const quotes = [L("Mọi thứ đúng như mô tả, giao nhanh hơn mình nghĩ. Chắc chắn sẽ ủng hộ tiếp.", "Everything was exactly as described and arrived sooner than I expected."), L("Đội ngũ tư vấn rất nhiệt tình, xử lý nhanh gọn.", "The team was friendly and sorted everything out quickly."), L("Chất lượng tốt, đóng gói cẩn thận. Rất đáng tiền.", "Great quality, carefully packed. Worth every penny.")];
  const review = (i: number, extra: Record<string, unknown> = {}) => makeBlock("testimonial", { name: person[i], quote: quotes[i], role: L("Khách hàng", "Customer"), rating: 5, ...extra });
  const feature = [[L("Giao hàng nhanh", "Fast delivery"), L("Nhận hàng trong 24 giờ ở nội thành.", "Delivered within 24 hours in the city.")], [L("Đổi trả dễ dàng", "Easy returns"), L("Đổi trả miễn phí trong 30 ngày.", "Free returns within 30 days.")], [L("Hỗ trợ tận tâm", "Caring support"), L("Phản hồi mọi câu hỏi trong ngày.", "We answer every question the same day.")]];
  const cols = (n: number, widths: number[] = []) => makeBlock("columns", { stack: false }, feature.slice(0, n).concat(n > 3 ? [[L("Bảo hành rõ ràng", "Clear warranty"), L("Bảo hành 12 tháng.", "12-month warranty.")]] : []).map(([t, d], i) => makeBlock("column", widths[i] ? { width: widths[i] } : {}, [h(4, t), p(d)])));
  const section = (attrs: Record<string, unknown>) => makeBlock("group", { align: "full", constrained: true, padding: "large", ...attrs }, [h(2, L("Chúng tôi luôn sẵn sàng hỗ trợ", "We are here to help"), { textAlign: "center" }), p(L("Liên hệ để được tư vấn miễn phí, phản hồi trong vòng 24 giờ.", "Get in touch for free advice. We reply within 24 hours."), { textAlign: "center" }), ...(attrs.textColor ? [] : [makeBlock("buttons", { align: "center" }, [btn(L("Liên hệ ngay", "Contact us"))])])]);
  const slide = (i: number, hero = false) => makeBlock("group", { background: ["primary", "#111827", "accent"][i], textColor: "#ffffff", padding: "large" }, [h(hero ? 2 : 3, [L("Bộ sưu tập mới", "New collection"), L("Ưu đãi mùa hè", "Summer offers"), L("Miễn phí vận chuyển", "Free shipping")][i], { textAlign: "center" }), p([L("Khám phá những thiết kế vừa ra mắt.", "Discover the designs that just arrived."), L("Giảm đến 30% cho đơn đầu tiên.", "Up to 30% off your first order."), L("Cho mọi đơn từ 500.000đ.", "On every order over $25.")][i], { textAlign: "center" })]);
  return {
    paragraph: () => p(L("Chúng tôi chú trọng từng chi tiết nhỏ, từ khâu chọn lựa đến lúc giao tận tay bạn. Mỗi đơn hàng đều được kiểm tra kỹ trước khi gửi đi.", "We care about every detail, from careful selection to the moment it reaches your door. Every order is checked before it ships.")),
    heading: () => h(2, L("Vì sao khách hàng tin chọn chúng tôi", "Why customers choose us")),
    bulletList: () => makeBlock("bulletList", {}, [li(L("Giao hàng nhanh toàn quốc", "Fast delivery nationwide")), li(L("Đổi trả trong 30 ngày", "30-day returns")), li(L("Hỗ trợ mỗi ngày trong tuần", "Support every day of the week"))]),
    orderedList: () => makeBlock("orderedList", {}, [li(L("Chọn sản phẩm hoặc dịch vụ", "Choose a product or service")), li(L("Điền thông tin nhận hàng", "Enter your delivery details")), li(L("Thanh toán và theo dõi đơn", "Pay and track your order"))]),
    blockquote: () => makeBlock("blockquote", { citation: person[0] }, [p(quotes[0])]),
    codeBlock: () => makeBlock("codeBlock", { language: "js" }, "const total = items.reduce(\n  (sum, item) => sum + item.price, 0\n);"),
    details: () => makeBlock("details", { summary: L("Chính sách đổi trả như thế nào?", "What is the return policy?"), open: true }, [p(L("Đổi trả miễn phí trong 30 ngày kể từ ngày nhận hàng, chỉ cần giữ nguyên tem mác.", "Free returns within 30 days of delivery, as long as the item is unused."))]),
    accordion: () => makeBlock("accordion", { startOpen: "first" }, [[L("Bao lâu thì nhận được hàng?", "How long does delivery take?"), L("Nội thành 1–2 ngày, các tỉnh khác 3–5 ngày làm việc.", "1–2 days in the city, 3–5 working days elsewhere.")], [L("Tôi có thể đổi trả không?", "Can I return an item?"), L("Có, miễn phí trong 30 ngày kể từ khi nhận.", "Yes, free of charge within 30 days of receiving it.")], [L("Có xuất hoá đơn không?", "Do you issue invoices?"), L("Có, bạn chỉ cần nhập thông tin khi đặt hàng.", "Yes, just add your details at checkout.")]].map(([q, a]) => makeBlock("details", { summary: q }, [p(a)]))),
    tabs: () => makeBlock("tabs", {}, [[L("Mô tả", "Overview"), L("Thiết kế gọn nhẹ, dễ sử dụng mỗi ngày và phù hợp với nhiều nhu cầu khác nhau.", "A light, simple design that is easy to use every day and fits many needs.")], [L("Thông số", "Specs"), L("Kích thước 20 × 15 cm, trọng lượng 350 g.", "Size 8 × 6 in, weight 12 oz.")], [L("Đánh giá", "Reviews"), L("4,9/5 từ hơn 200 khách hàng.", "4.9/5 from over 200 customers.")]].map(([title, body]) => makeBlock("tab", { title }, [p(body)]))),
    table: () => makeBlock("table", { striped: true, lines: "rows" }, [[L("Gói", "Plan"), L("Dành cho", "Best for"), L("Giá", "Price")], [L("Cơ bản", "Basic"), L("1 người", "1 person"), L("199.000đ", "$9")], [L("Tiêu chuẩn", "Standard"), L("2–4 người", "2–4 people"), L("399.000đ", "$19")], [L("Cao cấp", "Premium"), L("Không giới hạn", "Unlimited"), L("699.000đ", "$39")]].map((row, r) => makeBlock("tableRow", {}, row.map((t) => makeBlock(r === 0 ? "tableHeader" : "tableCell", {}, [p(t)]))))),
    cover: () => makeBlock("cover", { src: img(0), opacity: 35, minHeight: "240px", contentAlign: "center" }, [h(2, L("Mùa mới, cảm hứng mới", "A new season, new ideas"), { textAlign: "center", textColor: "#ffffff" }), p(L("Khám phá bộ sưu tập vừa ra mắt.", "Explore the collection that just arrived."), { textAlign: "center", textColor: "#ffffff" })]),
    image: () => makeBlock("image", { src: img(5), alt: L("Phong cảnh buổi sáng", "Morning landscape"), caption: L("Không gian yên tĩnh vào buổi sáng", "A quiet corner in the morning"), size: "large", ratio: "3/2" }),
    gallery: () => makeBlock("gallery", { layout: "grid", columns: 3, imageCrop: true, images: [0, 1, 2, 3, 4, 5].map((i) => ({ src: img(i), alt: "" })) }),
    video: () => makeBlock("video", { src: img(3), poster: img(3), controls: true }),
    audio: () => makeBlock("audio", { src: WAV, name: L("Podcast: Câu chuyện thương hiệu", "Podcast: Our brand story") }),
    file: () => makeBlock("file", { src: "https://example.com/brochure.pdf", name: L("Brochure-gioi-thieu.pdf", "Company-brochure.pdf"), mime: "application/pdf", size: 1_245_760 }),
    embed: () => makeBlock("embed", { url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" }),
    group: () => makeBlock("group", { background: "#eef3f6", padding: "large" }, [h(3, L("Ưu đãi thành viên", "Member offers")), p(L("Đăng ký tài khoản để nhận mã giảm giá và thông tin mới nhất.", "Create an account to get discount codes and the latest news.")), makeBlock("buttons", {}, [btn(L("Đăng ký ngay", "Sign up"))])]),
    "group/section": () => section({}),
    "group/section-light": () => section({ style: { color: { background: "muted/10" } } }),
    "group/section-brand": () => section({ background: "primary", textColor: "#ffffff" }),
    "group/section-dark": () => section({ background: "#111827", textColor: "#ffffff" }),
    columns: () => cols(3),
    "columns/50-50": () => cols(2),
    "columns/33-33-33": () => cols(3),
    "columns/33-66": () => cols(2, [33, 67]),
    "columns/66-33": () => cols(2, [67, 33]),
    "columns/25x4": () => cols(4),
    buttons: () => makeBlock("buttons", { align: "center" }, [btn(L("Mua ngay", "Buy now")), btn(L("Xem thêm", "Learn more"), "outline")]),
    spacer: () => makeBlock("group", {}, [p(L("Phần giới thiệu", "Introduction")), makeBlock("spacer", { height: "md", line: true, lineStyle: "solid", lineWeight: 1, lineWidth: 100, lineAlign: "center" }), p(L("Phần chi tiết", "Details"))]),
    popup: () => makeBlock("popup", { triggerText: L("Xem chi tiết", "View details"), triggerAlign: "center" }, [h(3, L("Thông tin chi tiết", "More details")), p(L("Nội dung này chỉ hiện khi khách bấm vào nút.", "This content only shows when the visitor clicks the button."))]),
    testimonials: () => makeBlock("testimonials", { columns: 2, columnsTablet: 2, columnsMobile: 2 }, [0, 1].map((i) => review(i))),
    "testimonials/slider": () => makeBlock("testimonials", { layout: "carousel", columns: 1 }, [0, 1, 2].map((i) => review(i))),
    carousel: () => makeBlock("carousel", { slidesPerView: 1 }, [0, 1, 2].map((i) => slide(i))),
    "carousel/hero": () => makeBlock("carousel", { slidesPerView: 1, effect: "fade", heightMode: "min", minHeight: "12rem", arrowStyle: "light", dotStyle: "light" }, [0, 1, 2].map((i) => slide(i, true))),
    testimonial: () => review(0, { quoteMark: true }),
    shortcode: () => makeBlock("shortcode", { name: "contact-form", args: { id: "1" } }),
    countdown: () => makeBlock("countdown", { target: soon(9), label: L("Khuyến mãi kết thúc sau", "Sale ends in"), layout: "block", pad: true, showDays: true, showSeconds: true }),
    customHtml: () => makeBlock("customHtml", { html: `<div style="padding:20px;border-radius:12px;background:#e8f0f5;color:#0f1e29;font:600 16px/1.5 system-ui;text-align:center">${L("Miễn phí vận chuyển cho đơn từ 500.000đ", "Free shipping on orders over $25")}</div>` }),
    progressBar: () => makeBlock("group", {}, [[L("Chất lượng sản phẩm", "Product quality"), 95], [L("Giao hàng đúng hẹn", "On-time delivery"), 88], [L("Hỗ trợ khách hàng", "Customer support"), 80]].map(([label, value]) => makeBlock("progressBar", { label, value, showValue: true }))),
    socialLinks: () => makeBlock("socialLinks", { links: [{ service: "facebook", url: "https://facebook.com" }, { service: "youtube", url: "https://youtube.com" }, { service: "zalo", url: "https://zalo.me" }, { service: "instagram", url: "https://instagram.com" }], size: "medium", align: "center" }),
    tableOfContents: () => makeBlock("group", {}, [makeBlock("tableOfContents", { title: L("Nội dung chính", "In this article"), minLevel: 2, maxLevel: 3, showTitle: true }), h(2, L("Giới thiệu", "Introduction")), h(2, L("Cách thực hiện", "How it works")), h(3, L("Chuẩn bị", "Preparation")), h(2, L("Kết luận", "Conclusion"))]),
    form: () => makeBlock("form", { formId: "mau" }, [field("text", "name", L("Họ và tên", "Full name"), { required: true, width: "half", placeholder: person[0] }), field("tel", "phone", L("Số điện thoại", "Phone"), { required: true, width: "half", placeholder: "0901 234 567" }), field("email", "email", "Email", { placeholder: "ban@example.com" }), field("textarea", "message", L("Nội dung", "Message"), { placeholder: L("Bạn cần hỗ trợ điều gì?", "How can we help?") })]),
    formField: () => field("text", "name", L("Họ và tên", "Full name"), { placeholder: person[0] }),
    iconBox: () => makeBlock("iconBox", { icon: "truck", title: feature[0][0], text: feature[0][1], iconStyle: "circle", textAlign: "center", position: "top" }),
    imageOverlay: () => makeBlock("imageOverlay", { src: img(2), title: L("Bộ sưu tập mới", "New collection"), subtitle: L("Xem ngay", "Shop now"), overlayColor: "#0f344a", overlayOpacity: 45, ratio: "4/3", subtitleMode: "always" }),
    iconList: () => makeBlock("iconList", { items: [L("Giao hàng nhanh toàn quốc", "Fast delivery nationwide"), L("Đổi trả trong 30 ngày", "30-day returns"), L("Hàng chính hãng 100%", "100% genuine"), L("Hỗ trợ mỗi ngày trong tuần", "Support every day")].map((text) => ({ text })) }),
    counter: () => makeBlock("counter", { end: 850, suffix: "+", title: L("Khách hàng tin dùng", "Happy customers"), textAlign: "center" }),
    map: () => makeBlock("map", { address: L("Hồ Hoàn Kiếm, Hà Nội", "Hoan Kiem Lake, Hanoi"), height: 220 }),
    lottie: () => makeBlock("lottie", { src: "https://example.com/animation.lottie", poster: img(4), height: 160, label: L("Hoạt ảnh", "Animation") }),
    icon: () => makeBlock("icon", { name: "star", size: 48, stroke: 2, iconStyle: "circle", align: "center" }),
    search: () => makeBlock("search", { placeholder: L("Tìm kiếm…", "Search…"), buttonText: L("Tìm", "Search"), buttonStyle: "text", buttonPosition: "right" }),
    // Khối giao diện: dữ liệu mẫu lấy từ previewDynamic (tên website, menu, bài…)
    siteTitle: () => makeBlock("siteTitle", {}),
    siteLogo: () => makeBlock("siteLogo", { width: 72 }),
    siteTagline: () => makeBlock("siteTagline", {}),
    navigation: () => makeBlock("navigation", { location: "primary", overlayMenu: "never" }),
    languageSwitcher: () => makeBlock("languageSwitcher", {}),
    copyright: () => makeBlock("copyright", {}),
    postTitle: () => makeBlock("postTitle", {}),
    postExcerpt: () => makeBlock("postExcerpt", {}),
    featuredImage: () => makeBlock("featuredImage", {}),
    postDate: () => makeBlock("postDate", {}),
    postAuthor: () => makeBlock("postAuthor", {}),
    postTerms: () => makeBlock("postTerms", {}),
    breadcrumbs: () => makeBlock("breadcrumbs", {}),
    queryTitle: () => makeBlock("queryTitle", {}),
    termDescription: () => makeBlock("termDescription", {}),
    commentsCount: () => makeBlock("commentsCount", {}),
    postContent: () => makeBlock("postContent", {}),
    comments: () => makeBlock("comments", {}),
    readMore: () => makeBlock("readMore", {}),
    avatar: () => makeBlock("avatar", { size: 64 }),
    queryTotal: () => makeBlock("queryTotal", {}),
    termList: () => makeBlock("termList", { showCount: true }),
    loginout: () => makeBlock("loginout", {}),
    pageList: () => makeBlock("pageList", {}),
    archives: () => makeBlock("archives", { showCount: true }),
    postNavigation: () => makeBlock("postNavigation", { showTitle: true }),
    pagination: () => makeBlock("pagination", { type: "both" }),
    queryFilter: () => makeBlock("queryFilter", { termStyle: "chips" }),
    queryEmpty: () => makeBlock("queryEmpty", {}, [p(L("Chưa có bài viết nào phù hợp.", "No matching posts yet."))]),
    templatePart: () => makeBlock("templatePart", {}),
  };
}

/** Khối mẫu để xem trước: có ví dụ riêng thì dùng, không thì tạo khối thường (create). */
export function exampleOf(name: string, lang: string, create: Make): BNode {
  const make = blockExampleMakers(lang)[name];
  if (make) { try { return make(); } catch { /* ví dụ hỏng → khối thường */ } }
  return create();
}

/** Khối mẫu của biến thể không có ví dụ riêng: điền chữ vào các đoạn trống (hàng ngang / xếp dọc / lưới…) để không hiện ô giữ chỗ. */
export function fillEmpty(node: BNode, lang: string): BNode {
  const vi = lang !== "en";
  const texts = vi ? ["Giao hàng nhanh trong 24 giờ", "Đổi trả miễn phí 30 ngày", "Hỗ trợ tận tâm mỗi ngày"] : ["Delivered within 24 hours", "Free returns for 30 days", "Friendly support every day"];
  let i = 0;
  const walk = (n: BNode): BNode => {
    if (n.type === "paragraph" && !n.inline?.length) return p(texts[i++ % texts.length]);
    return n.content ? { ...n, content: n.content.map(walk) } : n;
  };
  return walk(node);
}

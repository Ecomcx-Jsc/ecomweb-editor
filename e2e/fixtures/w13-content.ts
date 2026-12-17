/**
 * Nội dung đầy đủ cho Đợt 13: mọi khối lõi + khối bố cục (nhóm biến thể, cột, tabs, accordion, slider, popup…), lồng 3 cấp,
 * ảnh trái/phải/rộng/toàn, bảng, mã, nhúng, nút, khối rỗng. Mỗi khối cấp cao có className `w13-<key>` để so editor ↔ frontend.
 */
const IMG = `http://localhost:${process.env.PG_PORT ?? 5199}/sample.svg`;
const T = (text: string, marks?: unknown[]) => ({ type: "text", text, ...(marks ? { marks } : {}) });
const P = (cls: string, text: string) => ({ type: "paragraph", attrs: { className: cls }, content: text ? [T(text)] : [] });
const LI = (cls: string, s: string, kids?: unknown[]) => ({ type: "listItem", attrs: cls ? { className: cls } : {}, content: [{ type: "paragraph", content: [T(s)] }, ...(kids ?? [])] });
const card = (cls: string, n: number) => ({ type: "group", attrs: { className: `card ${cls}` }, content: [P("", `Thẻ số ${n}: nội dung thẻ.`)] });
const cell = (s: string, header = false) => ({ type: header ? "tableHeader" : "tableCell", content: [{ type: "paragraph", content: [T(s)] }] });

export const FULL_DOC = { type: "doc", content: [
  // chữ
  { type: "paragraph", attrs: { className: "w13-p" }, content: [T("Đoạn mở đầu có "), T("đậm", [{ type: "bold" }]), T(", "), T("nghiêng", [{ type: "italic" }]), T(" và "), T("liên kết", [{ type: "link", attrs: { href: "https://example.com" } }]), T(" để thử kiểu chữ.")] },
  { type: "heading", attrs: { level: 2, className: "w13-h2" }, content: [T("Tiêu đề cấp hai")] },
  { type: "heading", attrs: { level: 3, className: "w13-h3" }, content: [T("Tiêu đề cấp ba")] },
  { type: "heading", attrs: { level: 4, className: "w13-h4" }, content: [T("Tiêu đề cấp bốn")] },
  { type: "bulletList", attrs: { className: "w13-ul" }, content: [LI("w13-li1", "Mục thứ nhất"), LI("", "Mục thứ hai"), LI("w13-li3", "Mục thứ ba", [{ type: "bulletList", content: [LI("", "Mục con 1"), LI("", "Mục con 2")] }])] },
  { type: "orderedList", attrs: { className: "w13-ol" }, content: [LI("", "Bước một"), LI("w13-ol2", "Bước hai")] },
  { type: "blockquote", attrs: { className: "w13-quote" }, content: [{ type: "paragraph", content: [T("Một câu trích dẫn đáng nhớ.")] }] },
  { type: "codeBlock", attrs: { className: "w13-pre", language: "js" }, content: [T("const a = 1;\nconsole.log(a);")] },
  { type: "table", attrs: { className: "w13-table" }, content: [
    { type: "tableRow", content: [cell("Cột A", true), cell("Cột B", true)] },
    { type: "tableRow", content: [cell("a1"), cell("b1")] },
    { type: "tableRow", content: [cell("a2"), cell("b2")] } ] },
  // ảnh
  { type: "image", attrs: { className: "w13-img", src: IMG, alt: "Ảnh thường", width: 400, height: 200 } },
  { type: "image", attrs: { className: "w13-img-left", src: IMG, alt: "Ảnh trái", align: "left" } },
  { type: "image", attrs: { className: "w13-img-right", src: IMG, alt: "Ảnh phải", align: "right" } },
  { type: "image", attrs: { className: "w13-img-wide", src: IMG, alt: "Ảnh rộng", align: "wide" } },
  { type: "image", attrs: { className: "w13-img-full", src: IMG, alt: "Ảnh toàn bề rộng", align: "full" } },
  { type: "gallery", attrs: { className: "w13-gallery", layout: "grid", columns: 3, images: [{ src: IMG, alt: "g1" }, { src: IMG, alt: "g2" }, { src: IMG, alt: "g3" }] } },
  // nút + khoảng cách + nhúng + html
  { type: "buttons", attrs: { className: "w13-buttons" }, content: [{ type: "button", attrs: { text: "Nút chính", url: "https://example.com", variant: "primary" } }, { type: "button", attrs: { text: "Nút phụ", url: "https://example.com", variant: "outline" } }] },
  { type: "spacer", attrs: { className: "w13-spacer", height: "md" } },
  { type: "embed", attrs: { className: "w13-embed", url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", caption: "Video nhúng" }, content: [] },
  { type: "customHtml", attrs: { className: "w13-html", html: "<div class=\"w13-ch\">HTML tuỳ chỉnh</div>" } },
  // nhóm: 5 biến thể + section
  { type: "group", attrs: { className: "w13-g-stack", style: { layout: { type: "stack" }, gap: { base: "sm" }, padding: { all: "sm" }, color: { background: "#f3f4f6" } } }, content: [{ type: "paragraph", content: [T("Nhóm xếp dọc 1")] }, { type: "paragraph", content: [T("Nhóm xếp dọc 2")] }] },
  { type: "group", attrs: { className: "w13-g-row", style: { layout: { type: "flex", direction: { base: "row" } }, gap: { base: "md" } } }, content: [{ type: "group", attrs: { className: "w13-g-rowcell" }, content: [{ type: "paragraph", content: [T("Ô trái")] }] }, { type: "group", attrs: { className: "w13-g-rowcell" }, content: [{ type: "paragraph", content: [T("Ô phải")] }] }] },
  { type: "group", attrs: { align: "wide", className: "w13-g-grid", style: { layout: { type: "grid", columns: { base: 3, tablet: 3, mobile: 1 } }, gap: { base: "md" } } }, content: [card("w13-card1", 1), card("w13-card2", 2), card("w13-card3", 3)] },
  { type: "group", attrs: { align: "full", constrained: true, className: "w13-g-section", style: { padding: { all: "large" }, color: { background: "#eef2ff" } } }, content: [{ type: "heading", attrs: { level: 2, textAlign: "center" }, content: [T("Section nền màu")] }, { type: "paragraph", attrs: { textAlign: "center" }, content: [T("Chữ trong section.")] }] },
  { type: "cover", attrs: { className: "w13-cover", src: IMG, alt: "Ảnh bìa", opacity: 50, minHeight: "280px", contentAlign: "center" }, content: [{ type: "heading", attrs: { level: 2, textAlign: "center" }, content: [T("Tiêu đề trên ảnh bìa")] }] },
  // cột: 5 biến thể
  { type: "columns", attrs: { className: "w13-cols50" }, content: [{ type: "column", attrs: { className: "w13-col", width: 50 }, content: [{ type: "paragraph", content: [T("Cột 50 trái")] }] }, { type: "column", attrs: { className: "w13-col", width: 50 }, content: [{ type: "paragraph", content: [T("Cột 50 phải")] }] }] },
  { type: "columns", attrs: { className: "w13-cols3070" }, content: [{ type: "column", attrs: { className: "w13-col", width: 30 }, content: [{ type: "paragraph", content: [T("Cột 30")] }] }, { type: "column", attrs: { className: "w13-col", width: 70 }, content: [{ type: "paragraph", content: [T("Cột 70")] }] }] },
  { type: "columns", attrs: { className: "w13-cols3" }, content: [1, 2, 3].map((n) => ({ type: "column", attrs: { className: "w13-col" }, content: [{ type: "paragraph", content: [T(`Cột ba ${n}`)] }] })) },
  { type: "columns", attrs: { className: "w13-cols4" }, content: [1, 2, 3, 4].map((n) => ({ type: "column", attrs: { className: "w13-col" }, content: [{ type: "paragraph", content: [T(`Cột bốn ${n}`)] }] })) },
  { type: "columns", attrs: { className: "w13-cols5" }, content: [1, 2, 3, 4, 5].map((n) => ({ type: "column", attrs: { className: "w13-col" }, content: [{ type: "paragraph", content: [T(`Cột năm ${n}`)] }] })) },
  // lồng 3 cấp
  { type: "group", attrs: { className: "w13-n1", style: { padding: { all: "sm" }, color: { background: "#fafafa" } } }, content: [
    { type: "group", attrs: { className: "w13-n2", style: { layout: { type: "flex", direction: { base: "row" } }, gap: { base: "sm" } } }, content: [
      { type: "group", attrs: { className: "w13-n3" }, content: [{ type: "paragraph", attrs: { className: "w13-n3-p" }, content: [T("Chữ ở cấp 3")] }] },
      { type: "group", attrs: { className: "w13-n3b" }, content: [{ type: "paragraph", content: [T("Ô cấp 3 thứ hai")] }] } ] } ] },
  // tabs / accordion / slider / popup / details
  { type: "tabs", attrs: { className: "w13-tabs" }, content: [
    { type: "tab", attrs: { title: "Tab một" }, content: [{ type: "paragraph", content: [T("Nội dung tab một.")] }] },
    { type: "tab", attrs: { title: "Tab hai" }, content: [{ type: "paragraph", content: [T("Nội dung tab hai.")] }] } ] },
  { type: "accordion", attrs: { className: "w13-accordion" }, content: [
    { type: "details", attrs: { summary: "Câu hỏi một" }, content: [{ type: "paragraph", content: [T("Trả lời một.")] }] },
    { type: "details", attrs: { summary: "Câu hỏi hai" }, content: [{ type: "paragraph", content: [T("Trả lời hai.")] }] } ] },
  { type: "carousel", attrs: { className: "w13-carousel", slidesPerView: 1 }, content: [
    { type: "group", attrs: { className: "w13-slide", style: { padding: { all: "md" }, color: { background: "#f1f5f9" } } }, content: [{ type: "heading", attrs: { level: 3 }, content: [T("Slide một")] }, { type: "paragraph", content: [T("Chữ slide một.")] }] },
    { type: "group", attrs: { className: "w13-slide", style: { padding: { all: "md" }, color: { background: "#e0e7ff" } } }, content: [{ type: "heading", attrs: { level: 3 }, content: [T("Slide hai")] }, { type: "paragraph", content: [T("Chữ slide hai.")] }] } ] },
  { type: "popup", attrs: { className: "w13-popup", triggerText: "Mở hộp thoại", label: "Hộp thoại thử" }, content: [{ type: "heading", attrs: { level: 3 }, content: [T("Tiêu đề hộp thoại")] }, { type: "paragraph", content: [T("Chữ trong hộp thoại.")] }] },
  { type: "details", attrs: { className: "w13-details", summary: "Chi tiết đơn" }, content: [{ type: "paragraph", content: [T("Chữ chi tiết.")] }] },
  // widget
  { type: "iconBox", attrs: { className: "w13-iconbox", icon: "star", title: "Hộp biểu tượng", text: "Mô tả ngắn." } },
  { type: "iconList", attrs: { className: "w13-iconlist", icon: "check", items: [{ text: "Ý một" }, { text: "Ý hai" }, { text: "Ý ba" }] } },
  { type: "imageBox", attrs: { className: "w13-imagebox", src: IMG, title: "Hộp ảnh", text: "Mô tả hộp ảnh." } },
  { type: "progressBar", attrs: { className: "w13-progress", label: "Mức độ", value: 60 } },
  { type: "counter", attrs: { className: "w13-counter", end: 1200, suffix: "+", title: "Khách hàng", textAlign: "center" } },
  { type: "testimonial", attrs: { className: "w13-testimonial", quote: "Chất lượng tốt.", name: "Chị Lan", role: "Khách hàng", rating: 5 } },
  { type: "testimonials", attrs: { className: "w13-testimonials", columns: 3 }, content: [{ type: "testimonial", attrs: { quote: "Rất hài lòng.", name: "Anh Minh", role: "Khách", rating: 5 } }, { type: "testimonial", attrs: { quote: "Giao hàng nhanh.", name: "Chị Hoa", role: "Khách", rating: 4 } }, { type: "testimonial", attrs: { quote: "Sẽ quay lại.", name: "Anh Tuấn", role: "Khách", rating: 5 } }] },
  { type: "socialLinks", attrs: { className: "w13-social", links: [{ service: "facebook", url: "https://facebook.com/x" }, { service: "youtube", url: "https://youtube.com/x" }], size: "medium" } },
  { type: "tableOfContents", attrs: { className: "w13-toc", title: "Mục lục", minLevel: 2, maxLevel: 3 } },
  // khối rỗng + đoạn kết
  { type: "paragraph", attrs: { className: "w13-empty" } },
  P("w13-last", "Đoạn kết của bài viết."),
] };

export const FULL_KEYS = ["p", "h2", "h3", "h4", "ul", "ol", "quote", "pre", "table", "img", "img-left", "img-right", "img-wide", "img-full", "gallery", "buttons", "spacer", "embed", "html",
  "g-stack", "g-row", "g-grid", "g-section", "cover", "cols50", "cols3070", "cols3", "cols4", "cols5", "n1", "tabs", "accordion", "carousel", "popup", "details",
  "iconbox", "iconlist", "imagebox", "progress", "counter", "testimonial", "testimonials", "social", "toc", "empty", "last"];

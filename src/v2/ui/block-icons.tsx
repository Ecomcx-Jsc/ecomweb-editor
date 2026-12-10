import type { ComponentType } from "react";

/**
 * Bộ icon 2 lớp của khối lõi (tự vẽ, lưới 24px): lớp nền nhạt (0) + lớp đặc màu thương hiệu (1) + chi tiết trắng (2).
 * Màu lấy từ biến CSS `--ecx-ico-a` / `--ecx-ico-b` (editor.css) → cùng một bộ hợp sáng / tối, đang chọn / không.
 */
type Shape = ["r", number, number, number, number, number?, Layer?] | ["c", number, number, number, Layer?] | ["p", string, Layer?] | ["s", string, Layer?];
type Layer = 0 | 1 | 2;
const FILL = ["var(--ecx-ico-b)", "var(--ecx-ico-a)", "var(--ecx-ico-w, #fff)"];

/** `anim`: số thứ tự hình → tên chuyển động (class `ecx-ia-<tên>`, chạy khi rê chuột lên ô khối trong bảng chèn — xem editor.css). */
function draw(shapes: Shape[], anim?: Record<number, string>): ComponentType<{ className?: string }> {
  const Icon = ({ className }: { className?: string }) => (
    <svg className={className ? `${className} ecx-duo` : "ecx-duo"} viewBox="0 0 24 24" width={24} height={24} aria-hidden="true" focusable="false">
      {shapes.map((s, i) => {
        const a = anim?.[i] ? `ecx-ia ecx-ia-${anim[i]}` : undefined;
        if (s[0] === "r") return <rect key={i} className={a} x={s[1]} y={s[2]} width={s[3]} height={s[4]} rx={s[5] ?? 0} fill={FILL[s[6] ?? 1]} />;
        if (s[0] === "c") return <circle key={i} className={a} cx={s[1]} cy={s[2]} r={s[3]} fill={FILL[s[4] ?? 1]} />;
        if (s[0] === "s") return <path key={i} className={a} d={s[1]} fill="none" stroke={FILL[s[2] ?? 1]} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" />;
        return <path key={i} className={a} d={s[1]} fill={FILL[s[2] ?? 1]} />;
      })}
    </svg>
  );
  return Icon;
}

// Mảnh dùng lại
const lines = (x: number, y: number, w: number[], gap = 4, h = 2): Shape[] => w.map((wi, i) => ["r", x, y + i * gap, wi, h, h / 2, 1] as Shape);
const frame = (layer: Layer = 0): Shape => ["r", 2, 3, 20, 18, 3, layer];
const photo: Shape[] = [["r", 2, 4, 20, 16, 3, 0], ["c", 8, 9, 2], ["p", "M3 18l6-6 3.5 3.5L16 11l5 6v1.5A1.5 1.5 0 0 1 19.5 20h-15A1.5 1.5 0 0 1 3 18.5z"]];
const H = "M7 6h2.6v4.7h4.8V6H17v12h-2.6v-5h-4.8v5H7z";
const quote = "M6 8h4v4c0 2.3-1.3 3.7-3.5 4l-.5-1.6c1-.4 1.5-1.1 1.5-2.4H6zm8 0h4v4c0 2.3-1.3 3.7-3.5 4l-.5-1.6c1-.4 1.5-1.1 1.5-2.4H14z";
const star = "M12 3.5l2.6 5.3 5.8.8-4.2 4.1 1 5.8L12 16.8l-5.2 2.7 1-5.8-4.2-4.1 5.8-.8z";
const pin = "M12 2a6.5 6.5 0 0 1 6.5 6.5c0 4.6-6.5 12.5-6.5 12.5S5.5 13.1 5.5 8.5A6.5 6.5 0 0 1 12 2z";
const play = "M10 8.5l6 3.5-6 3.5z";

const I = {
  // Chữ
  paragraph: draw([["r", 2, 2, 20, 20, 4, 0], ["p", "M10 5h7v2h-2v12h-2V7h-1v12H10v-6.2A3.9 3.9 0 0 1 10 5z"]]),
  heading: draw([["r", 2, 2, 20, 20, 4, 0], ["p", H]]),
  bulletList: draw([["c", 5, 6, 2], ["c", 5, 12, 2], ["c", 5, 18, 2], ["r", 9, 5, 13, 2.2, 1.1, 0], ["r", 9, 11, 13, 2.2, 1.1, 0], ["r", 9, 17, 10, 2.2, 1.1, 0]]),
  orderedList: draw([["p", "M4 4h2v5H4.5V5.5H4zM3.5 13.5c0-1 .8-1.6 1.7-1.6s1.6.6 1.6 1.4c0 .9-.7 1.4-1.6 2.2h1.7V17H3.5v-1c1.6-1.3 2-1.8 2-2.3 0-.3-.2-.5-.4-.5s-.4.2-.4.5z"], ["r", 9, 5, 13, 2.2, 1.1, 0], ["r", 9, 11, 13, 2.2, 1.1, 0], ["r", 9, 17, 10, 2.2, 1.1, 0]]),
  blockquote: draw([["r", 2, 3, 20, 18, 3, 0], ["p", quote]]),
  codeBlock: draw([frame(), ["p", "M9.5 8.5L6 12l3.5 3.5 1.2-1.2L8.4 12l2.3-2.3zm5 0l-1.2 1.2 2.3 2.3-2.3 2.3 1.2 1.2L18 12z"]]),
  customHtml: draw([frame(), ["p", "M8 8.5L4.5 12 8 15.5l1.2-1.2L6.9 12l2.3-2.3zm8 0l-1.2 1.2 2.3 2.3-2.3 2.3 1.2 1.2L19.5 12zM13.2 7l-3.6 10h1.7L14.9 7z"]]),
  testimonials: draw([["r", 1.5, 4, 6.5, 16, 2, 0], ["r", 8.75, 4, 6.5, 16, 2, 0], ["r", 16, 4, 6.5, 16, 2, 0], ["r", 3, 14, 3.5, 1.4, .7], ["r", 10.25, 14, 3.5, 1.4, .7], ["r", 17.5, 14, 3.5, 1.4, .7]], { 1: "rise", 4: "rise" }),
  popup: draw([["r", 2, 3, 20, 18, 2.5, 0], ["r", 6, 7, 12, 8, 1.5], ["r", 8, 17, 8, 2, 1]], { 1: "pop", 2: "pop" }),
  details: draw([["r", 2, 3, 20, 6, 2], ["s", "M17 5l1.5 1.5L20 5", 2], ["r", 2, 11, 20, 10, 2, 0], ...lines(5, 14, [12, 8])]),
  accordion: draw([["r", 2, 2, 20, 6, 2], ["s", "M16.5 4.3l1.5 1.5 1.5-1.5", 2], ["r", 2, 9.5, 20, 5.5, 2, 0], ["r", 2, 16.5, 20, 5.5, 2, 0]], { 1: "flip", 2: "open", 3: "drop" }),
  tabs: draw([["r", 2, 8, 20, 13, 2.5, 0], ["p", "M2 6.5A2.5 2.5 0 0 1 4.5 4H10l1.5 4H2z"], ["r", 12, 4, 6, 3.5, 1.2, 0], ...lines(5, 12, [10, 7])], { 1: "tab-off", 2: "tab-on", 3: "swap", 4: "swap" }),
  tab: draw([["p", "M2 6.5A2.5 2.5 0 0 1 4.5 4H10l1.5 4H2z"], ["r", 2, 8, 20, 13, 2.5, 0], ...lines(5, 12, [10, 7])]),
  // Media
  image: draw(photo),
  gallery: draw([["r", 2, 2, 9, 12, 2, 0], ["r", 13, 2, 9, 7, 2], ["r", 2, 16, 9, 6, 2], ["r", 13, 11, 9, 11, 2, 0]], { 0: "pulse1", 1: "pulse2", 2: "pulse3", 3: "pulse2" }),
  cover: draw([["r", 2, 3, 20, 18, 3], ["r", 6, 10, 12, 2.2, 1.1, 2], ["r", 8, 14, 8, 1.8, .9, 2]], { 1: "rise", 2: "rise2" }),
  video: draw([["r", 2, 4, 20, 16, 3, 0], ["c", 12, 12, 5], ["p", play, 2]]),
  audio: draw([["r", 2, 2, 20, 20, 4, 0], ["p", "M15 5v8.2A2.8 2.8 0 1 1 13 10.6V7l-4 1v7.2A2.8 2.8 0 1 1 7 12.6V6.5z"]]),
  file: draw([["p", "M6 2h8l5 5v13a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2z", 0], ["p", "M14 2l5 5h-3a2 2 0 0 1-2-2z"], ...lines(7, 12, [10, 7])]),
  embed: draw([["r", 2, 3, 20, 18, 3, 0], ["p", "M10.6 13.4a3 3 0 0 0 4.2 0l2.5-2.5a3 3 0 1 0-4.2-4.2l-.8.8 1.2 1.2.8-.8a1.3 1.3 0 0 1 1.8 1.8l-2.5 2.5a1.3 1.3 0 0 1-1.8 0zM13.4 10.6a3 3 0 0 0-4.2 0l-2.5 2.5a3 3 0 1 0 4.2 4.2l.8-.8-1.2-1.2-.8.8a1.3 1.3 0 0 1-1.8-1.8l2.5-2.5a1.3 1.3 0 0 1 1.8 0z"]]),
  // Bố cục
  group: draw([["r", 2, 3, 20, 18, 3, 0], ["r", 5, 6, 14, 12, 2]]),
  row: draw([["r", 2, 5, 20, 14, 3, 0], ["r", 4, 8, 4.5, 8, 1.2], ["r", 9.75, 8, 4.5, 8, 1.2], ["r", 15.5, 8, 4.5, 8, 1.2]]),
  stack: draw([["r", 4, 2, 16, 20, 3, 0], ["r", 6.5, 5, 11, 4, 1.2], ["r", 6.5, 10, 11, 4, 1.2], ["r", 6.5, 15, 11, 4, 1.2]]),
  grid: draw([["r", 2, 2, 20, 20, 3, 0], ["r", 4.5, 4.5, 6.5, 6.5, 1.5], ["r", 13, 4.5, 6.5, 6.5, 1.5], ["r", 4.5, 13, 6.5, 6.5, 1.5], ["r", 13, 13, 6.5, 6.5, 1.5]]),
  columns: draw([["r", 2, 4, 20, 16, 3, 0], ["r", 4, 6, 7, 12, 1.5], ["r", 13, 6, 7, 12, 1.5]]),
  column: draw([["r", 2, 4, 20, 16, 3, 0], ["r", 8, 6, 8, 12, 1.5]]),
  spacer: draw([["r", 2, 2, 20, 3, 1.5, 0], ["r", 2, 19, 20, 3, 1.5, 0], ["p", "M12 6.5l3 3h-2v5h2l-3 3-3-3h2v-5H9z"]], { 2: "stretch" }),
  carousel: draw([["r", 5, 4, 14, 14, 2.5], ["r", 1, 6, 3, 10, 1.5, 0], ["r", 20, 6, 3, 10, 1.5, 0], ["c", 9.5, 20.5, 1], ["c", 12, 20.5, 1, 0], ["c", 14.5, 20.5, 1, 0]], { 0: "slide", 3: "dot-off", 4: "dot-on" }),
  // Thiết kế / widget
  buttons: draw([["r", 1, 7, 10, 10, 5], ["r", 13, 7, 10, 10, 5, 0]]),
  button: draw([["r", 1, 6, 22, 12, 6, 0], ["r", 3, 8, 18, 8, 4], ["r", 7, 11, 10, 2, 1, 2]]),
  table: draw([["r", 2, 3, 20, 18, 2.5, 0], ["r", 2, 3, 20, 5, 2.5], ["r", 8.5, 8, 1.5, 13, 0, 1], ["r", 15, 8, 1.5, 13, 0, 1], ["r", 2, 13.5, 20, 1.5, 0, 1]]),
  tableRow: draw([["r", 2, 3, 20, 18, 2.5, 0], ["r", 2, 9.5, 20, 5, 1]]),
  tableCell: draw([["r", 2, 3, 20, 18, 2.5, 0], ["r", 8.5, 9.5, 7, 5, 1]]),
  tableHeader: draw([["r", 2, 3, 20, 18, 2.5, 0], ["r", 2, 3, 20, 5, 2.5]]),
  iconBox: draw([["r", 2, 2, 20, 20, 4, 0], ["c", 12, 8.5, 3.5], ["r", 6, 14, 12, 2, 1], ["r", 8, 17.5, 8, 1.6, .8]]),
  imageBox: draw([["r", 2, 2, 20, 20, 4, 0], ["r", 5, 5, 14, 8, 2], ["p", "M6 12l3.5-3.5 2 2L14 8l4 4z", 2], ["r", 6, 15, 12, 2, 1], ["r", 8, 18.5, 8, 1.4, .7]]),
  imageOverlay: draw([["r", 2, 2, 20, 20, 3, 0], ["r", 5, 5, 14, 14, 1.5, 0], ["r", 7, 10.5, 10, 2.2, 1.1], ["r", 9, 14.5, 6, 1.6, .8]], { 1: "pop", 2: "rise", 3: "rise2" }),
  iconList: draw([["c", 5, 6, 2.5], ["c", 5, 12, 2.5], ["c", 5, 18, 2.5], ["r", 9.5, 4.8, 12, 2.4, 1.2, 0], ["r", 9.5, 10.8, 12, 2.4, 1.2, 0], ["r", 9.5, 16.8, 9, 2.4, 1.2, 0]], { 0: "pulse1", 1: "pulse2", 2: "pulse3" }),
  icon: draw([["r", 2, 2, 20, 20, 5, 0], ["p", star]]),
  counter: draw([["r", 1.5, 5, 21, 14, 3, 0], ["r", 4, 8, 4.5, 8, 1.2], ["r", 9.75, 8, 4.5, 8, 1.2], ["r", 15.5, 8, 4.5, 8, 1.2]], { 1: "tick1", 2: "tick2", 3: "tick3" }),
  lottie: draw([["r", 3, 5, 18, 14, 3, 0], ["p", "M10 9v6l5-3z"]]),
  countdown: draw([["c", 12, 13, 9, 0], ["r", 9, 1.5, 6, 2.5, 1.2], ["p", "M12 6.5a6.5 6.5 0 1 1-6.5 6.5H12z"]], { 2: "spin" }),
  progressBar: draw([["r", 2, 6, 20, 4, 2, 0], ["r", 2, 6, 13, 4, 2], ["r", 2, 14, 20, 4, 2, 0], ["r", 2, 14, 7, 4, 2]], { 1: "fill", 3: "fill2" }),
  testimonial: draw([["p", "M3 4h18a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-9l-5 4v-4H3a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z", 0], ["p", quote]]),
  rating: draw([["r", 2, 2, 20, 20, 5, 0], ["p", star]]),
  socialLinks: draw([["c", 6, 12, 3.2], ["c", 18, 6, 3.2], ["c", 18, 18, 3.2], ["p", "M7.6 10.9l8.6-4.5.9 1.6-8.6 4.5zm0 2.2l.9-1.6 8.6 4.5-.9 1.6z", 0]], { 0: "pulse1", 1: "pulse2", 2: "pulse3" }),
  tableOfContents: draw([["r", 2, 2, 20, 20, 3, 0], ["r", 5, 6, 10, 2.2, 1.1], ["r", 8, 11, 10, 2.2, 1.1], ["r", 8, 16, 7, 2.2, 1.1]]),
  form: draw([["r", 2, 3, 20, 5, 2, 0], ["r", 2, 10, 20, 5, 2, 0], ["r", 12, 17, 10, 5, 2.5], ["r", 4, 4.8, 6, 1.4, .7]], { 0: "pulse1", 1: "pulse2", 2: "pop" }),
  formField: draw([["r", 2, 7, 20, 10, 2.5, 0], ["r", 5, 10.5, 1.6, 3, .8]]),
  shortcode: draw([["r", 2, 3, 20, 18, 3, 0], ["p", "M8 7h3v1.6H9.6v6.8H11V17H8zm8 0h-3v1.6h1.4v6.8H13V17h3z"]]),
  syncedPattern: draw([["r", 2, 2, 9, 9, 2], ["r", 13, 2, 9, 9, 2, 0], ["r", 2, 13, 9, 9, 2, 0], ["r", 13, 13, 9, 9, 2]]),
  templatePart: draw([["r", 2, 2, 20, 5, 2], ["r", 2, 9, 20, 6, 2, 0], ["r", 2, 17, 20, 5, 2]]),
  // Giao diện / dữ liệu
  siteLogo: draw([["c", 12, 12, 10, 0], ["p", "M6.5 16l4-6 3 4 1.5-2 2.5 4z"]]),
  siteTitle: draw([["r", 2, 5, 20, 14, 3, 0], ["p", "M6 8h12v2.5h-4.7V17h-2.6v-6.5H6z"]]),
  siteTagline: draw([["r", 2, 5, 20, 14, 3, 0], ...lines(5, 9, [14, 9], 4, 2)]),
  navigation: draw([["r", 2, 8, 20, 8, 3, 0], ["r", 4.5, 11, 4, 2, 1], ["r", 10, 11, 4, 2, 1], ["r", 15.5, 11, 4, 2, 1]]),
  search: draw([["c", 10, 10, 7, 0], ["c", 10, 10, 4.2, 2], ["p", "M14.6 13.2l7 7-1.6 1.6-7-7z"], ["p", "M10 3a7 7 0 1 1 0 14 7 7 0 0 1 0-14zm0 2.8a4.2 4.2 0 1 0 0 8.4 4.2 4.2 0 0 0 0-8.4z"]]),
  languageSwitcher: draw([["c", 12, 12, 10, 0], ["p", "M12 2c2.5 2.7 3.8 6 3.8 10S14.5 19.3 12 22c-2.5-2.7-3.8-6-3.8-10S9.5 4.7 12 2zm0 2.9C10.7 6.8 10 9.2 10 12s.7 5.2 2 7.1c1.3-1.9 2-4.3 2-7.1s-.7-5.2-2-7.1zM2.5 11h19v2h-19z"]]),
  copyright: draw([["c", 12, 12, 10, 0], ["p", "M12 6.5a5.5 5.5 0 0 1 5 3.2l-2 .9a3.3 3.3 0 1 0 0 2.8l2 .9A5.5 5.5 0 1 1 12 6.5z"]]),
  loginout: draw([["r", 10, 3, 11, 18, 3, 0], ["p", "M3 11h8.2L9 8.8l1.4-1.4L15 12l-4.6 4.6L9 15.2l2.2-2.2H3z"]]),
  query: draw([["r", 2, 2, 20, 9, 2.5, 0], ["r", 4, 4, 6, 5, 1.2], ...lines(12, 4.5, [8, 5], 3.2, 1.8), ["r", 2, 13, 20, 9, 2.5, 0], ["r", 4, 15, 6, 5, 1.2], ...lines(12, 15.5, [8, 5], 3.2, 1.8)]),
  postTemplate: draw([["r", 2, 3, 20, 18, 3, 0], ["r", 5, 6, 14, 6, 1.5], ...lines(5, 14, [14, 9])]),
  queryEmpty: draw([["r", 2, 3, 20, 18, 3, 0], ["c", 12, 12, 4.5], ["p", "M9.8 9.8l4.4 4.4-1 .9-4.3-4.3z", 2]]),
  queryTotal: draw([["r", 2, 5, 20, 14, 3, 0], ["p", "M7 8h2v8H7zm4 0h6v2h-4v1h3a1 1 0 0 1 1 1v3a1 1 0 0 1-1 1h-5v-2h4v-1h-3a1 1 0 0 1-1-1v-3a1 1 0 0 1 1-1z"]]),
  queryTitle: draw([["r", 2, 3, 20, 18, 3, 0], ["p", H]]),
  pagination: draw([["r", 1, 8, 6, 8, 2], ["r", 9, 8, 6, 8, 2, 0], ["r", 17, 8, 6, 8, 2, 0]]),
  postTitle: draw([["r", 2, 2, 20, 20, 4, 0], ["p", "M6 6h12v2.6h-4.7V18h-2.6V8.6H6z"]]),
  postContent: draw([["r", 4, 2, 16, 20, 3, 0], ...lines(7, 6, [10, 10, 10, 6])]),
  postExcerpt: draw([["r", 2, 4, 20, 16, 3, 0], ...lines(5, 8, [14, 10]), ["c", 17, 15.5, 1], ["c", 13.5, 15.5, 1]]),
  featuredImage: draw([...photo, ["c", 18.5, 5.5, 3.5], ["p", "M18.5 3.4l.6 1.4 1.5.1-1.1 1 .3 1.5-1.3-.8-1.3.8.3-1.5-1.1-1 1.5-.1z", 2]]),
  postDate: draw([["r", 2, 4, 20, 18, 3, 0], ["r", 2, 4, 20, 5, 3], ["r", 6, 2, 2, 4, 1], ["r", 16, 2, 2, 4, 1], ["r", 6, 12, 3, 3, 1], ["r", 10.5, 12, 3, 3, 1], ["r", 15, 12, 3, 3, 1]]),
  postAuthor: draw([["c", 12, 12, 10, 0], ["c", 12, 9.5, 3.5], ["p", "M5.5 18.5a7.5 7.5 0 0 1 13 0A10 10 0 0 1 12 22a10 10 0 0 1-6.5-3.5z"]]),
  avatar: draw([["c", 12, 12, 10, 0], ["c", 12, 9.5, 3.5], ["p", "M5.5 18.5a7.5 7.5 0 0 1 13 0A10 10 0 0 1 12 22a10 10 0 0 1-6.5-3.5z"]]),
  postTerms: draw([["p", "M3 4.5A1.5 1.5 0 0 1 4.5 3h7l9.4 9.4a1.5 1.5 0 0 1 0 2.1l-6.4 6.4a1.5 1.5 0 0 1-2.1 0L3 11.5z", 0], ["c", 7.5, 7.5, 2]]),
  termList: draw([["p", "M3 4.5A1.5 1.5 0 0 1 4.5 3H10l7 7-6 6-8-8z", 0], ["c", 7, 7, 1.6], ["r", 13, 17, 9, 2, 1], ["r", 13, 20, 6, 2, 1]]),
  termDescription: draw([["r", 2, 3, 20, 18, 3, 0], ["p", "M5 6h5.5l3 3-3 3H5z"], ...lines(5, 15, [14])]),
  comments: draw([["p", "M3 3h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H9l-4 3.5V15H3a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z", 0], ...lines(4.5, 6.5, [10, 7], 3.5, 1.8), ["p", "M21 9h1a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1h-1v3l-3.5-3H11a1 1 0 0 1-1-1v-1h8a3 3 0 0 0 3-3z"]]),
  commentsCount: draw([["p", "M3 3h18a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2h-9l-5 4v-4H3a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z", 0], ["p", "M10 7h2v7h-2zm-3 2.5h2v4.5H7zM13 9.5h2v4.5h-2zm3-1.5h2v6h-2z"]]),
  readMore: draw([["r", 2, 6, 20, 12, 6, 0], ["p", "M12 9.2l4.3 2.8-4.3 2.8V13H7v-2h5z"]], { 1: "nudge" }),
  postNavigation: draw([["r", 1, 6, 10, 12, 3, 0], ["r", 13, 6, 10, 12, 3], ["p", "M7.5 9L4.5 12l3 3 1-1-2-2 2-2zM16.5 9l-1 1 2 2-2 2 1 1 3-3z", 2]]),
  breadcrumbs: draw([["r", 1, 8, 6, 8, 2], ["s", "M8.5 9.5l2.5 2.5-2.5 2.5", 0], ["r", 12, 8, 4.5, 8, 2, 0], ["r", 18.5, 8, 4.5, 8, 2, 0]]),
  pageList: draw([["r", 2, 2, 8, 6, 1.5], ["r", 7, 10, 15, 4, 1.5, 0], ["r", 7, 17, 15, 4, 1.5, 0], ["r", 4, 8, 1.6, 11, .8, 0]]),
  archives: draw([["r", 2, 3, 20, 6, 2], ["r", 3.5, 10, 17, 11, 2, 0], ["r", 9, 13, 6, 2, 1]]),
  listItem: draw([["c", 6, 12, 2.5], ["r", 10.5, 10.8, 11, 2.4, 1.2, 0]]),
  map: draw([["p", "M2 6l6-3 8 3 6-3v15l-6 3-8-3-6 3z", 0], ["p", pin], ["c", 12, 8.5, 2.3, 2]], { 1: "rise", 2: "rise" }),
  videoPopup: draw([["r", 2, 4, 20, 16, 3, 0], ["c", 12, 12, 5], ["p", play, 2]], { 1: "pop", 2: "pop" }),
};

/** Icon bộ cột theo tỉ lệ ("33-66" → hai cột 1/3, 2/3). */
const colsCache = new Map<string, ComponentType<{ className?: string }>>();
export function columnsIcon(name: string): ComponentType<{ className?: string }> | undefined {
  const rep = /^(\d+)x(\d+)$/.exec(name); // "25x4" = 4 cột 25
  const w = rep ? Array.from({ length: Number(rep[2]) }, () => Number(rep[1])) : name.split("-").map(Number);
  if (w.length < 2 || w.some((x) => !(x > 0))) return undefined;
  if (!colsCache.has(name)) {
    const gap = 1.5, inner = 16 - gap * (w.length - 1), sum = w.reduce((a, b) => a + b, 0);
    let x = 4;
    const shapes: Shape[] = [["r", 2, 4, 20, 16, 3, 0]];
    for (const wi of w) { const cw = (inner * wi) / sum; shapes.push(["r", x, 6, cw, 12, 1.2, 1]); x += cw + gap; }
    colsCache.set(name, draw(shapes));
  }
  return colsCache.get(name);
}

/** Icon 2 lớp theo tên khối lõi; khối plugin / khối lạ giữ icon của chính nó. */
export const BLOCK_ICONS: Record<string, ComponentType<{ className?: string }>> = I;

import type { ReactElement } from "react";
import type { BlockLayout, TemplateFill, TemplateItem, TemplateSpec } from "../core/registry";
import { bar, box, Thumb } from "../canvas/variation-picker";
import { TEMPLATE_PICTURES } from "./template-pictures";

/**
 * Mẫu dựng sẵn của khối. Mỗi mẫu viết một lần cho cả hai đường: người dùng bấm thẻ (nội dung mẫu) và trợ lý AI (chỉ gửi chữ + ảnh).
 * Màu và cỡ chữ lấy theo theme; không tự bật chuyển động.
 */
type M = Record<string, string>;
type Style = Record<string, unknown>;

const sides = (t: string, r = t, b = t, l = r) => ({ top: t, right: r, bottom: b, left: l });
const corners = (v: string) => ({ topLeft: v, topRight: v, bottomRight: v, bottomLeft: v });
const FLUSH = { margin: { top: "0", bottom: "0" } };
const LINE = { width: sides("1px"), style: "solid", color: "border" };
const SHADE = "#16262f";

const heading = (level: number, text: string | undefined, style?: Style): TemplateSpec[] => text ? [{ type: "heading", attrs: { level, ...(style ? { style } : {}) }, text }] : [];
const para = (text: string | undefined, style?: Style): TemplateSpec[] => text ? [{ type: "paragraph", attrs: style ? { style } : {}, text }] : [];
const eyebrow = (text: string | undefined, color = "primary") => para(text, { fontSize: "sm", fontWeight: "600", margin: { bottom: "xs" }, color: { text: color } });
const buttons = (list: TemplateFill["buttons"], attrs: Record<string, unknown> = {}, second: Style = {}): TemplateSpec[] => list?.length
  ? [{ type: "buttons", attrs, children: list.map((b, i) => ({ type: "button", attrs: { text: b.text, ...(b.href ? { href: b.href } : {}), variant: i ? "outline" : "primary", ...(i && Object.keys(second).length ? { style: second } : {}) } })) }] : [];
const picture = (f: { src?: string; alt?: string }, ratio: string, radius: unknown): TemplateSpec[] => f.src ? [{ type: "image", attrs: { src: f.src, alt: f.alt ?? "", ratio, style: { ...FLUSH, radius } } }] : [];
const group = (children: TemplateSpec[], style: Style): TemplateSpec => ({ type: "group", attrs: { style }, children });
const field = (kind: string, name: string, label: string, attrs: Record<string, unknown> = {}): TemplateSpec => ({ type: "formField", attrs: { kind, name, label, ...attrs } });

/** Ảnh một bên, chữ một bên; không có ảnh thì chỉ còn phần chữ. */
function sideBySide(f: TemplateItem, words: TemplateSpec[], ratio: string, widths: [number, number], gap: string, padding?: unknown): TemplateSpec[] {
  const pic = picture(f, ratio, corners("10px"));
  if (!pic.length) return words;
  return [{ type: "columns", attrs: { verticalAlign: "center", style: { gap, ...FLUSH } }, children: [
    { type: "column", attrs: { width: widths[0] }, children: pic },
    { type: "column", attrs: { width: widths[1], ...(padding ? { style: { padding } } : {}) }, children: words }] }];
}

export function carouselTemplates(m: M): BlockLayout[] {
  const [office, home, shop] = TEMPLATE_PICTURES;
  const slides = (items: TemplateItem[] | undefined, sample: TemplateItem[], one: (x: TemplateItem) => TemplateSpec) => (items ?? sample).map(one);
  const more = (x: TemplateItem) => x.button ? x.href ? `[${x.button}](${x.href})` : x.button : undefined;
  return [
    { id: "split", label: m.tplSlideSplit, attrs: {}, thumb: <Thumb>{box(6, 10, 38, 36, true)}{bar(51, 16, 34, 5)}{bar(51, 26, 38)}{bar(51, 34, 16, 6, true)}{bar(38, 53, 10, 2, true)}{bar(50, 53, 8, 2)}</Thumb>,
      create: (f) => ({ type: "carousel", attrs: { slidesPerView: 1, arrowPos: "bottom", dotStyle: "line" }, children: slides(f?.items, [
        { title: m.tplSplitTitle1, text: m.tplSplitText1, src: office, button: m.tplSplitButton1 }, { title: m.tplSplitTitle2, text: m.tplSplitText2, src: home, button: m.tplSplitButton2 }], (x) =>
        group(sideBySide(x, [...heading(2, x.title, { margin: { top: "0" } }), ...para(x.text, { color: { text: "muted" } }), ...buttons(x.button ? [{ text: x.button, href: x.href }] : [])],
          "4/3", [50, 50], "0", { base: sides("lg", "lg", "lg", "xl"), mobile: sides("lg", "sm", "sm", "sm") }), { color: { background: "surface" }, radius: corners("16px"), padding: sides("md") })) }) },
    { id: "cards", label: m.tplSlideCards, attrs: {}, thumb: <Thumb>{[6, 36, 66].flatMap((x) => [box(x, 8, 25, 40), box(x, 8, 25, 18, true), bar(x + 4, 31, 16), bar(x + 4, 39, 12)])}{bar(43, 54, 10, 3, true)}</Thumb>,
      create: (f) => ({ type: "carousel", attrs: { slidesPerView: 3, slidesTablet: 2, slidesMobile: 1, gap: "1.5rem", arrowPos: "bottom" }, children: slides(f?.items, [
        { title: m.tplCard1, text: m.tplCardText1, src: office, button: m.tplMore }, { title: m.tplCard2, text: m.tplCardText2, src: home, button: m.tplMore },
        { title: m.tplCard3, text: m.tplCardText3, src: shop, button: m.tplMore }, { title: m.tplCard4, text: m.tplCardText4, src: home, button: m.tplMore }], (x) =>
        group([...picture(x, "4/3", { topLeft: "11px", topRight: "11px" }), group([...heading(3, x.title, { fontSize: "lg", margin: { top: "0", bottom: "xs" } }), ...para(x.text, { color: { text: "muted" }, margin: { top: "0" } }),
          ...para(more(x), { color: { text: "primary" }, fontWeight: "600", margin: { bottom: "0" } })], { padding: sides("lg"), ...FLUSH })], { border: LINE, radius: corners("12px"), color: { background: "background" } })) }) },
    { id: "logos", label: m.tplSlideLogos, attrs: {}, thumb: <Thumb>{[6, 28, 50, 72].flatMap((x) => [box(x, 22, 18, 20), bar(x + 4, 30, 10, 4, x === 6)])}</Thumb>,
      create: (f) => ({ type: "carousel", attrs: { slidesPerView: 4, slidesTablet: 3, slidesMobile: 2, gap: "1rem", arrows: false, dots: false }, children: slides(f?.items, [1, 2, 3, 4, 5].map((n) => ({ title: `Logo ${n}` })), (x) =>
        group(x.src ? [{ type: "image", attrs: { src: x.src, alt: x.alt ?? x.title ?? "", style: FLUSH } }] : para(x.title, { textAlign: "center", fontWeight: "700", fontSize: "lg", color: { text: "muted" }, ...FLUSH }),
          { padding: sides("xl", "md"), border: LINE, radius: corners("10px") })) }) },
  ];
}

export function coverTemplates(m: M): BlockLayout[] {
  // Chưa có ảnh: nền tối đặc, để chữ trắng vẫn đọc được
  const back = (f: TemplateFill, opacity: number) => ({ ...(f.src ? { src: f.src, ...(f.alt ? { alt: f.alt } : {}) } : {}), overlay: SHADE, opacity: f.src ? opacity : 100, minHeight: "460px" });
  const white = { color: { text: "#ffffff", background: "transparent" }, border: { color: "#ffffff" } };
  const scene = <>{box(4, 6, 88, 52)}</>;
  return [
    { id: "center", label: m.tplCoverCenter, attrs: {}, thumb: <Thumb>{scene}{bar(24, 20, 48, 6)}{bar(30, 31, 36)}{bar(33, 41, 14, 6, true)}{bar(50, 41, 14, 6)}</Thumb>,
      create: (f = { src: TEMPLATE_PICTURES[1], title: m.tplCoverTitle1, text: m.tplCoverText, buttons: [{ text: m.tplContact }, { text: m.tplProjects }] }) => ({ type: "cover", attrs: { ...back(f, 72), style: { textAlign: "center" } }, children: [
        ...eyebrow(f.eyebrow, "#ffffff"), ...heading(2, f.title, { fontSize: "3xl" }), ...para(f.text, { fontSize: "lg" }), ...buttons(f.buttons, { align: "center" }, white)] }) },
    { id: "left", label: m.tplCoverLeft, attrs: {}, thumb: <Thumb>{scene}{bar(10, 26, 42, 6)}{bar(10, 36, 32)}{bar(10, 45, 14, 6, true)}</Thumb>,
      create: (f = { src: TEMPLATE_PICTURES[0], eyebrow: m.tplAbout, title: m.tplCoverTitle2, text: m.tplCoverText, buttons: [{ text: m.tplLearn }] }) => ({ type: "cover", attrs: { ...back(f, 70), contentAlign: "bottom", style: { textAlign: "left" } }, children: [
        group([...eyebrow(f.eyebrow, "#ffffff"), ...heading(2, f.title, { fontSize: "3xl", margin: { top: "0" } }), ...para(f.text, { fontSize: "lg" }), ...buttons(f.buttons, {}, white)], { maxWidth: "560px" })] }) },
    { id: "card", label: m.tplCoverCard, attrs: {}, thumb: <Thumb>{box(4, 6, 88, 52, true)}<rect x={12} y={17} width={38} height={30} rx={3} fill="#fff" />{bar(17, 23, 26, 5)}{bar(17, 32, 20)}{bar(17, 39, 12, 4, true)}</Thumb>,
      create: (f = { src: TEMPLATE_PICTURES[2], title: m.tplVisit, text: m.tplVisitText, buttons: [{ text: m.tplDirections }] }) => ({ type: "cover", attrs: { ...back(f, 10), style: { textAlign: "left" } }, children: [
        group([...eyebrow(f.eyebrow), ...heading(2, f.title, { margin: { top: "0" } }), ...para(f.text, { color: { text: "muted" } }), ...buttons(f.buttons, { style: { margin: { bottom: "0" } } })],
          { maxWidth: "420px", padding: { base: sides("xl"), mobile: sides("lg") }, color: { background: "background", text: "text" }, radius: corners("12px") })] }) },
  ];
}

export function formTemplates(m: M, newId: () => string): BlockLayout[] {
  const who = () => [field("text", "name", m.fieldName, { required: true, width: "half" }), field("tel", "phone", m.fieldPhone, { required: true, width: "half" })];
  const email = (attrs = {}) => field("email", "email", m.fieldEmail, attrs);
  const form = (submitText: string | undefined, children: TemplateSpec[]): TemplateSpec => ({ type: "form", attrs: { formId: newId(), ...(submitText ? { submitText } : {}) }, children });
  const row = (y: number) => [box(12, y, 34, 9), box(50, y, 34, 9)];
  return [
    { id: "contact", label: m.tplFormContact, attrs: {}, thumb: <Thumb>{row(6)}{box(12, 19, 72, 9)}{box(12, 32, 72, 14)}{bar(12, 51, 20, 7, true)}</Thumb>,
      create: (f) => {
        const own = form(f ? f.submitText : m.tplSend, [...who(), email(), field("textarea", "message", m.fieldMessage, { required: true })]);
        const top = [...heading(2, f?.title, { margin: { top: "0" } }), ...para(f?.text, { color: { text: "muted" } })];
        return top.length ? group([...top, own], { maxWidth: "760px" }) : own;
      } },
    { id: "signup", label: m.tplFormSignup, attrs: {}, thumb: <Thumb>{box(6, 6, 84, 52)}{bar(26, 14, 44, 5)}{bar(32, 23, 32)}{box(24, 32, 48, 9)}{bar(24, 46, 18, 6, true)}</Thumb>,
      create: (f = { title: m.tplSignupTitle, text: m.tplSignupText, submitText: m.tplSignup }) => group([...heading(2, f.title, { textAlign: "center", margin: { top: "0" } }), ...para(f.text, { textAlign: "center", color: { text: "muted" } }),
        group([form(f.submitText, [email({ required: true })])], { maxWidth: "420px", margin: { left: "auto", right: "auto" } })], { padding: sides("2xl", "lg"), color: { background: "surface" }, radius: corners("16px") }) },
    { id: "booking", label: m.tplFormBooking, attrs: {}, thumb: <Thumb>{box(6, 4, 84, 56)}{bar(12, 10, 30, 5)}{row(20)}{row(33)}{bar(12, 48, 20, 6, true)}</Thumb>,
      create: (f = { title: m.tplBookTitle, text: m.tplBookText, submitText: m.tplBook }) => group([...heading(2, f.title, { margin: { top: "0" } }), ...para(f.text, { color: { text: "muted" } }),
        form(f.submitText, [...who(), field("date", "date", m.tplBookDate, { required: true, width: "half" }), field("select", "time", m.tplBookTime, { required: true, width: "half", options: [m.tplMorning, m.tplAfternoon] }), field("textarea", "note", m.tplNote)])],
        { maxWidth: "760px", margin: { left: "auto", right: "auto" }, padding: { base: sides("xl"), mobile: sides("lg") }, border: LINE, radius: corners("16px") }) },
  ];
}

export function popupTemplates(m: M, newId: () => string): BlockLayout[] {
  const popup = (f: TemplateFill, size: string, children: TemplateSpec[]): TemplateSpec => ({ type: "popup", attrs: { size, triggerText: f.triggerText || m.samplePopupButton }, children });
  const frame = (w: number): ReactElement => box((96 - w) / 2, 8, w, 48);
  return [
    { id: "notice", label: m.tplPopupNotice, attrs: {}, thumb: <Thumb>{frame(48)}<circle cx={48} cy={20} r={5} className="is-accent" />{bar(32, 31, 32, 5)}{bar(34, 41, 28)}</Thumb>,
      create: (f = { title: m.tplNoticeTitle, text: m.tplNoticeText }) => popup(f, "sm", [{ type: "icon", attrs: { name: "bell", size: 40, style: { textAlign: "center", color: { text: "primary" } } } },
        ...heading(3, f.title, { textAlign: "center" }), ...para(f.text, { textAlign: "center", color: { text: "muted" } }), ...buttons(f.buttons, { align: "center" })]) },
    { id: "signup", label: m.tplFormSignup, attrs: {}, thumb: <Thumb>{frame(60)}{bar(24, 15, 36, 5)}{bar(24, 24, 44)}{box(24, 32, 48, 8)}{bar(24, 45, 18, 6, true)}</Thumb>,
      create: (f = { title: m.tplPopSignupTitle, text: m.tplPopSignupText, submitText: m.tplSignup }) => popup(f, "md", [...heading(3, f.title, { margin: { top: "0" } }), ...para(f.text, { color: { text: "muted" } }),
        { type: "form", attrs: { formId: newId(), ...(f.submitText ? { submitText: f.submitText } : {}) }, children: [field("email", "email", m.fieldEmail, { required: true })] }]) },
    { id: "offer", label: m.tplPopupOffer, attrs: {}, thumb: <Thumb>{frame(80)}{box(12, 12, 32, 40, true)}{bar(50, 20, 30, 5)}{bar(50, 30, 26)}{bar(50, 39, 16, 6, true)}</Thumb>,
      create: (f = { src: TEMPLATE_PICTURES[1], eyebrow: m.tplOfferEyebrow, title: m.tplOfferTitle, text: m.tplOfferText, buttons: [{ text: m.tplOfferButton }] }) => popup(f, "lg", sideBySide(f,
        [...eyebrow(f.eyebrow), ...heading(3, f.title, { fontSize: "2xl", margin: { top: "0" } }), ...para(f.text, { color: { text: "muted" } }), ...buttons(f.buttons)], "1/1", [45, 55], "lg")) },
  ];
}

/** Ảnh phủ chữ: chỉ đổi cách bày, nên áp được cả cho khối đã có nội dung. */
export function overlayLayouts(m: M): BlockLayout[] {
  const always = { subtitleMode: "always", overlayOpacity: 80 };
  return [
    { id: "corner", label: m.tplOverlayCorner, attrs: { ...always, overlayColor: SHADE, restOpacity: 60, frame: false, hAlign: "left", vAlign: "bottom" }, thumb: <Thumb>{box(12, 6, 72, 52)}{bar(18, 41, 30, 5)}{bar(18, 50, 20, 3)}</Thumb> },
    { id: "middle", label: m.tplOverlayMiddle, attrs: { ...always, overlayColor: "primary", restOpacity: 78, frame: true, hAlign: "center", vAlign: "center" }, thumb: <Thumb>{box(12, 6, 72, 52, true)}{box(17, 11, 62, 42)}{bar(33, 27, 30, 5)}{bar(38, 36, 20, 3)}</Thumb> },
  ];
}

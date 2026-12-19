# @ecomcx/ecomweb-editor

Trình soạn thảo nội dung dạng khối dựa trên [TipTap](https://tiptap.dev) — tách khỏi CMS để dùng trong mọi dự án React.

- Đoạn văn, tiêu đề, danh sách, trích dẫn, khối mã, bảng, đường kẻ, YouTube, shortcode
- Ảnh responsive: srcset JPEG + WebP, **kéo góc để đổi kích thước**, chọn cỡ, căn lề (bao chữ / rộng), alt, chú thích
- Bộ sưu tập ảnh, video, âm thanh, tệp tải xuống (PDF hiển thị ngay)
- Khối bố cục (`@ecomcx/ecomweb-content` ≥ 1.2): cột (2–4, bố cục 50/50, 33/67…, căn dọc, xếp dọc trên điện thoại), nhóm (nền, màu chữ, khoảng đệm), hộp lưu ý (4 kiểu + tiêu đề), nút (chữ, liên kết, kiểu, căn lề), nhúng theo đường dẫn (YouTube, Vimeo, Spotify, SoundCloud, TikTok, X, Instagram, CodePen, Figma, Google Maps… — `embedInfo`); thanh cài đặt khối hiện phía trên khối đang soạn
- Dán từ Word / Google Docs sạch (`cleanPastedHtml`: định dạng bằng style → đậm/nghiêng/gạch chân; bỏ font, màu, thẻ Office; danh sách Word thành danh sách thật); dán một đường dẫn hỗ trợ nhúng vào dòng trống → khối nhúng
- Đếm từ, ký tự, thời gian đọc dưới vùng soạn
- Bố cục trình dựng cho ứng dụng nhúng (1.5): `BlockInspector` (tab "Khối": đường dẫn khối cha, cài đặt theo loại khối, thao tác), `BlockInserter` (tìm, bấm để chèn, kéo vào bài), `BlockTree` (cây khối: chọn, bàn phím, kéo đổi chỗ kể cả vào/ra vùng chứa) — truyền đối tượng nhận từ `onReady` của `Editor`
- `registerBlockPanel({ id, title, blocks, attributes, component })`: plugin thêm mục vào tab "Khối" cho khối bất kỳ (kể cả khối lõi), khai báo thêm thuộc tính để trình soạn lưu được
- Slash menu (gõ `/`), menu nổi khi bôi đen, phím tắt (⌘B, ⌘I, ⌘K…)
- Thao tác khối: tay kéo bên trái khối (kéo để di chuyển, bấm mở menu lên / xuống / nhân bản / xoá / chọn khối cha), nút "+" thêm khối bên dưới; phím tắt ⌘⇧↑ ⌘⇧↓ ⌘⇧D ⌘⇧⌫, Alt+F10 mở menu khối bằng bàn phím
- Hộp nhập đặt cạnh chỗ soạn (liên kết, alt, chú thích, YouTube, shortcode) thay `window.prompt` — gói mở rộng dùng chung qua `askOf(editor)(…)`
- Trợ năng: vùng soạn `role="textbox"` + `aria-multiline` + `aria-label` (prop `ariaLabel`), menu theo WAI-ARIA
- Chữ giao diện tiếng Việt / tiếng Anh (hoặc tự dịch), CSS riêng đổi màu bằng biến
- Plugin thêm khối: `defineBlock` + `registerBlock`. Khai `attributes` (mô tả, enum, min/max) để AI chèn + chỉnh được khối; bảng tự vẽ (`registerBlockPanel({ component })`) bọc mỗi ô bằng `<AiKey name="tenThuocTinh">…</AiKey>` để AI mở đúng ô và làm sáng ô đó
- Lưu dạng JSON (khối) — hiển thị ra HTML bằng renderer của theme

## Nền tảng

Mỗi khối chữ là một ProseMirror nhỏ (prosemirror-state/view/model…), không dùng TipTap. Plugin thêm khối bằng `defineBlock` + `registerBlock`.

## Dùng

```tsx
import { Editor, contentToEditor, editorToContent, enLabels, type MediaProvider } from "@ecomcx/ecomweb-editor";
import "@ecomcx/ecomweb-editor/style.css";   // gồm cả giao diện nền của nội dung (@ecomcx/ecomweb-content/style.css)

const media: MediaProvider = {
  // Mở hộp chọn media của ứng dụng bạn, trả về file đã chọn
  pick: async ({ kind, multiple }) => myMediaDialog.open({ kind, multiple }),
  get: async (id) => fetch(`/api/media/${id}`).then((r) => r.json()),
};

const { main, others } = contentToEditor(saved);
<Editor initial={main} media={media} labels={enLabels} onChange={(json) => save(editorToContent(json, others))} />
```

Không truyền `media` → chèn ảnh/video bằng URL.

## Trình soạn văn bản HTML — `@ecomcx/ecomweb-editor/rich` (1.37)

Phần **không có giao diện** của trình soạn văn bản HTML (ProseMirror, **vào / ra là chuỗi HTML**): lược đồ, chuyển HTML, lệnh, cấu hình thanh công cụ, bộ điều khiển.
Giao diện do ứng dụng chủ dựng bằng bộ UI của nó; trong CMS đó là `RichTextEditor` của bộ UI admin (`admin/src/ui/rich-text.tsx`), plugin dùng qua `@ecomcx/ecomweb-admin-sdk` ≥ 2.11.

```ts
import { RichController, commandMap, setBlock, setLink, resolveToolbar, isKnownTool } from "@ecomcx/ecomweb-editor/rich";

const ctl = new RichController(hostElement, {
  value: html, onChange: (h) => save(h),
  onUpdate: () => rerenderToolbar(),          // sau mỗi giao dịch (đổi vùng chọn / tài liệu)
  onLinkShortcut: () => openLinkBox(),        // ⌘K / Ctrl+K
});
commandMap.bold.run(ctl.state, ctl.view.dispatch);   // lệnh dùng cho nút thanh công cụ
ctl.sync(valueFromParent);                           // true = thay đổi thật từ ngoài đã nạp; false = bản cũ của chính mình về muộn (bỏ qua)
```

- **Lọc:** `parseHtml` / `toHtml` / `sanitizeHtml` giữ đúng lược đồ (không script, `on*`, `javascript:`, `data:`, `style` ngoài `color`, `background-color`, `text-align`). Lệnh liên kết và ảnh từ chối địa chỉ không an toàn. Nơi lưu **vẫn phải lọc lại**: danh sách thẻ cho phép phải khớp lược đồ.
- **Thanh công cụ:** `TOOLBAR_PRESETS` (`basic` · `standard` · `full`), `resolveToolbar(spec, isKnownTool)` (danh sách id, `"|"` ngăn nhóm, hoặc `{ preset, add, remove, more }`), `resolveMore` / `DEFAULT_MORE` cho menu "Thêm công cụ". Nút riêng: `registerRichButton({ id, title, icon, run({ view, state }), isActive?, isEnabled? })`.
- **Gõ nhanh kiểu Markdown:** `# `, `- `, `1. `, `> `, ``` ` ``` `. Phím tắt ⌘/Ctrl + B I U Z K.
- **Đồng bộ giá trị từ ngoài:** `sync()` bỏ qua giá trị cũ về muộn do chính trình soạn vừa phát ra (React vẽ muộn khi gõ nhanh), tránh nạp lại tài liệu làm mất con trỏ.
- `labels` (`richLabels`) có chữ tiếng Việt / tiếng Anh cho giao diện dựng ngoài.
- Test E2E: `e2e/rich.spec.ts` chạy trên `playground/rich.html` (Chromium, Firefox, WebKit). Test giao diện nằm ở admin CMS (`admin/e2e/rich-text.spec.ts`).

## Bảng, mạng xã hội (1.13)

Ứng dụng dùng Vite và tiền xử lý TipTap lồng trong gói (`optimizeDeps.include: ["@ecomcx/ecomweb-editor > @tiptap/pm/state", …]`) cần có cả `pm/view` (trình soạn tạo decoration).

Bảng có `footer` (hàng cuối là chân bảng — `<tfoot>` trên website) và `fixed` (cố định độ rộng cột): nút "Hàng chân bảng" trên thanh công cụ khối, ô tích trong tab Khối. Khối mạng xã hội có `showLabels` (website hiện biểu tượng SVG, bật để kèm tên).

## Mẫu (1.12)

Trình chèn có tab **Mẫu**: đoạn nội dung dựng sẵn theo nhóm (ảnh bìa, tính năng, kêu gọi hành động, bảng giá, cảm nhận, hỏi đáp, liên hệ…) có xem trước thu nhỏ, tìm không dấu, bấm để chèn (chép khối — sửa tự do). Nguồn: `registerCorePatterns(locale)` (mẫu lõi, dựng bằng bộ khối cơ bản), `registerPattern({ name, title, category, description?, keywords?, content })` (theme / plugin / ứng dụng). `insertPattern(editor, pattern)`, `patternNodes(pattern)`.

## Biến thể, neo, class, preset (1.11)

Mọi khối có thuộc tính `blockStyle` (class `ecx-is-…`), `anchor` (id), `className`. `BlockInspector` nhận `presets` (preset của theme — bảng màu, cỡ chữ, khoảng cách, phông trong tab Kiểu dáng) và `blockStyles` (biến thể của theme theo loại khối; cộng với biến thể có sẵn `CORE_BLOCK_STYLES`); tab Cài đặt có mục Nâng cao (neo HTML, class CSS riêng). `<Editor presets>` áp biến `--ecx-*` vào vùng soạn — cùng giá trị với website.

**Ẩn bớt ô của bảng tinh chỉnh** (1.44): nơi dùng editor chọn mục / ô nào hiện mà không phải sửa editor. `host.controls.hide` ẩn cho cả trình soạn, `supports.hideControls` ẩn cho một loại khối; hai danh sách cộng lại, không khai thì hiện đủ. Mã ổn định, không theo ngôn ngữ — danh sách ở `STYLE_CONTROL_IDS` (mục: `typography`, `color`, `background`, `overlay`, `spacing`, `structure`, `border`, `place`, `transform`, `backdrop`, `sticky`, `audience`, `schedule`, `customCss`, `motion`, `visibility`, `advanced`; ô: `writingMode`, `textGradient`, `linkHover`, `zIndex`, `anchor`, `className`…). Ẩn mã mục thì ẩn cả mục; giá trị khối đã có được giữ nguyên.

```tsx
<EditorProvider host={{ controls: { hide: ["overlay", "customCss", "audience", "schedule", "zIndex"] } }} …>
registry.register({ name: "acme/card", …, supports: { style: ["color", "spacing"], hideControls: ["margin"] } });
```

## Bộ khối cơ bản (1.10)

Có sẵn ở mọi trình soạn (`registerBasicBlocks("en")` để đổi nhãn): mục lục, ảnh bìa (ảnh nền + lớp phủ + nội dung), ảnh + chữ, nhóm nút, khoảng trống, trích dẫn nổi bật, chi tiết (thu gọn), HTML tuỳ chỉnh (trình soạn chỉ hiện mã nguồn, không chạy), mạng xã hội (sửa link ngay trong khối), văn bản định dạng sẵn (giữ khoảng trắng, Enter xuống dòng trong khối). Chèn bảng hỏi số cột × số hàng. Form cài đặt khối có điều khiển `media` (chọn ảnh từ nguồn media của Editor). Slash menu nhận nhiều từ ("/dinh dang").

## Tab Kiểu dáng (1.9)

`<BlockInspector editor={…} device={…} onDeviceChange={…} />` có hai tab **Cài đặt / Kiểu dáng**. Tab Kiểu dáng ghi `attrs.style` (@ecomcx/ecomweb-content): Kiểu chữ (phông preset, cỡ S/M/L/XL/2XL hoặc tuỳ chỉnh, độ đậm + nghiêng, giãn dòng, giãn cách ký tự, trang trí, viết hoa, căn chữ), Màu (chữ, nền — preset của theme hoặc màu tuỳ chỉnh), Kích thước & khoảng cách (padding/margin một giá trị hoặc 4 cạnh, khoảng cách khối con, rộng, rộng tối đa, cao tối thiểu), Viền & bo góc, Hiển thị (ẩn theo khổ). Chọn khổ màn hình (máy tính / máy tính bảng / điện thoại) → giá trị theo khổ sửa cho khổ đó, khổ chưa đặt hiện giá trị kế thừa. Menu ⋮ mỗi mục bật/tắt điều khiển (nhớ trong trình duyệt) + đặt lại. Giá trị sai báo đỏ, không lưu. Trình soạn hiện kiểu dáng ngay (cùng CSS với website); mọi khối có thuộc tính `style` (`BlockStyleAttr`).

## Thanh công cụ khối (1.8)

Bấm vào khối → thanh nổi phía trên khối: loại khối (đoạn văn, tiêu đề, danh sách, trích dẫn, khối mã — bấm để đổi loại), kéo, lên/xuống, nút riêng theo khối (căn chữ, thụt danh sách, đậm/nghiêng/liên kết, ảnh: cỡ/căn lề/alt/chú thích/thay ảnh, bảng: thêm/bớt hàng cột/hàng tiêu đề/xoá), menu ⋮ (thêm khối phía trên/dưới, nhân bản, chọn khối cha, xoá). Ẩn khi đang gõ, hiện lại khi rê chuột hoặc bấm. `role="toolbar"`, class `cms-ed-blockbar`.

## Kéo chỉnh trên khung (1.14)

Con trỏ trong bộ cột → thanh kéo ở khe giữa hai cột đổi độ rộng (`column.width`, %). Chọn cả khối bố cục (nhóm, ảnh bìa, bộ cột, cột, hộp lưu ý, ảnh + chữ, thu gọn, trích dẫn nổi bật) → kéo 4 cạnh đổi khoảng đệm, ghi vào `style.padding` theo từng cạnh ở khổ đang chọn trong tab Kiểu dáng (máy tính → `base`, máy tính bảng / điện thoại → `tablet` / `mobile`). Class `cms-ed-colhandle`, `cms-ed-padhandle`.

## Khối động (1.7)

```tsx
import { registerDynamicBlocks } from "@ecomcx/ecomweb-editor";
registerDynamicBlocks("vi");                // một lần; node của khối động (@ecomcx/ecomweb-content DYNAMIC_NODES) có mặt ở mọi trình soạn
<Editor dynamicBlocks … />                  // chỉ trình soạn này cho chèn (nhóm "Giao diện" trong trình chèn và slash menu)
```

Mỗi khối hiện thành khung có tên + dòng tóm tắt (vị trí menu, phần dùng chung, nguồn danh sách bài); cài đặt sinh từ thuộc tính. `query` chèn vào có sẵn `postTemplate` (tiêu đề + sapo) và `pagination`. `registerBlock` có thêm `initialContent` cho khối chứa khối khác.

## Ngôn ngữ giao diện

Có sẵn `vi` và `en`. Chữ không nằm trong mã mà trong `src/locales/<mã>/` — mỗi nhóm một file (`v2`, `legacy`, `controls`, `blocks`, `hints`, `patterns`…). Thêm ngôn ngữ **không cần sửa trình soạn**:

```ts
import { registerLocale } from "@ecomcx/ecomweb-editor/v2";     // hoặc từ "@ecomcx/ecomweb-editor"
registerLocale("ja", { v2: { editor: "コンテンツエディター", addBlock: "ブロックを追加" }, motion: { title: "モーション" } });
// <EditorProvider lang="ja" …>  /  <Editor …> dùng nhãn: labelsLegacy("ja")
```

- Chỉ cần dịch phần muốn dịch: khoá thiếu rơi về ngôn ngữ gốc (`pt-BR` → `pt`) rồi tiếng Anh. Gọi `registerLocale` nhiều lần để bổ sung.
- Muốn có sẵn trong gói: sao chép thư mục `src/locales/vi/` thành `src/locales/xx/`, dịch, rồi đăng ký ở `src/i18n/index.ts`. `en/` bị kiểm đủ khoá lúc biên dịch; `test/i18n.test.ts` kiểm `vi` khớp `en` (cùng khoá, cùng chỗ thay `{n}`).
- Nhóm `blockTitles`, `blockDesc`, `hints`, `attrs` dùng khoá theo tên khối / thuộc tính; `patterns`, `patternLib` là chữ giữ chỗ của mẫu có sẵn.
- `viLabels`, `enLabels`, `viV2`, `enV2` vẫn dùng được; thêm `labelsLegacy(lang)`, `labelsV2(lang)` cho ngôn ngữ bất kỳ.

## Đổi màu

```css
.cms-editor, .cms-ed-slash, .cms-ed-bubble { --cms-ed-accent: #e11d48; --cms-ed-panel: #0b0b0d; --cms-ed-fg: #fafafa; }
```

Vùng soạn có class `ecx-content` → bảng, danh sách, trích dẫn, khối bố cục dùng chung giao diện nền với website (`@ecomcx/ecomweb-content/style.css`, `@layer ecx-content`). Ứng dụng có CSS reset trong layer (Tailwind) khai báo `@layer ecx-content;` sau các layer của mình để nền thắng reset.

## Thêm khối (plugin)

```tsx
import { Node } from "@tiptap/core";
import { registerEditorExtension } from "@ecomcx/ecomweb-editor";
import { Star } from "lucide-react";

const Callout = Node.create({ name: "callout", group: "block", content: "inline*", parseHTML: () => [{ tag: "aside" }], renderHTML: () => ["aside", 0] });

registerEditorExtension({
  name: "my-plugin",
  extensions: [Callout],
  insertItems: [{ key: "callout", title: "Hộp lưu ý", hint: "Khung nổi bật", icon: Star, keywords: "luu y callout",
    run: (editor, range) => editor.chain().focus().deleteRange(range!).insertContent({ type: "callout" }).run() }],
});
```

## Khung soạn kiểu WordPress
Khung soạn là khung phẳng riêng (cột `host.contentWidth`, mặc định 820px, căn giữa). Theme đưa CSS riêng cho khung soạn qua `host.canvasStyles` (nạp nguyên văn, như `add_editor_style` của WordPress; không khai thì dùng nền mặc định: font hệ thống, giãn dòng 1.65); `host.canvasWrapper` đã bỏ (bị bỏ qua), layout của html/body theme bị vô hiệu.

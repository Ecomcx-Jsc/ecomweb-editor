import type { StylePresets } from "@ecomcx/ecomweb-content";
import type { MediaProvider } from "../../shared/types";
import type { BNode } from "./model";

/**
 * Mọi thứ trình soạn cần từ ứng dụng nhúng — trình soạn không gọi API của CMS nào.
 * Dự án khác chỉ cần viết lại lớp này (thư viện ảnh, chỗ lưu tài liệu lồng nhau…).
 */
/** Kết quả tìm trang / bài viết để chèn link. */
export interface LinkHit { title: string; url: string; /** nhãn loại nội dung (Trang, Bài viết, Sản phẩm…) */ type?: string }

export interface EditorHost {
  /** Ngôn ngữ của NỘI DUNG đang soạn (vd "vi", "en") → `<html lang>` của khung soạn (WCAG 3.1.1). Không có → ngôn ngữ giao diện trình soạn. */
  contentLang?: string;
  /** Múi giờ IANA của website (vd "Asia/Ho_Chi_Minh") — chỉ để ghi chú dưới ô ngày giờ; không có → hiện múi giờ của máy. */
  timezone?: string;
  /** Tìm trang / bài viết của website để chèn link (gõ vài ký tự là gợi ý, như WordPress). Không có → chỉ nhập URL. `query` rỗng → các mục mới nhất. */
  searchLinks?(query: string): Promise<LinkHit[]>;
  /** Thư viện media (không có → nhập URL). */
  media?: MediaProvider;
  /**
   * Tài liệu lồng trong tài liệu đang sửa: phần dùng chung (header/footer), mẫu đồng bộ, nội dung bài trong template.
   * `kind` + `ref` lấy từ thuộc tính khối (templatePart.slug, syncedPattern.ref…).
   */
  documents?: DocumentHost;
  /** Dữ liệu thật cho khối động (tên website, menu, bài mẫu…) — không có thì khối động hiện tên khối. */
  dynamic?: DynamicData;
  /** Khung soạn: CSS do theme khai cho trình soạn (theme.json › editorStyles; nội dung CSS hoặc URL), nạp nguyên văn sau CSS nền + preset. */
  canvasStyles?: Array<string | { css: string }>;
  /** @deprecated Không còn dùng (khung soạn kiểu WordPress: khung phẳng riêng, theme chỉ cho chữ/màu). Giữ prop để SDK cũ không vỡ; bị bỏ qua. */
  canvasWrapper?: Array<{ tag: string; attrs?: Record<string, string> }>;
  /** Khung soạn: bề rộng đọc của cột nội dung (vd "720px", "65ch"), căn giữa. Mặc định 820px. */
  contentWidth?: string;
  /** true = `contentWidth` là cột chữ THẬT của website (theme / Kiểu giao diện khai): khung soạn không trừ gutter của nó vào cột (khung hẹp hơn cột thì co như website) và luôn giữ cột (không bỏ cột theo heuristic). Không đặt = cột mặc định của trình soạn (có gutter 1rem). */
  contentWidthDeclared?: boolean;
  /** @deprecated Tên cũ của contentWidth. */
  contentMaxWidth?: string;
  /** Class thêm cho vùng nội dung của khung soạn (vd "prose max-w-none") — như phần tử nội dung trên website. */
  canvasContentClass?: string;
  /** Class của phần tử template trên website (vd "ecx-template ecx-template-single"): gốc khung soạn khi hiện cả template; `canvasContentClass` chỉ ở khối Nội dung bài. */
  canvasTemplateClass?: string;
  /** Class thật của <h1> tiêu đề bài trên website (vd "text-4xl font-bold leading-tight") — theme Tailwind khai để ô tiêu đề đo đúng cỡ chữ. Không có → đo <h1> trần, thiếu kiểu thì dự phòng 2em/700. */
  titleClassName?: string;
  /** Breakpoint của khổ điện thoại / máy tính bảng (px, mặc định 480 / 782 như WordPress); theme đè được. Khung soạn vẽ khổ không vượt breakpoint này để media query bật đúng. */
  breakpoints?: { mobile?: number; tablet?: number };
  /** Mở nơi sửa menu của một vị trí (khối Menu đang chọn hiện nút "Sửa menu"). Không có → không hiện nút. */
  editMenu?(location: string): void;
  /**
   * Mở trang quản trị để nhập dữ liệu còn thiếu của khối giao diện (ô giữ chỗ cam): "menus" (tạo / chọn menu), "customize" (logo, tên
   * website), "newPost" (viết bài đầu tiên; args.postType). Không có → không hiện nút.
   */
  openAdmin?(target: "menus" | "customize" | "settings" | "newPost", args?: Record<string, string>): void;
  /** Đặt logo cho cả website từ ô thả logo của khối Logo (trả về khi đã lưu). Không có → ô thả logo chỉ có nút mở Tuỳ biến. */
  setSiteLogo?(item: import("../../shared/types").MediaItem): Promise<void>;
  /**
   * Website vẽ giúp một khối (nút nội dung dạng JSON như khi lưu) bằng code + CSS của theme → HTML. null = không vẽ được
   * (trình soạn dùng giao diện của mình). Dùng cho khối có `serverRender` (khối động, khối plugin/theme không có `edit`).
   */
  renderBlock?(node: { type: string; attrs?: Record<string, unknown>; content?: unknown[] }): Promise<string | null>;
  /**
   * Hỏi người dùng có cho website tải nội dung từ nguồn ngoài này không (khung nhúng, font…). Trình quản trị hiện cửa sổ xác nhận và,
   * nếu đồng ý, thêm nguồn vào chính sách bảo mật (CSP) của website. Trả true = được phép (đã có sẵn hoặc vừa đồng ý), false = từ chối.
   * Không có → trình soạn cho nhúng luôn (website sẽ chặn nếu nguồn chưa được phép).
   */
  allowSource?(req: { directive: "frame-src" | "style-src" | "font-src" | "script-src" | "img-src" | "media-src" | "connect-src"; origin: string }): Promise<boolean>;
  /** Nơi đang soạn: "template" = template / phần dùng chung của theme (chèn được khối riêng của theme); mặc định = nội dung bài. */
  scope?: "template" | "content";
  /** Chỉ cho thử nghiệm / playground: hiện cả khối cũ đã gộp (người dùng thật không bao giờ thấy). */
  showAllBlocks?: boolean;
  /** Preset của theme (biến --ecx-*). */
  presets?: StylePresets;
  /**
   * Ẩn mục / ô của bảng tinh chỉnh cho cả trình soạn (vd trang soạn thư bỏ lớp phủ, CSS riêng). Mã: STYLE_CONTROL_IDS (ui/style-supports).
   * Ẩn mã mục → ẩn cả mục. Không khai → hiện đủ. Giá trị khối đã có không bị xoá.
   */
  controls?: { hide?: readonly string[] };
  /**
   * v3: kiểu đặt sẵn + mặc định khi chèn của từng loại khối (toàn website). `save` không có = người dùng không có quyền lưu (chỉ chọn kiểu).
   * Dạng dữ liệu: core/block-presets BlockPresetMap.
   */
  blockPresets?: { load(): Promise<Record<string, unknown>>; save?(map: Record<string, unknown>): Promise<Record<string, unknown>> };
  /** Chữ "%khoá%" của plugin → chữ theo ngôn ngữ. */
  translate?(text: string): string;
  /**
   * "Tạo mẫu" từ các khối đang chọn: ứng dụng hỏi tên / nhóm / đồng bộ rồi lưu. Trả về mẫu đã tạo (đồng bộ → các khối được
   * thay bằng tham chiếu tới mẫu), null = huỷ. Không có → ẩn lệnh.
   */
  /**
   * Lựa chọn cho ô cài đặt của khối (vị trí menu, loại bài, phân loại, chuyên mục / thẻ, phần dùng chung, cỡ ảnh) — dữ liệu
   * thật của website. Không có → ô gõ tay.
   */
  choices?(kind: ChoiceKind, args?: Record<string, string>): Promise<Choice[]> | Choice[];
  /** Bài thật cho "Danh sách bài" theo thiết lập của khối (soạn thấy đúng bài sẽ hiện). Không có → dynamic.posts. */
  queryPosts?(query: QueryArgs): Promise<DynamicPost[]>;
  createPattern?(content: SavedContent): Promise<{ ref: number; synced: boolean } | null>;
  /**
   * Trợ lý AI (ứng dụng gọi nhà cung cấp, trình soạn chỉ gửi chữ và nhận chữ). Không có → không hiện menu AI.
   * `task`: rewrite | shorten | expand | fix | summarize | translate | custom. Lỗi: ném Error có thông báo cho người dùng.
   */
  /** Báo ngắn cho người dùng (toast của ứng dụng). Không có → trình soạn dùng hộp thoại của trình duyệt. */
  notify?(message: string, tone?: "info" | "success" | "error"): void;
  ai?: {
    run(task: string, text: string, opts?: { language?: string; instruction?: string; signal?: AbortSignal; onText?: AiStreamText }): Promise<string>;
    /** Viết nội dung mới theo yêu cầu; `nodes` là khối dạng lưu (tiêu đề, danh sách…) — có thì chèn đúng khối, không thì tách `text` thành đoạn văn. */
    write?(prompt: string, opts?: { signal?: AbortSignal; onText?: AiStreamText }): Promise<{ text: string; nodes?: unknown[] }>;
    /** Mô tả (alt) cho ảnh trong thư viện media; không có = khối Ảnh không hiện nút AI. */
    altText?(mediaId: number, language?: string): Promise<string>;
  };
}

/**
 * Stream chữ của AI (không bắt buộc): gọi với TOÀN BỘ chữ đã nhận sau mỗi mẩu (markdown với `write`), "" = bắt đầu lại.
 * Trình soạn vẽ ngay tại chỗ để người dùng thấy AI đang viết; kết quả cuối vẫn là giá trị trả về của run / write.
 */
export type AiStreamText = (text: string) => void;

/** Nội dung lưu (ContentDoc của @ecomcx/ecomweb-content). */
export interface SavedContent { version: number; blocks: Array<{ type: string; data: unknown; id?: string }> }

export interface NestedDocRef {
  kind: string;
  ref: unknown;
}
export interface LoadedDoc {
  title?: string;
  /** Cây `doc` của định dạng lưu (RichNode) hoặc ContentDoc. */
  content: unknown;
  /** Người dùng không có quyền sửa → chỉ xem. */
  readOnly?: boolean;
}
export interface DocumentHost {
  /** Định danh tài liệu trong store (mặc định `${kind}:${ref}`). */
  idOf?(ref: NestedDocRef): string;
  load(ref: NestedDocRef): Promise<LoadedDoc | null>;
  /** Lưu một tài liệu lồng (trình soạn gọi cho từng tài liệu có thay đổi khi bấm Lưu). `content` là ContentDoc chuẩn. */
  save?(ref: NestedDocRef, blocks: BNode[], content: SavedContent): Promise<void>;
}

export type DynamicPost = { title?: string; date?: string; author?: string; excerpt?: string; image?: string | null; terms?: string[]; /** Chuyên mục đầu tiên (breadcrumb như website); không có = bài/trang không thuộc chuyên mục nào. */ category?: string; comments?: number; link?: string; /** Nội dung đã lưu của bài (ContentDoc) — khối "Nội dung bài" trong template vẽ nội dung thật thay vì khung giữ chỗ. */ content?: unknown };

/** Thiết lập của khối "Danh sách bài" (attrs của query). */
export interface QueryArgs { inherit: boolean; postType: string; perPage: number; category?: string; tag?: string; taxonomy?: string; term?: string; orderBy: string; order: "asc" | "desc" }

export type ChoiceKind = "menuLocation" | "postType" | "taxonomy" | "term" | "templatePart" | "imageSize" | "post" | "author";
export interface Choice { value: string; label: string }

export interface DynamicData {
  site?: { title?: string; tagline?: string; logo?: string | null };
  menus?: Record<string, Array<{ title: string; url?: string }>>;
  post?: DynamicPost;
  /** Trang lưu trữ mẫu (tiêu đề, mô tả chuyên mục) cho khối Tiêu đề trang lưu trữ / Mô tả chuyên mục. */
  archive?: { title?: string; description?: string };
  /** Bài mẫu cho "Danh sách bài" khi không có queryPosts. */
  posts?: DynamicPost[];
  languages?: string[];
}

export const docIdOf = (host: EditorHost, ref: NestedDocRef) => host.documents?.idOf?.(ref) ?? `${ref.kind}:${String(ref.ref)}`;

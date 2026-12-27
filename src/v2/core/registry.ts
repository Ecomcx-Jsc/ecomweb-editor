import type { BlockAttrSpec, BlockDefinition, RichNode } from "@ecomcx/ecomweb-content";
import { blockDefaults } from "@ecomcx/ecomweb-content";
import type { ComponentType, HTMLAttributes, ReactNode, Ref } from "react";
import { inlineNodes } from "./markdown";
import { kindOf, makeBlock, setBlockKind, setInlineType, type BlockKind, type BNode } from "./model";
import { setStructureRule, type StructureRule } from "./structure";
import type { V2Labels } from "../labels";

/**
 * Định nghĩa khối của trình soạn v2. Phần dữ liệu (tên, thuộc tính) trùng với defineBlock của ecomweb-content;
 * phần giao diện (edit) vẽ khối ngay trên khung soạn với đúng markup của website.
 */
export interface BlockEditProps {
  block: BNode;
  attrs: Record<string, any>;
  setAttrs(attrs: Record<string, unknown>): void;
  /** Props phải gắn vào phần tử gốc của khối (chọn, viền, kéo thả, class kiểu dáng). Không bọc thêm thẻ. */
  blockProps: BlockProps;
  selected: boolean;
  /** Chế độ sửa của tài liệu chứa khối. */
  editable: boolean;
  labels: V2Labels;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type BlockProps = HTMLAttributes<HTMLElement> & { ref: Ref<any>; "data-ecx-block": string; "data-type": string };

export type BlockCategory = "text" | "media" | "design" | "widgets" | "theme" | "embed" | (string & {});

export interface BlockVariation {
  name: string;
  title: string;
  description?: string;
  icon?: ComponentType<{ className?: string }>;
  keywords?: string;
  attrs?: Record<string, unknown>;
  /** Tạo khối của biến thể (mặc định create của khối với attrs). */
  create?(): BNode;
  /** Khối mẫu cho thẻ xem trước (mặc định create). */
  example?(): BNode;
  /** Hiện trong thư viện khối bằng tên riêng (vd "Hàng ngang") thay vì "tên khối + tên biến thể". */
  standalone?: boolean;
  /** Ô cũ đã gộp vào khối cha (ô chọn bố cục / kiểu): ẩn khỏi bảng chèn, chỉ hiện khi host.showAllBlocks. */
  legacy?: boolean;
  /** Biến thể đang áp dụng cho khối này (hiện tên/biểu tượng đúng biến thể). */
  isActive?(attrs: Record<string, any>): boolean;
}

export interface BlockTransform {
  /** Loại khối đích (hiện trong menu "Đổi loại khối"). */
  to: string;
  title?: string;
  /** Nhận các khối đang chọn (cùng loại), trả về khối thay thế; null = không đổi được. */
  convert(blocks: BNode[]): BNode[] | null;
  /** Áp dụng được cho nhiều khối cùng lúc. */
  multiple?: boolean;
}

/** Thẻ thông tin nằm trong chữ (mã đơn hàng trong mẫu thư…): trên khung soạn là nút, AI đọc và viết bằng chữ, ví dụ `{{order.number}}`. */
export interface InlineToken {
  type: string;
  /** Cách viết thẻ bằng chữ; biểu thức có cờ `g`. */
  pattern: RegExp;
  text(node: RichNode): string;
  parse(match: RegExpMatchArray): RichNode;
  /** Thẻ này có thật trong tài liệu không; không khai = thẻ nào cũng nhận. */
  known?(node: RichNode): boolean;
}

export interface BlockType {
  name: string;
  /** Khối quen thuộc mà khối này đóng vai (vd khối tiêu đề của mẫu thư: "heading"), để lệnh nói tên chung vẫn ra đúng khối của tài liệu. */
  like?: string;
  title: string;
  description?: string;
  icon?: ComponentType<{ className?: string }>;
  category?: BlockCategory;
  /** Nguồn khối: lõi (mặc định) hoặc plugin đăng ký — hiện ở thẻ xem trước. */
  source?: "core" | "plugin";
  /** Từ khoá tìm (không dấu). */
  keywords?: string;
  /** Tên khác (vd tên tiếng Việt cũ) — tìm bằng tên này vẫn ra khối ở hạng như tên chính. */
  aliases?: string[];
  kind: BlockKind;
  /** Tên hiện ở bảng bên phải / đường dẫn theo thuộc tính (vd Nhóm rộng hết trang có khung nội dung là "Section"); undefined → dùng `title`. */
  titleOf?(attrs: Record<string, unknown>): string | undefined;
  /** Thuộc tính gắn dữ liệu được (attrs.bindings) — khối lõi: CORE_BINDABLE. */
  bindable?: string[];
  attributes?: Record<string, BlockAttrSpec>;
  /** Luật cấu trúc (chứa gì, nằm trong gì). */
  structure?: StructureRule;
  /** Ẩn khỏi trình chèn (khối con như column, listItem). */
  hidden?: boolean;
  /** Khối của theme: chỉ hiện trong trình chèn khi soạn template / phần dùng chung (host.scope = "template"). */
  templateOnly?: boolean;
  /** Tạo khối mới khi chèn (mặc định: thuộc tính mặc định + nội dung tối thiểu). */
  create?(attrs?: Record<string, unknown>): BNode;
  /** Khối MẪU có dữ liệu đẹp cho thẻ xem trước ở bảng chèn (như `example` của block.json WordPress). Không có → dùng create(). */
  example?(): BNode;
  /** Vẽ trên khung soạn. Không có → khung chung (tên khối + tóm tắt thuộc tính). */
  edit?: ComponentType<BlockEditProps>;
  /**
   * Khối hiển thị (không gõ chữ bên trong) mà trình soạn không biết vẽ — khối của plugin/theme chỉ có renderer ở website: khung soạn nhờ
   * website vẽ bằng chính code + CSS của theme khi ứng dụng nhúng có `host.renderBlock`. Khối lõi giữ cách vẽ của trình soạn (như WordPress:
   * ServerSideRender chỉ cho khối động của plugin). `edit` chỉ dùng khi đang tải / website không vẽ được / khối nằm trong vòng lặp bài.
   */
  serverRender?: boolean;
  /** Khối `serverRender`: đang chọn thì vẽ `edit` (ô giữ chỗ để nhập), bỏ chọn mới hiện bản website vẽ. */
  editWhenSelected?: boolean;
  /** Thanh công cụ riêng của khối (chèn vào thanh công cụ nổi). */
  toolbar?: ComponentType<BlockEditProps>;
  /**
   * Công cụ hiện trên thanh công cụ khi đang thao tác BÊN TRONG khối này (gõ trong ô bảng → công cụ bảng,
   * trong cột → thêm cột). `ancestor` là khối này, `currentId` là khối đang thao tác.
   */
  contextToolbar?: ComponentType<{ ancestor: BNode; currentId: string }>;
  /** Bảng cài đặt riêng (ngoài form tự sinh). */
  inspector?: ComponentType<BlockEditProps>;
  /** Thuộc tính mà `inspector` tự vẽ ô: form tự sinh bỏ qua, AI vẫn đọc và chỉnh được như người dùng. */
  inspectorAttributes?: Record<string, BlockAttrSpec>;
  variations?: BlockVariation[];
  transforms?: BlockTransform[];
  /** Khối chữ: Enter xuống dòng trong khối thay vì tách khối (mã nguồn). */
  multiline?: boolean;
  /** Khối chữ: không cho định dạng chữ. */
  plain?: boolean;
  /** Khối chữ: chữ gợi ý khi trống. */
  placeholder?: string | ((labels: V2Labels) => string);
  /** style: false = không có tab Kiểu dáng; mảng nhóm ("typography", "color", "background"…) = chỉ hiện các nhóm đó (xem ui/style-supports.ts). */
  supports?: { style?: boolean | string[]; anchor?: boolean; className?: boolean; blockStyle?: boolean; align?: boolean;
    /** Ẩn mục / ô của bảng tinh chỉnh cho riêng loại khối này (cộng với host.controls.hide). Mã: STYLE_CONTROL_IDS. */
    hideControls?: readonly string[] };
  /** Tóm tắt một dòng (cây khối, khung chung). */
  summary?(attrs: Record<string, any>): string | undefined;
  /** Bố cục chọn sẵn (thẻ có hình thu nhỏ): hiện ngay sau khi chèn từ bảng chèn và ở đầu bảng phải. */
  layouts?: BlockLayout[];
  /** false = chỉ hiện lưới bố cục ở bảng phải, không bật ô chọn ngay sau khi chèn (khối nhỏ, bố cục đổi nhẹ). Mặc định: bật. */
  layoutsOnInsert?: boolean;
  /** Điều kiện hiện lưới bố cục ở bảng phải theo thuộc tính (vd thanh tiến độ chỉ hiện với shape bar). Mặc định: luôn hiện. */
  layoutsWhen?: (attrs: Record<string, any>) => boolean;
  /** Thuộc tính chỉ chỉnh bằng thẻ bố cục (mọi giá trị đều có thẻ): ẩn ô chọn trùng ở dưới để một việc chỉ có một chỗ chỉnh. */
  layoutOwns?: string[];
}

/** Một bố cục chọn sẵn của khối: áp `attrs` lên khối; `thumb` là bản vẽ thu nhỏ (xem ui/variation-picker). */
export interface BlockLayout {
  id: string; label: string; attrs: Record<string, unknown>; thumb: ReactNode;
  /**
   * Mẫu dựng sẵn: tạo khối kèm nội dung, chỉ dùng lúc chèn (không áp lên khối đã có, để không đè chữ của người dùng).
   * Không truyền `fill` = nội dung mẫu để người dùng sửa; có `fill` (trợ lý AI) = chỉ những gì được đưa, thiếu phần nào bỏ phần đó.
   */
  create?(fill?: TemplateFill): TemplateSpec;
}
export interface TemplateSpec { type: string; attrs?: Record<string, unknown>; text?: string; children?: TemplateSpec[] }
export interface TemplateItem { title?: string; text?: string; src?: string; alt?: string; button?: string; href?: string }
export interface TemplateFill { eyebrow?: string; title?: string; text?: string; src?: string; alt?: string; submitText?: string; triggerText?: string; buttons?: Array<{ text: string; href?: string }>; items?: TemplateItem[] }

/** Khối thật của một mẫu, với nội dung mẫu. */
export function templateBlock(layout: BlockLayout): BNode {
  const make = (s: TemplateSpec): BNode => makeBlock(s.type, s.attrs, s.children ? s.children.map(make) : s.text);
  return make(layout.create!());
}
/** Bố cục chỉ đổi cách trình bày: dùng được cho khối đã có nội dung. */
export const styleLayouts = (type: BlockType | undefined) => (type?.layouts ?? []).filter((l) => !l.create);

export class BlockTypeRegistry {
  private types = new Map<string, BlockType>();
  private tokens = new Map<string, InlineToken>();
  private listeners = new Set<() => void>();
  /** Mục / ô nơi dùng ẩn khỏi mọi khối (host.controls.hide): người không thấy thì AI cũng không. */
  hideControls?: readonly string[];
  private version = 0;

  register(type: BlockType) {
    this.types.set(type.name, type);
    if (kindOf(type.name) !== type.kind) setBlockKind(type.name, type.kind);
    if (type.structure) setStructureRule(type.name, type.structure);
    this.changed();
  }
  unregister(name: string) { if (this.types.delete(name)) this.changed(); }
  get(name: string): BlockType | undefined { return this.types.get(name); }
  /** Tên khối quen thuộc → loại khối tài liệu này thật sự dùng. */
  typeFor(name: string): string {
    const own = this.types.get(name);
    return own && !own.hidden ? name : this.all().find((t) => t.like === name)?.name ?? name;
  }
  /** Vai của khối: khối quen thuộc mà nó tương đương, không khai thì là chính nó. */
  roleOf(name: string): string { return this.types.get(name)?.like ?? name; }

  setInlineToken(token: InlineToken) { setInlineType(token.type, token.text); this.tokens.set(token.type, token); this.changed(); }
  isToken(type: string): boolean { return this.tokens.has(type); }
  knowsToken(node: RichNode): boolean { return this.tokens.get(node.type)?.known?.(node) ?? true; }
  /** Chữ có định dạng (cách viết Markdown) → nội dung khối, thẻ thông tin thành nút. */
  inlineNodes(src: string): RichNode[] { return this.tokenText(inlineNodes(src)); }
  /** Chỉ tách thẻ thông tin, không đọc định dạng. */
  tokenText(from: string | RichNode[]): RichNode[] {
    return [...this.tokens.values()].reduce<RichNode[]>((nodes, token) => nodes.flatMap((node) => {
      if (node.type !== "text" || !node.text) return [node];
      const out: RichNode[] = [];
      let last = 0;
      for (const m of node.text.matchAll(token.pattern)) {
        if (m.index > last) out.push({ ...node, text: node.text.slice(last, m.index) });
        out.push({ ...token.parse(m), ...(node.marks && { marks: node.marks }) });
        last = m.index + m[0].length;
      }
      return last ? [...out, ...(last < node.text.length ? [{ ...node, text: node.text.slice(last) }] : [])] : [node];
    }), typeof from === "string" ? [{ type: "text", text: from }] : from);
  }
  all(): BlockType[] { return [...this.types.values()]; }
  subscribe = (l: () => void) => { this.listeners.add(l); return () => { this.listeners.delete(l); }; };
  getVersion = () => this.version;
  private changed() { this.version++; this.listeners.forEach((l) => l()); }

  /** Tạo khối mới của loại `name` (có nội dung tối thiểu). */
  create(name: string, attrs?: Record<string, unknown>): BNode {
    const t = this.types.get(name);
    if (t?.create) return t.create(attrs);
    const defaults = t?.attributes ? Object.fromEntries(Object.entries(t.attributes).filter(([, s]) => s.default !== undefined).map(([k, s]) => [k, s.default])) : {};
    const kind = t?.kind ?? kindOf(name);
    return makeBlock(name, { ...defaults, ...attrs }, kind === "container" ? [makeBlock(this.typeFor("paragraph"))] : undefined);
  }

  /** Khối mẫu để xem trước (example của khối, không có thì create). */
  example(name: string): BNode {
    const t = this.types.get(name);
    if (t?.example) { try { return t.example(); } catch { /* ví dụ hỏng → create */ } }
    return this.create(name);
  }

  /** Khối của plugin khai báo bằng defineBlock (ecomweb-content) → khối v2 với khung chung + form tự sinh. */
  registerDefinition(def: BlockDefinition, extra: Partial<BlockType> = {}) {
    const kind: BlockKind = def.content === "inline" ? "text" : def.content === "blocks" ? "container" : "atom";
    const ex = (def as { example?: { attributes?: Record<string, unknown>; text?: string } }).example;
    this.register({
      ...(ex ? { example: () => makeBlock(def.name, { ...blockDefaults(def), ...ex.attributes }, kind === "text" ? ex.text ?? "" : kind === "container" ? [makeBlock("paragraph", {}, ex.text ?? "")] : undefined) } : {}),
      name: def.name, title: def.title, description: def.description, category: def.category ?? "widgets", keywords: def.keywords,
      kind, attributes: def.attributes,
      create: (attrs) => makeBlock(def.name, { ...blockDefaults(def), ...attrs }, kind === "container" ? [makeBlock("paragraph")] : undefined),
      ...extra,
    });
  }
}

export type RenderChildren = (props?: { className?: string; orientation?: "vertical" | "horizontal" }) => ReactNode;

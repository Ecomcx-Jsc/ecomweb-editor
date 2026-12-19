import type { RichNode } from "@ecomcx/ecomweb-content";
import { htmlToRich, richToHtml } from "./clipboard";
import { fromRich, makeBlock, toRich, type BNode } from "./model";

interface BlockData {
  attrs?: BNode["attrs"];
  inline?: RichNode[];
  /** Khối chữ mà HTML giữ đủ định dạng: chữ chỉ nằm trong HTML (như WP), không chép vào chú thích. */
  rich?: 1;
  raw?: RichNode[];
  container?: boolean;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);
const isTyped = (value: unknown) => isRecord(value) && typeof value.type === "string" &&
  (value.attrs === undefined || isRecord(value.attrs));
const isRichList = (value: unknown): value is RichNode[] => Array.isArray(value) && value.every((node: unknown) =>
  isRecord(node) && isTyped(node) && (node.text === undefined || typeof node.text === "string") &&
  (node.marks === undefined || (Array.isArray(node.marks) && node.marks.every(isTyped))) &&
  (node.content === undefined || isRichList(node.content)));

const inlineHtml = (type: string, attrs: BNode["attrs"], inline: RichNode[]) =>
  richToHtml([{ type: ["heading", "codeBlock"].includes(type) ? type : "paragraph", attrs, content: inline }]);

export function blocksToCode(blocks: BNode[]): string {
  return blocks.map((block) => {
    const { type, attrs, inline, raw, content } = block;
    const { html, ...other } = attrs;
    const htmlBody = type === "customHtml" && !String(html ?? "").includes("<!-- /ecx:customHtml");
    const lossless = !!inline && sameRich(htmlToRich(inlineHtml(type, attrs, inline))[0]?.content ?? [], inline);
    const data: BlockData = {
      attrs: htmlBody ? other : attrs,
      ...(lossless ? { rich: 1 as const } : { inline }), raw, container: content ? true : undefined,
    };
    if (!Object.keys(data.attrs ?? {}).length) delete data.attrs;
    // Keep the JSON inside an HTML comment even when an attribute contains "-->".
    const json = JSON.stringify(data).replace(/--/g, "\\u002d\\u002d").replace(/</g, "\\u003c");
    const start = `<!-- ecx:${type}${json === "{}" ? "" : ` ${json}`}`;
    const body = type === "customHtml" ? (htmlBody ? String(html ?? "") : null)
      : inline ? inlineHtml(type, attrs, inline)
      : content ? blocksToCode(content) : null;
    return body === null ? `${start} /-->` : `${start} -->\n${body}\n<!-- /ecx:${type} -->`;
  }).join("\n\n");
}

const sameRich = (a: RichNode[], b: RichNode[]) => JSON.stringify(a) === JSON.stringify(b);

const htmlBlock = (html: string) => makeBlock("customHtml", { html });

export function blocksFromCode(source: string): BNode[] {
  const blocks: BNode[] = [];
  const tokens = /<!-- (\/?)ecx:([\w/.-]+)(?: ([^\r\n]*?))?-->/g;
  let end = 0;
  const loose = (until: number) => {
    const raw = source.slice(end, until).trim();
    if (raw) blocks.push(htmlBlock(raw));
  };
  for (let start = tokens.exec(source); start; start = tokens.exec(source)) {
    if (start[1]) continue;
    loose(start.index);
    const type = start[2];
    const descriptor = start[3]?.trim() ?? "";
    const selfClosing = descriptor.endsWith("/");
    let body: string | null = null;
    end = tokens.lastIndex;
    if (!selfClosing) {
      const open = [type];
      let matched = false;
      let nextBlock: number | undefined;
      let token: RegExpExecArray | null;
      while ((token = tokens.exec(source))) {
        if (open.at(-1) === "customHtml" && !(token[1] && token[2] === "customHtml")) continue;
        if (!token[1]) {
          nextBlock ??= token.index;
          if (!token[3]?.trim().endsWith("/")) open.push(token[2]);
        } else {
          if (open.pop() !== token[2]) break;
          if (!open.length) { matched = true; break; }
        }
      }
      if (!token || !matched) {
        end = nextBlock ?? (token ? tokens.lastIndex : source.length);
        blocks.push(htmlBlock(source.slice(start.index, end)));
        tokens.lastIndex = end;
        continue;
      }
      body = source.slice(end, token.index).replace(/^\r?\n|\r?\n$/g, "");
      end = tokens.lastIndex;
    }
    try {
      const data: BlockData = JSON.parse((selfClosing ? descriptor.slice(0, -1).trim() : descriptor) || "{}");
      const { attrs = {}, inline, rich, raw, container } = data;
      if (!isRecord(attrs) || (inline !== undefined && !isRichList(inline)) ||
          (raw !== undefined && !isRichList(raw)) || (container !== undefined && typeof container !== "boolean")) throw new Error();
      if (type === "customHtml" && body !== null) blocks.push(makeBlock(type, { ...attrs, html: body }));
      else if (container && body !== null) {
        const block = fromRich({ type, attrs });
        block.content = blocksFromCode(body);
        blocks.push(block);
      } else if ((inline || rich) && body !== null) {
        const original = inline ? inlineHtml(type, attrs, inline) : null;
        if (body !== original) {
          const tag = /^<(p|h[1-6]|pre)>/.exec(body)?.[1];
          const allowedTag = type === "heading" ? /^h[1-6]$/ : type === "codeBlock" ? /^pre$/ : /^p$/;
          const normalized = body.replace(/<(\/?)(b|i)>/g, (_, slash, mark) => `<${slash}${mark === "b" ? "strong" : "em"}>`);
          const [parsed, extra] = htmlToRich(normalized);
          if (!tag || !allowedTag.test(tag) || !body.endsWith(`</${tag}>`) ||
              extra || (parsed ? richToHtml([parsed]) !== normalized : normalized !== `<${tag}></${tag}>`)) throw new Error();
          const block = fromRich({ type, attrs: type === "heading" ? { ...attrs, level: Number(tag[1]) } : attrs });
          block.inline = parsed?.content ?? [];
          blocks.push(block);
        } else {
          const block = fromRich({ type, attrs });
          block.inline = inline!;
          blocks.push(block);
        }
      } else if (body === null) {
        const block = fromRich({ type, attrs });
        if (raw) block.raw = raw;
        blocks.push(block);
      } else throw new Error();
    } catch {
      blocks.push(htmlBlock(source.slice(start.index, end)));
    }
  }
  loose(source.length);
  return blocks;
}

export const sameCodeBlocks = (a: BNode[], b: BNode[]) => JSON.stringify(a.map(toRich)) === JSON.stringify(b.map(toRich));

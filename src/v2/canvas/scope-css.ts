/**
 * Như WordPress (editor-styles-wrapper): luật CSS của theme nhắm `main` / `article` / `.site` được viết lại thành phạm vi khung soạn
 * (`.ecx-canvas-root`); luật nhắm chính `html` / `body` / `main` / `article` / `.site` bị bỏ các thuộc tính bố cục (display, grid, flex,
 * width, margin, padding…) để CSS theme không đổi bố cục vỏ trình soạn hay thêm cột / thanh bên. Chữ / màu / nền / class utility giữ nguyên.
 */
const SCOPE = ".ecx-canvas-root";
const LAYOUT = /^(display|position|float|clear|inset(-.*)?|top|right|bottom|left|z-index|(min-|max-)?(width|height|inline-size|block-size)|margin(-.*)?|padding(-.*)?|grid(-.*)?|flex(-.*)?|gap|row-gap|column-gap|columns|column-.*|overflow(-.*)?|align-.*|justify-.*|place-.*|order|aspect-ratio|transform|translate|contain|container(-.*)?)$/i;
const SHELL = /(^|[\s>+~(])(?:main|article)(?![\w-])|\.site(?![\w-])/g;

/** Tách theo dấu phẩy ở mức ngoài cùng (bỏ qua trong ngoặc / chuỗi). */
function splitTop(s: string): string[] {
  const out: string[] = [];
  let depth = 0, quote = "", start = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quote) { if (c === "\\") i++; else if (c === quote) quote = ""; continue; }
    if (c === '"' || c === "'") quote = c;
    else if (c === "(" || c === "[") depth++;
    else if (c === ")" || c === "]") depth--;
    else if (c === "," && depth === 0) { out.push(s.slice(start, i)); start = i + 1; }
  }
  out.push(s.slice(start));
  return out;
}

/** Đối tượng của luật (compound cuối) là phần tử vỏ: html / body / :root / main / article / .site? */
const targetsShell = (sel: string) => {
  const last = sel.trim().split(/\s*[>+~]\s*|\s+/).pop() ?? "";
  return /^(html|body|:root|main|article)(?![\w-])/i.test(last) || /^\.site(?![\w-])/.test(last);
};

export function scopeSelector(sel: string): { selector: string; shell: boolean } {
  const shell = targetsShell(sel);
  return { selector: sel.trim().replace(SHELL, (m, pre) => `${pre ?? ""}${SCOPE}`), shell };
}

function stripLayout(body: string): string {
  const out: string[] = [];
  let depth = 0, quote = "", start = 0;
  const push = (end: number) => {
    const d = body.slice(start, end);
    const name = /^\s*([\w-]+)\s*:/.exec(d)?.[1];
    if (d.trim() && !(name && !name.startsWith("--") && LAYOUT.test(name))) out.push(d.trim());
  };
  for (let i = 0; i < body.length; i++) {
    const c = body[i];
    if (quote) { if (c === "\\") i++; else if (c === quote) quote = ""; continue; }
    if (c === '"' || c === "'") quote = c;
    else if (c === "(") depth++;
    else if (c === ")") depth--;
    else if (c === ";" && depth === 0) { push(i); start = i + 1; }
  }
  push(body.length);
  return out.join(";");
}

/** Viết lại một stylesheet. Không phân tích đầy đủ CSS: đủ cho CSS do Tailwind / theme sinh (luật lồng nhau trong @media / @layer / @supports). */
export function scopeThemeCss(css: string): string {
  let i = 0;
  const src = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const block = (): string => {
    let out = "";
    while (i < src.length) {
      const c = src[i];
      if (c === "}") return out;
      const head = i;
      let depth = 0, quote = "";
      while (i < src.length) { // đầu luật: tới "{" hoặc ";" (at-rule không khối) ở mức ngoài cùng
        const d = src[i];
        if (quote) { if (d === "\\") i++; else if (d === quote) quote = ""; }
        else if (d === '"' || d === "'") quote = d;
        else if (d === "(" || d === "[") depth++;
        else if (d === ")" || d === "]") depth--;
        else if (depth === 0 && (d === "{" || d === ";" || d === "}")) break;
        i++;
      }
      const prelude = src.slice(head, i).trim();
      if (src[i] !== "{") { if (prelude) out += prelude + ";"; if (src[i] === ";") i++; continue; }
      i++;
      if (prelude.startsWith("@")) {
        // @media / @supports / @layer / @container / @scope / @starting-style chứa luật → đệ quy; @keyframes / @font-face… giữ nguyên
        if (/^@(media|supports|layer|container|document)\b/i.test(prelude)) { out += `${prelude}{${block()}}`; i++; }
        else { const s = i; let n = 1; while (i < src.length && n) { if (src[i] === "{") n++; else if (src[i] === "}") n--; i++; } out += `${prelude}{${src.slice(s, i - 1)}}`; }
        continue;
      }
      const s = i; // thân luật (có thể có luật lồng — CSS nesting: giữ nguyên)
      let n = 1;
      while (i < src.length && n) { if (src[i] === "{") n++; else if (src[i] === "}") n--; i++; }
      let body = src.slice(s, i - 1);
      const sels = splitTop(prelude).map(scopeSelector);
      if (sels.some((x) => x.shell) && !body.includes("{")) body = stripLayout(body);
      out += `${sels.map((x) => x.selector).join(",")}{${body}}`;
    }
    return out;
  };
  const out = block();
  return out;
}

/** Địa chỉ tương đối trong CSS đã nạp từ `base` → tuyệt đối (khi CSS được nhúng thành <style>, url() / @import không còn theo địa chỉ file gốc). */
export function absolutizeUrls(css: string, base: string): string {
  const abs = (u: string) => { try { return new URL(u, base).toString(); } catch { return u; } };
  return css
    .replace(/url\(\s*(['"]?)(?!data:|#|https?:|\/\/)([^'")]+)\1\s*\)/gi, (_m, q, u) => `url(${q}${abs(u)}${q})`)
    .replace(/@import\s+(['"])(?!https?:|\/\/)([^'"]+)\1/gi, (_m, q, u) => `@import ${q}${abs(u)}${q}`);
}

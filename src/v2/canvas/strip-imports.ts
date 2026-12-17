/** @import trong CSS theme: chỉ cho cùng nguồn (đường dẫn tương đối / cùng origin); nguồn ngoài bị bỏ. */
export function stripForeignImports(css: string, origin: string): { css: string; blocked: boolean } {
  let blocked = false;
  const out = css.replace(/@import\s+(?:url\(\s*)?(?:"([^"]*)"|'([^']*)'|([^\s"')]+))\s*\)?[^;]*;/gi, (m, a, b, c) => {
    const u = String(a ?? b ?? c ?? "").trim();
    let ok = false;
    try { const x = new URL(u, origin); ok = x.origin === origin && !/^(data|javascript|blob):/i.test(u); } catch { ok = false; }
    if (!ok) blocked = true;
    return ok ? m : "";
  });
  return { css: out, blocked };
}

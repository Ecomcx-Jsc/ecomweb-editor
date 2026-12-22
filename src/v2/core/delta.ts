const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
/** Áp đúng phần khác nhau giữa `from` và `to` lên `cur` (rỗng → undefined). */
export function applyDelta(cur: unknown, from: unknown, to: unknown): unknown {
  if (JSON.stringify(from) === JSON.stringify(to)) return cur;
  if (!isObj(from ?? {}) || !isObj(to ?? {})) return to;
  const next: Record<string, unknown> = isObj(cur) ? { ...cur } : {};
  const f = (from ?? {}) as Record<string, unknown>, t = (to ?? {}) as Record<string, unknown>;
  for (const k of new Set([...Object.keys(f), ...Object.keys(t)])) {
    const v = applyDelta(next[k], f[k], t[k]);
    if (v === undefined || v === null) delete next[k]; else next[k] = v;
  }
  return Object.keys(next).length ? next : undefined;
}

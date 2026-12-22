import { useMsgs } from "../i18n";

/** Cỡ có sẵn (xs … 2xl) → tên đời thường; tên riêng của theme giữ nguyên (viết hoa). */
export function useSizeName(): (step: string) => string {
  const names = useMsgs("controls").sizes as Record<string, string>;
  return (step) => (step === "0" ? "0" : names[step] ?? step.toUpperCase());
}

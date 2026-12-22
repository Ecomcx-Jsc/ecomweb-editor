import { useEffect, useRef, useState } from "react";
import { settled, shownValue } from "../canvas/rendered";

export type Now = Record<string, string | undefined>;
/** Giá trị đang hiện trên trang của các ô (đọc lại sau khi khung soạn vẽ xong). Chỉ để gợi ý mờ — không bao giờ ghi vào dữ liệu. */
export function useNow(target: () => HTMLElement | null | undefined, paths: readonly string[], deps: readonly unknown[]): Now {
  const [now, setNow] = useState<Now>({});
  const get = useRef(target);
  get.current = target;
  useEffect(() => {
    let live = true;
    void settled(get.current()).then(() => {
      if (!live) return;
      const next: Now = Object.fromEntries(paths.map((p) => [p, shownValue(get.current(), p)]));
      setNow((old) => (paths.every((p) => old[p] === next[p]) ? old : next));
    });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, paths.join()]);
  return now;
}
export const SIDE_PATHS = (kind: "padding" | "margin") => ["top", "right", "bottom", "left"].map((s) => `${kind}.${s}`);
export const sidesNow = (now: Now, kind: "padding" | "margin") => Object.fromEntries(["top", "right", "bottom", "left"].map((s) => [s, now[`${kind}.${s}`]]));

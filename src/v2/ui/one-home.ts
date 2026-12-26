import { coreControlsFor } from "@ecomcx/ecomweb-content";
import { ONE_HOME, pathOfLoc, readLoc, type OneHome } from "../core/one-home";
import { RESPONSIVE } from "./device-style";

/**
 * Bảng thiết lập nhìn bài qua "bản chiếu": mỗi nhóm ONE_HOME chỉ còn ô chính, mang giá trị đang thắng trên trang.
 * Mở bảng không ghi gì; sửa ô chính mới ghi vào nơi chính và gỡ các nơi còn lại.
 */
type Attrs = Record<string, unknown>;
const DEVICES = ["base", "tablet", "mobile"];
const isDevices = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v) && Object.keys(v).length > 0 && Object.keys(v).every((k) => DEVICES.includes(k));
const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);

function write(attrs: Attrs, path: string[], value: unknown): Attrs {
  const [head, ...rest] = path;
  const out: Attrs = { ...attrs };
  const next = rest.length ? write((out[head] ?? {}) as Attrs, rest, value) : value;
  if (next === undefined || (rest.length && !Object.keys(next as Attrs).length)) delete out[head]; else out[head] = next;
  return out;
}

/**
 * Nơi có số lớn hơn thắng khi cùng có giá trị (đo trên khung soạn): CSS phần > ô riêng > Kiểu dáng của khung bọc;
 * riêng khối nút, ô riêng chỉ đặt biến CSS nên thua Kiểu dáng.
 */
const rank = (type: string, loc: string) => (loc.startsWith("part:") ? 3 : loc.startsWith("style:") ? 1 : type === "button" ? 0 : 2);

const ALIGN_ATTR = /^attr:(listAlign|quoteAlign|triggerAlign|tableHeadAlign)$/;
const TO_ATTR: Record<string, string> = { left: "start", right: "end" };
const FROM_ATTR: Record<string, string> = { start: "left", end: "right" };
function convert(value: unknown, from: string, to: string): unknown {
  const map = ALIGN_ATTR.test(from) ? FROM_ATTR : ALIGN_ATTR.test(to) ? TO_ATTR : null;
  if (!map) return value;
  return isDevices(value) ? Object.fromEntries(Object.entries(value).map(([d, v]) => [d, map[String(v)] ?? v])) : map[String(value)] ?? value;
}

function perDevice(type: string, loc: string): boolean {
  const [kind, ...rest] = loc.split(":");
  if (kind === "attr") return !!coreControlsFor(type)[rest[0]]?.responsive;
  return RESPONSIVE.has(rest[rest.length - 1].replace(/^(hover|active)\./, kind === "style" ? "hover." : ""));
}

/** Giá trị đang thắng của một nhóm, theo dạng của ô chính. */
function winner(type: string, attrs: Attrs, group: OneHome): unknown {
  const found = [group.at, ...group.also].map((loc) => [loc, readLoc(attrs, loc)] as const).filter(([, v]) => v !== undefined && v !== "").sort((a, b) => rank(type, a[0]) - rank(type, b[0]));
  if (!found.length) return undefined;
  const values = found.map(([loc, v]) => convert(v, loc, group.at));
  if (!values.some(isDevices)) return values[values.length - 1];
  const map = Object.assign({}, ...values.map((v) => (isDevices(v) ? v : { base: v }))) as Record<string, unknown>;
  return perDevice(type, group.at) && !(Object.keys(map).length === 1 && "base" in map) ? map : map.base;
}

export function projectAttrs(type: string, attrs: Attrs): Attrs {
  let view = attrs;
  for (const group of ONE_HOME[type] ?? []) {
    if (!group.also.some((loc) => readLoc(attrs, loc) !== undefined)) continue;
    const value = winner(type, attrs, group);
    for (const loc of group.also) if (readLoc(view, loc) !== undefined) view = write(view, pathOfLoc(loc), undefined);
    view = write(view, pathOfLoc(group.at), value);
  }
  return view;
}

/**
 * Bảng vừa ghi `patch` lên bản chiếu `view`: trả các thuộc tính thật cần ghi. Nhóm có ô chính đổi → ghi nơi chính, gỡ nơi
 * còn lại; nhóm không đổi → giữ nguyên chỗ lưu cũ.
 */
export function commitAttrs(type: string, real: Attrs, view: Attrs, patch: Attrs): Attrs {
  const next: Attrs = { ...view, ...patch };
  for (const key of Object.keys(next)) if (next[key] === undefined) delete next[key];
  let out = next;
  for (const group of ONE_HOME[type] ?? []) {
    const locs = [group.at, ...group.also].filter((loc) => !loc.startsWith("style:_"));
    // Ô riêng của plugin / mẫu vẫn ghi vào nơi cũ: coi như sửa ô chính
    const viaOld = group.also.find((loc) => readLoc(next, loc) !== undefined && !loc.startsWith("style:_"));
    let after = next;
    if (viaOld) after = write(next, pathOfLoc(group.at), convert(readLoc(next, viaOld), viaOld, group.at));
    // Bản vá xoá hẳn ô cũ (đổi bố cục trả căn chữ về mặc định): xoá luôn nơi chính
    const cleared = !viaOld && group.also.some((loc) => loc.startsWith("attr:") && loc.slice(5) in patch && patch[loc.slice(5)] === undefined);
    if (cleared) after = write(next, pathOfLoc(group.at), undefined);
    const changed = cleared || !!viaOld || !same(readLoc(view, group.at), readLoc(next, group.at)) || (group.at.startsWith("attr:") && group.at.slice(5) in patch);
    for (const loc of locs) {
      const value = changed ? (loc === group.at ? readLoc(after, loc) : undefined) : readLoc(real, loc);
      if (!same(readLoc(out, loc), value)) out = write(out, pathOfLoc(loc), value);
    }
  }
  return out;
}

/** `store.setAttrs` chỉ cần các khoá đổi (khoá mất = undefined). */
export function changedKeys(real: Attrs, next: Attrs): Attrs {
  return Object.fromEntries([...new Set([...Object.keys(real), ...Object.keys(next)])].filter((k) => !same(real[k], next[k])).map((k) => [k, next[k]]));
}

/** Nơi lưu không còn ô riêng trên bảng của loại khối này. */
export const hiddenLocs = (type: string): Set<string> => new Set((ONE_HOME[type] ?? []).flatMap((g) => g.also));

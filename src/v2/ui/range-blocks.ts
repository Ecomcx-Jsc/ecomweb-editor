import { flatten } from "../core/ops";
import type { BNode } from "../core/model";
import type { BlockTypeRegistry, BlockTransform } from "../core/registry";
import type { EditorStore } from "../core/store";
import { canContain, leavesItem } from "../core/structure";

const LISTS = new Set(["bulletList", "orderedList", "taskList"]);

/** Khối chữ chạm vùng bôi đen mà sửa được kiểu (không nằm trong vùng khoá / chỉ sửa nội dung). */
export const editableRangeIds = (store: EditorStore) => store.rangeBlockIds().filter((id) => !store.isContentOnly(id) && store.modeOf(id) === "default");

/** Đơn vị đổi loại: khối chữ, hoặc cả danh sách chứa nó; gom thành từng dãy khối liền nhau cùng cha. */
function units(store: EditorStore): BNode[][] {
  const seen = new Set<string>(), groups: BNode[][] = [];
  let prev: { parent: string | null; index: number } | null = null;
  for (const id of store.rangeBlockIds()) {
    const list = store.locate(id)!.ancestors.find((a) => LISTS.has(store.block(a)!.type));
    const unit = list ?? id;
    if (seen.has(unit)) continue;
    seen.add(unit);
    const loc = store.locate(unit)!, parent = loc.parent?.id ?? null;
    if (prev && prev.parent === parent && prev.index + 1 === loc.index) groups[groups.length - 1].push(loc.block);
    else groups.push([loc.block]);
    prev = { parent, index: loc.index };
  }
  return groups;
}

const keyOf = (t: BlockTransform) => `${t.to}|${t.title ?? ""}`;

/** Các loại đổi được cho ít nhất một khối trong vùng chọn. */
export function rangeTransforms(store: EditorStore, registry: BlockTypeRegistry): BlockTransform[] {
  const out = new Map<string, BlockTransform>();
  for (const block of units(store).flat()) for (const t of registry.get(block.type)?.transforms ?? []) if (t.multiple && !out.has(keyOf(t))) out.set(keyOf(t), t);
  return [...out.values()];
}

/** Đổi loại mọi khối chạm vùng chọn (một lần hoàn tác, giữ vùng chọn). Khối không đổi được hoặc bị khoá giữ nguyên. */
export function applyRangeTransform(store: EditorStore, registry: BlockTypeRegistry, t: BlockTransform) {
  const fits = (b: BNode) => store.canRemove(b.id) && !store.isContentOnly(b.id) && store.modeOf(b.id) === "default"
    && (registry.get(b.type)?.transforms ?? []).some((x) => keyOf(x) === keyOf(t))
    && flatten([b]).every((x) => x.id === b.id || store.canRemove(x.id));
  // Danh sách: khối đã là danh sách đích được gộp chung với các đoạn bên cạnh thành một
  const joins = (b: BNode) => LISTS.has(t.to) && b.type === t.to && store.canRemove(b.id);
  const runs = units(store).flatMap((group) => group.reduce<BNode[][]>((acc, b) => {
    if (fits(b) || joins(b)) acc[acc.length - 1].push(b);
    else if (acc[acc.length - 1].length) acc.push([]);
    return acc;
  }, [[]])).filter((run) => run.some(fits));
  store.keepRange(() => store.batch(() => {
    for (const run of runs) {
      const next = t.convert(run);
      const parent = store.locate(run[0].id)?.parent?.type ?? null;
      if (!next?.length || !next.every((n) => canContain(parent, n.type) && !leavesItem(parent ?? undefined, n.type))) continue;
      if (!store.replace(run[0].id, next, { select: { ids: [], editing: null }, caret: null })) continue;
      if (run.length > 1) store.remove(run.slice(1).map((b) => b.id), { focusNeighbor: false });
    }
  }));
}

import { createElement, useEffect, useState, useSyncExternalStore, type CSSProperties } from "react";
import { useDynamicData } from "../context";
import { useMsgs } from "../i18n";
import { bindingSource, bindingSources, bindingsOf, subscribeBindingSources } from "../core/bindings";
import type { BNode } from "../core/model";
import type { BlockProps } from "../core/registry";

/** Giá trị xem trước của thuộc tính được gắn (undefined = chưa gắn / nguồn chưa có dữ liệu mẫu). */
export function useBindingPreview(block: BNode, attr: string): { bound: boolean; value?: string; label?: string; sample?: string } {
  const dynamic = useDynamicData();
  useSyncExternalStore(subscribeBindingSources, bindingSources, bindingSources);
  const b = bindingsOf(block)?.[attr];
  const src = b ? bindingSource(b.source) : undefined;
  const [value, setValue] = useState<string | undefined>(undefined);
  const key = JSON.stringify(b ?? null);
  useEffect(() => {
    let alive = true;
    if (!b || !src?.preview) { setValue(undefined); return; }
    Promise.resolve(src.preview(b.args ?? {}, { dynamic })).then((v) => { if (alive) setValue(v == null || v === "" ? undefined : String(v)); }, () => { if (alive) setValue(undefined); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, src, dynamic]);
  if (!b) return { bound: false };
  const field = src?.fields?.find((f) => f.value === b.args?.[src.argKey ?? "field"])?.label ?? String(b.args?.[src?.argKey ?? "field"] ?? "");
  const sample = !value && src?.sample ? src.sample(b.args ?? {}) : undefined;
  return { bound: true, value, label: `${src?.label ?? b.source}${field ? ` › ${field}` : ""}`, sample };
}

/**
 * Chữ được gắn dữ liệu trong khung soạn: hiện giá trị xem trước (hoặc tên nguồn khi chưa có dữ liệu mẫu), không sửa tay được.
 * Bỏ gắn ở bảng cài đặt để gõ lại.
 */
export function BoundText({ tagName = "span", preview, blockProps, style, className }: { tagName?: string; preview: { value?: string; label?: string; sample?: string }; blockProps?: BlockProps; style?: CSSProperties; className?: string }) {
  const props: Partial<BlockProps> = blockProps ?? {};
  const bt = useMsgs("bindings");
  return createElement(tagName, {
    ...props,
    "data-ecx-bound-label": bt.autoBadge,
    className: [props.className, className, "ecx-bound", !preview.value && !preview.sample && "is-empty", !preview.value && preview.sample && "is-sample"].filter(Boolean).join(" "),
    style: { ...props.style, ...style },
    "data-ecx-bound": "",
    title: preview.label,
  }, preview.value ?? preview.sample ?? `[${preview.label}]`);
}

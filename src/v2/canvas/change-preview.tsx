import { widthClass } from "@ecomcx/ecomweb-content";
import { useLayoutEffect, useMemo, useState, type ReactNode } from "react";
import { EditorContext, EditorUi, useEditor, useEditorState, useUiTick } from "../context";
import { EditorStore } from "../core/store";
import type { BNode } from "../core/model";
import { Canvas, type CanvasProps } from "./canvas";
import { SectionDecoration } from "./block-list";
import { restoreSections, type ChangeDecisions, type ChangeMarks } from "./change-decisions";
import { Badge, Button, IconButton, Spinner } from "../../kit";

type Comparison = "before" | "after";
export interface ChangePreviewProps extends Omit<CanvasProps, "preview"> {
  base: BNode[];
  proposed: BNode[];
  marks: ChangeMarks;
  decisions: ChangeDecisions;
  onDecide(id: string, decision: ChangeDecisions[string]): void;
  compare: Record<string, Comparison>;
  onCompare?(id: string, value: Comparison): void;
  building?: readonly string[];
  /** false = AI còn đang làm: chỉ hiện nhãn (mới / đã sửa / đang dựng), chưa cho chấp nhận / bỏ từng phần. Mặc định true. */
  decidable?: boolean;
}

export function ChangePreview({ base, proposed, marks, decisions, onDecide, compare, onCompare, building, decidable = true, ...canvas }: ChangePreviewProps) {
  const ctx = useEditor();
  useUiTick();
  const [localCompare, setLocalCompare] = useState<Record<string, Comparison>>({});
  const comparison = useMemo(() => ({ ...compare, ...localCompare }), [localCompare, compare]);
  const origin = useMemo(() => new Map(base.map((block) => [block.id, block])), [base]);
  const blocks = useMemo(() => {
    const restored = new Set(base.filter((block) => marks[block.id] === "removed" || decisions[block.id] === "reject").map((block) => block.id));
    const visible = proposed.filter((block) => !restored.has(block.id)).map((block) =>
      comparison[block.id] === "before" ? origin.get(block.id) ?? block : block,
    );
    return restoreSections(base, visible, restored);
  }, [base, proposed, comparison, decisions, origin, marks]);
  const rootId = ctx.store.getState().rootId;
  const store = useMemo(() => new EditorStore({ id: rootId, kind: ctx.store.doc(rootId)?.kind, blocks }), [ctx.store, rootId]);
  const ui = useMemo(() => new EditorUi(), [store]);
  const frame = useEditorState((state) => state.frameId ? state.docs[state.frameId] : undefined);
  const docs = useEditorState((state) => state.docs);
  const host = useMemo(() => ({
    ...ctx.host, ai: undefined, createPattern: undefined, setSiteLogo: undefined, media: undefined,
    documents: ctx.host.documents ? { ...ctx.host.documents, save: undefined } : undefined,
    blockPresets: ctx.host.blockPresets ? { load: ctx.host.blockPresets.load } : undefined,
  }), [ctx.host]);
  useLayoutEffect(() => {
    store.putDoc({ id: rootId, kind: ctx.store.doc(rootId)?.kind ?? "post", blocks, mode: "disabled" });
  }, [blocks, ctx.store, rootId, store]);
  useLayoutEffect(() => {
    for (const doc of Object.values(docs)) {
      if (doc.id === rootId || doc.status !== "ready") continue;
      const copy = store.doc(doc.id);
      if (copy?.blocks !== doc.blocks || copy.title !== doc.title) store.putDoc({ ...doc, mode: "disabled" });
    }
    store.setFrame(frame?.id ?? null);
  }, [docs, frame, rootId, store]);
  const { labels } = ctx;
  function decorate(id: string, content: ReactNode) {
    const kind = marks[id];
    const waiting = building?.includes(id);
    if ((!kind || kind === "keep") && !waiting) return content;
    const rejected = decisions[id] === "reject";
    const before = comparison[id] === "before";
    const block = blocks.find((item) => item.id === id);
    const width = block ? widthClass(block.type, block.attrs) : undefined;
    return (
      <section data-ecx-change={rejected ? undefined : kind} className={["ecx-change-section", width].filter(Boolean).join(" ")} data-ecx-building={waiting || undefined}>
        <div className="ecx-change-tools">
          <Badge color={rejected ? undefined : "var(--ecx-change-color)"}>{waiting && <Spinner />}{waiting ? labels.changeBuilding : rejected ? labels.changeDropped : kind === "new" ? labels.changeNew : kind === "removed" ? labels.changeRemoved : labels.changeEdit}</Badge>
          {kind === "edit" && !rejected && <Button size="sm" onClick={() => {
            const value = before ? "after" : "before";
            if (onCompare) onCompare(id, value);
            else setLocalCompare((current) => ({ ...current, [id]: value }));
          }}>{before ? labels.changeAfter : labels.changeBefore}</Button>}
          {decidable && !waiting && kind !== "keep" && <>
            <IconButton size="sm" label={labels.changeAccept} aria-pressed={!rejected} onClick={() => onDecide(id, "accept")}>✓</IconButton>
            {kind === "removed"
              ? <Button size="sm" aria-pressed={rejected} onClick={() => onDecide(id, "reject")}>{labels.changeKeep}</Button>
              : <IconButton size="sm" label={labels.changeReject} aria-pressed={rejected} onClick={() => onDecide(id, "reject")}>✕</IconButton>}
          </>}
        </div>
        {!(kind === "new" && rejected) && <div className="ecx-change-content" inert>{content}</div>}
      </section>
    );
  }
  return <EditorContext.Provider value={{ ...ctx, store, ui, host, readOnly: true }}><SectionDecoration.Provider value={{ rootId, decorate }}>
    <Canvas {...canvas} device={canvas.device ?? ctx.ui.device} preview readOnly />
  </SectionDecoration.Provider></EditorContext.Provider>;
}

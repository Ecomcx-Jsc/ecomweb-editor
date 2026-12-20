import { DOMSerializer } from "prosemirror-model";
import { Plugin, PluginKey } from "prosemirror-state";
import { Decoration, DecorationSet, type EditorView } from "prosemirror-view";
import { inlineToDoc } from "./rich-schema";
import type { TextChange } from "./ai-diff";
import type { RichNode } from "@ecomcx/ecomweb-content";
import type { Node as PMNode } from "prosemirror-model";
import { appliedTextMarks } from "../ai/describe";

const key = new PluginKey<DecorationSet>("ecxAiDiff");

/** Vẽ lớp khác biệt bằng metadata của ProseMirror. Transaction này không đổi doc. */
export const aiDecorations = new Plugin({
  key,
  state: {
    init: () => DecorationSet.empty,
    apply(tr, previous) { return tr.getMeta(key) ?? (tr.docChanged ? DecorationSet.empty : previous); },
  },
  props: { decorations: (state) => key.getState(state) },
});

export function showAiDiff(view: EditorView, changes: TextChange[]) {
  const decorations = changes.flatMap(({ from, to, added }) => {
    const marks: Decoration[] = from < to ? [Decoration.inline(from, to, { class: "ecx-ai-diff-remove" })] : [];
    if (added.length) marks.push(Decoration.widget(to, () => {
      const doc = view.dom.ownerDocument;
      const span = doc.createElement("span");
      span.className = "ecx-ai-diff-add";
      span.inert = true;
      const kind = view.state.schema.nodes.inlineAtom ? "inline" : "code";
      const fragment = inlineToDoc(added, kind).content;
      span.append(DOMSerializer.fromSchema(view.state.schema).serializeFragment(fragment, { document: doc }));
      return span;
    }, { side: -1, ignoreSelection: true }));
    return marks;
  });
  view.dispatch(view.state.tr.setMeta(key, DecorationSet.create(view.state.doc, decorations)).setMeta("addToHistory", false));
}

/**
 * Chữ AI đã áp từ chat (plan 78 mục 9) — cùng kiểu vẽ với sửa trên đoạn chữ: xanh = chữ thêm, đỏ gạch = chữ bỏ.
 * Chỉ là lớp vẽ (không vào tài liệu, không vào bản lưu); hết khi Giữ / Bỏ / Hoàn tác (getBefore trả null).
 */
export function aiAppliedDiff(getBefore: () => RichNode[] | null, inlineOf: (doc: PMNode) => RichNode[]) {
  let memo: { doc: PMNode; before: RichNode[]; set: DecorationSet } | null = null;
  return new Plugin({
    props: {
      decorations(state) {
        const before = getBefore();
        if (!before) { memo = null; return null; }
        if (memo && memo.doc === state.doc && memo.before === before) return memo.set;
        const marks = appliedTextMarks(before, inlineOf(state.doc)) ?? [];
        const size = state.doc.content.size;
        const decorations = marks.flatMap(({ from, to, removed }) => {
          const out: Decoration[] = [];
          if (to > from && to <= size) out.push(Decoration.inline(from, to, { class: "ecx-ai-diff-add" }));
          if (removed && from <= size) out.push(Decoration.widget(from, (view) => {
            const span = view.dom.ownerDocument.createElement("span");
            span.className = "ecx-ai-diff-remove";
            span.contentEditable = "false";
            span.inert = true;
            span.textContent = removed;
            return span;
          }, { side: -1, ignoreSelection: true, key: `rm:${from}:${removed}` }));
          return out;
        });
        memo = { doc: state.doc, before, set: DecorationSet.create(state.doc, decorations) };
        return memo.set;
      },
    },
  });
}

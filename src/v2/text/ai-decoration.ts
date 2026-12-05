import { DOMSerializer } from "prosemirror-model";
import { Plugin, PluginKey } from "prosemirror-state";
import { Decoration, DecorationSet, type EditorView } from "prosemirror-view";
import { inlineToDoc } from "./rich-schema";
import type { TextChange } from "./ai-diff";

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

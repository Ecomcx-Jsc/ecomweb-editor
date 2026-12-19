import { useEffect, useRef } from "react";
import { useEditor, useUiTick } from "../context";

const regionOrder = ["toolbar", "list", "canvas", "settings", "save"];

export function nextEditorRegion(index: number, count: number, reverse: boolean): number {
  if (index < 0) return reverse ? count - 1 : 0;
  return (index + (reverse ? -1 : 1) + count) % count;
}

export function EditorShortcuts() {
  const { prefs, ui } = useEditor();
  const anchor = useRef<HTMLSpanElement>(null);
  useUiTick();
  const frameDoc = ui.canvasDoc;
  useEffect(() => {
    const root = anchor.current?.closest<HTMLElement>(".ecx-editor");
    if (!root) return;
    const outer = root.ownerDocument;
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      const inCanvas = event.currentTarget === frameDoc;
      if (!inCanvas && outer.activeElement !== outer.body && !root.contains(outer.activeElement)) return;
      if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.altKey && event.code === "KeyM") {
        event.preventDefault();
        prefs.set({ mode: prefs.get().mode === "code" ? "visual" : "code" });
        return;
      }
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.code !== "Backquote") return;
      const regions = regionOrder.flatMap((name) => Array.from(root.querySelectorAll<HTMLElement>(`[data-ecx-region="${name}"]`)))
        .filter((el) => el.getClientRects().length && el.closest(".ecx-editor") === root);
      if (!regions.length) return;
      const active = inCanvas ? ui.canvasFrame : outer.activeElement;
      const match = active?.closest("[data-ecx-region]");
      const index = regions.findIndex((region) => region === match);
      const next = nextEditorRegion(index, regions.length, event.shiftKey);
      event.preventDefault();
      regions[next].focus();
    };
    outer.addEventListener("keydown", onKey);
    frameDoc?.addEventListener("keydown", onKey);
    return () => {
      outer.removeEventListener("keydown", onKey);
      frameDoc?.removeEventListener("keydown", onKey);
    };
  }, [frameDoc, prefs, ui]);
  return <span ref={anchor} hidden />;
}

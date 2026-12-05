import { Sparkles } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useEditor, useEditorState, useUiTick, type AiTextRequest, type AiWriteLocation } from "../context";
import { isSafeUrl, type RichNode } from "@ecomcx/ecomweb-content";
import { fromRich, inlineLength, inlineText, splitInline, type BNode } from "../core/model";
import { inlineNodes, markdownToNodes } from "./ai-markdown";
import { useMsgs } from "../i18n";
import { Dropdown, MenuItem, ToolButton } from "./toolbar";
import { createPortal } from "react-dom";
import { applyTextProposal } from "../text/ai-diff";
import { showAiDiff } from "../text/ai-decoration";
import { sameInline } from "../text/rich-schema";
import { richViews, syncSelection } from "../text/rich-text";
import type { V2Labels } from "../labels";

const quickTasks = (labels: V2Labels): Array<AiTextRequest & { label: string }> => [
  { task: "rewrite", label: labels.aiRewrite }, { task: "shorten", label: labels.aiShorten },
  { task: "expand", label: labels.aiExpand }, { task: "fix", label: labels.aiFix },
  { task: "summarize", label: labels.aiSummarize },
  { task: "translate", label: labels.aiTranslateEn, language: "English" },
  { task: "translate", label: labels.aiTranslateVi, language: "Vietnamese" },
];

/** Lệnh nhanh trong thanh công cụ dùng cùng ô AI với yêu cầu nhập tay. */
export function AiTools({ block }: { block: BNode }) {
  const { labels, ui } = useEditor();
  return (
    <Dropdown label={labels.ai} trigger={<span className="ecx-tool-text"><Sparkles className="ecx-icon" />{labels.ai}</span>}>
      {(close) => <>
        {quickTasks(labels).map(({ label, ...task }) => <MenuItem key={label} label={label} onClick={() => { close(); ui.openAiText?.(block.id, task); }} />)}
        <MenuItem label={labels.aiAsk} onClick={() => { close(); ui.openAiText?.(block.id); }} />
      </>}
    </Dropdown>
  );
}

/** Khối Ảnh: nút "Tạo mô tả (alt) bằng AI" trên thanh công cụ (ảnh phải chọn từ thư viện media để biết mediaId). */
export function AiAltButton({ attrs, setAttrs }: { attrs: Record<string, unknown>; setAttrs(a: Record<string, unknown>): void }) {
  const { host, labels } = useEditor();
  const [busy, setBusy] = useState(false);
  if (!host.ai?.altText) return null;
  const id = Number(attrs.mediaId);
  const run = async () => {
    if (!Number.isFinite(id) || id <= 0) { window.alert(labels.aiAltNoMedia); return; }
    setBusy(true);
    try { setAttrs({ alt: (await host.ai!.altText!(id, labels.lang === "vi" ? "Vietnamese" : "English")).trim() }); }
    catch (e) { window.alert((e as Error).message); }
    finally { setBusy(false); }
  };
  return <ToolButton label={labels.aiAlt} onClick={() => void run()} disabled={busy} data-ai-alt><Sparkles className="ecx-icon" /><span className="ecx-tool-text">Alt</span></ToolButton>;
}

const TONES = ["auto", "friendly", "pro", "sell"] as const;
const LENGTHS = ["short", "medium", "long"] as const;
type Tone = (typeof TONES)[number];
type Length = (typeof LENGTHS)[number];
const TONE_HINT: Record<Tone, string> = { auto: "", friendly: "Tone: friendly and warm.", pro: "Tone: professional and precise.", sell: "Tone: persuasive, benefit-led, no exaggeration." };
const LENGTH_HINT: Record<Length, string> = { short: "Length: 1-2 short paragraphs.", medium: "Length: 3-4 paragraphs.", long: "Length: a full section of about 300-400 words with short H2/H3 headings." };

/** Lời nhắc đầy đủ gửi AI: yêu cầu của người dùng + giọng văn / độ dài / định dạng đã chọn. */
function composePrompt(prompt: string, o: { tone: Tone; length: Length; structured: boolean }) {
  const hints = [TONE_HINT[o.tone], LENGTH_HINT[o.length], o.structured ? "Format: use '## ' for section headings, '- ' for bullet lists and **bold** for key words, only where they help." : "Format: plain paragraphs only."].filter(Boolean);
  return `${prompt.trim()}\n\n${hints.join(" ")}`;
}

/** Lỗi từ máy chủ → câu người dùng hiểu và làm theo được (kèm thông báo gốc ngắn để dễ báo lỗi). */
function friendlyError(msg: string, t: Record<string, string>) {
  if (/not_configured|chưa được bật|chưa bật|not configured|thiếu nhà cung cấp/i.test(msg)) return t.aiwErrOff;
  if (/429|too.?fast|quá nhanh|too many/i.test(msg)) return t.aiwErrBusy;
  return `${t.aiwErrOther}${msg ? ` (${msg.slice(0, 160)})` : ""}`;
}

/** Vẽ cây khối AI trả về (tiêu đề, đoạn, danh sách, đậm / nghiêng) đúng như sẽ chèn — không hiện ký hiệu markdown. */
function NodesView({ nodes }: { nodes: RichNode[] }) {
  const inline = (n: RichNode, i: number): React.ReactNode => {
    let el: React.ReactNode = n.text ?? "";
    for (const m of n.marks ?? []) el = m.type === "bold" ? <strong>{el}</strong> : m.type === "italic" ? <em>{el}</em>
      : m.type === "link" && typeof m.attrs?.href === "string" && isSafeUrl(m.attrs.href) ? <a href={m.attrs.href}>{el}</a> : el;
    return <span key={i}>{el}</span>;
  };
  const block = (n: RichNode, i: number): React.ReactNode => {
    const kids = (n.content ?? []);
    switch (n.type) {
      case "heading": { const L = (`h${Math.min(4, Math.max(2, Number(n.attrs?.level) || 2))}`) as "h2"; return <L key={i}>{kids.map(inline)}</L>; }
      case "bulletList": return <ul key={i}>{kids.map(block)}</ul>;
      case "orderedList": return <ol key={i}>{kids.map(block)}</ol>;
      case "listItem": return <li key={i}>{kids.map((k, j) => (k.type === "paragraph" ? <span key={j}>{(k.content ?? []).map(inline)}</span> : block(k, j)))}</li>;
      default: return <p key={i}>{kids.map(inline)}</p>;
    }
  };
  return <>{nodes.map(block)}</>;
}

type Target =
  | { kind: "edit"; id: string; from: number; to: number; whole: boolean }
  | { kind: "write"; at: AiWriteLocation };
type Source =
  | { kind: "edit"; inline: RichNode[]; from: number; to: number; docId: string; type: string }
  | { kind: "write"; block?: BNode; siblings: string[] };
type Proposal = { text: string; source: Source; nodes?: RichNode[]; diff?: ReturnType<typeof applyTextProposal> };

/** Ô AI ngay trên iframe, dùng chung cho lệnh trên khối và /ai. Chỉ nút duyệt được ghi tài liệu. */
export function AiWrite() {
  const { host, labels, store, ui } = useEditor();
  const t = useMsgs("blocks") as Record<string, string>;
  useUiTick();
  useEditorState((s) => s.revision);
  const [target, setTarget] = useState<Target | null>(null);
  const [prompt, setPrompt] = useState("");
  const [follow, setFollow] = useState("");
  const [tone, setTone] = useState<Tone>("auto");
  const [length, setLength] = useState<Length>("medium");
  const [structured, setStructured] = useState(true);
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const [waiting, setWaiting] = useState(false);
  const [error, setError] = useState("");
  const request = useRef<AbortController | null>(null);
  const last = useRef<AiTextRequest | undefined>(undefined);
  const lastFollow = useRef("");
  const panel = useRef<HTMLDivElement>(null);

  function stop() {
    request.current?.abort();
    request.current = null;
    setWaiting(false);
  }
  function close() {
    stop();
    setTarget(null); setProposal(null); setError(""); setFollow("");
  }
  function siblings(at: AiWriteLocation) {
    return at.parentId ? store.block(at.parentId)?.content ?? [] : store.doc(at.docId)?.blocks ?? [];
  }
  function read(selected: Target): Source | null {
    if (selected.kind === "edit") {
      const loc = store.locate(selected.id);
      if (!loc?.block.inline || store.modeOf(selected.id) === "disabled") return null;
      const size = inlineLength(loc.block.inline);
      return { kind: "edit", inline: loc.block.inline, from: selected.whole ? 0 : Math.min(selected.from, size), to: selected.whole ? size : Math.min(selected.to, size), docId: loc.docId, type: loc.block.type };
    }
    const { at } = selected;
    const doc = store.doc(at.docId);
    if (!doc || doc.mode === "disabled") return null;
    if (at.blockId) {
      const location = store.locate(at.blockId);
      if (!location || location.docId !== at.docId || !store.canRemove(at.blockId)) return null;
      return { kind: "write", block: location.block, siblings: [] };
    }
    if (at.parentId && store.locate(at.parentId)?.docId !== at.docId || !store.canInsertInto(at.parentId)) return null;
    return { kind: "write", siblings: siblings(at).map((node) => node.id) };
  }
  function isStale(selected: Target, source: Source) {
    const current = read(selected);
    if (current?.kind === "edit" && source.kind === "edit")
      return current.docId !== source.docId || current.type !== source.type || !sameInline(current.inline, source.inline);
    if (current?.kind === "write" && source.kind === "write")
      return current.block !== source.block || current.siblings.join(",") !== source.siblings.join(",");
    return true;
  }
  const stale = !!target && !!proposal && isStale(target, proposal.source);

  async function run(selected: Target, task?: AiTextRequest, followText = "", previous?: Proposal) {
    if (!host.ai || request.current) return;
    const source = read(selected);
    if (!source) { setError(labels.aiStale); return; }
    const controller = new AbortController();
    request.current = controller;
    last.current = task;
    lastFollow.current = followText;
    setWaiting(true); setError("");
    const context = followText && previous ? `

Previous AI proposal:
${previous.text}

Follow-up request:
${followText}` : "";
    try {
      let result: Proposal;
      if (source.kind === "edit" && task) {
        const text = inlineText(splitInline(splitInline(source.inline, source.from)[1], source.to - source.from)[0]);
        if (!text.trim()) throw new Error(labels.aiEmptySelection);
        const textResult = (await host.ai.run(context ? "custom" : task.task, text, {
          language: task.language,
          instruction: context ? `Revise the previous proposal according to the follow-up request. Return only the updated text.${context}` : task.instruction,
          signal: controller.signal,
        })).trim();
        if (!textResult) throw new Error("");
        const nodes = textResult.split(/\r?\n/).flatMap((line, index): RichNode[] => [
          ...(index ? [{ type: "hardBreak" }] : []), ...inlineNodes(line),
        ]);
        result = { source, text: textResult, diff: applyTextProposal(source.inline, source.from, source.to, nodes) };
      } else {
        const full = composePrompt(prompt, { tone, length, structured }) + context;
        const response = host.ai.write ? await host.ai.write(full, { signal: controller.signal }) : { text: await host.ai.run("write", full, { signal: controller.signal }) };
        const text = (response.text ?? "").trim();
        const nodes = Array.isArray(response.nodes) && response.nodes.length ? response.nodes as RichNode[] : markdownToNodes(text);
        if (!nodes.length) throw new Error("");
        result = { source, text, nodes };
      }
      if (request.current === controller) { setProposal(result); setFollow(""); }
    } catch (e) {
      if (request.current === controller) setError(friendlyError((e as Error).message ?? "", t));
    } finally {
      if (request.current === controller) { request.current = null; setWaiting(false); }
    }
  }

  const handlers = useRef({ openText: (_: string, _task?: AiTextRequest) => {}, openWrite: (_: AiWriteLocation) => {} });
  handlers.current = {
    openText(id, task) {
      stop(); setPrompt(""); setFollow(""); setError(""); setProposal(null);
      const view = richViews.get(id);
      const selection = syncSelection(view)?.selection;
      const selected: Target = { kind: "edit", id, from: selection?.from ?? 0, to: selection?.to ?? 0, whole: !selection || selection.empty };
      setTarget(selected);
      if (task) void run(selected, task);
    },
    openWrite(at) {
      stop(); setTarget({ kind: "write", at }); setPrompt(""); setFollow(""); setError(""); setProposal(null);
    },
  };
  useLayoutEffect(() => {
    ui.openAiWrite = (at) => handlers.current.openWrite(at);
    ui.openAiText = (id, task) => handlers.current.openText(id, task);
    return () => { ui.openAiWrite = null; ui.openAiText = null; request.current?.abort(); request.current = null; };
  }, [ui]);
  useLayoutEffect(() => {
    panel.current?.scrollIntoView({ block: "nearest" });
    // Hộp nằm trong iframe khung soạn: đưa tiêu điểm vào ô yêu cầu (Firefox không tự chuyển tiêu điểm từ menu Thêm khối ở trang ngoài)
    const field = panel.current?.querySelector<HTMLTextAreaElement>("[data-ai-write-prompt]");
    if (field) { field.ownerDocument.defaultView?.focus(); field.focus({ preventScroll: true }); }
  }, [target]);

  const view = target?.kind === "edit" ? richViews.get(target.id) : undefined;
  useLayoutEffect(() => {
    if (!view || !proposal?.diff || stale || waiting) return;
    showAiDiff(view, proposal.diff.changes);
    return () => { if (!view.isDestroyed) showAiDiff(view, []); };
  }, [view, proposal, stale, waiting]);

  function apply() {
    if (!target || !proposal || isStale(target, proposal.source)) return;
    store.batch(() => {
      if (target.kind === "edit" && proposal.diff) {
        if (!sameInline(store.block(target.id)?.inline, proposal.diff.inline))
          store.setInline(target.id, proposal.diff.inline, undefined, false);
      } else if (target.kind === "write" && proposal.nodes) {
        const nodes = proposal.nodes.map(fromRich);
        const { at } = target;
        if (at.blockId) store.replace(at.blockId, nodes);
        else store.insert(at.docId, at.parentId, at.index, nodes);
      }
    });
    close();
  }

  const doc = ui.canvasDoc;
  if (!target || !host.ai || !doc) return null;
  const writing = target.kind === "write";
  const list = writing ? siblings(target.at) : [];
  const following = writing && !target.at.blockId ? list[target.at.index]?.id : undefined;
  const anchorId = writing ? target.at.blockId ?? following ?? list[target.at.index - 1]?.id ?? target.at.parentId : target.id;
  const anchor = anchorId ? ui.blockEl(anchorId) : null;
  const fallback = doc.querySelector(".ecx-canvas-root")?.getBoundingClientRect();
  const box = anchor?.getBoundingClientRect() ?? fallback;
  const width = Math.max(0, Math.min(440, (doc.documentElement.clientWidth || 440) - 24));
  const left = Math.max(12, Math.min(box?.left ?? 12, doc.documentElement.clientWidth - width - 12));
  const top = (following || !anchor ? box?.top ?? 0 : box?.bottom ?? 0) + (doc.defaultView?.scrollY ?? 0) + (anchor ? 5 : 44);
  const toneLabel: Record<Tone, string> = { auto: t.aiwToneAuto, friendly: t.aiwToneFriendly, pro: t.aiwTonePro, sell: t.aiwToneSell };
  const lenLabel: Record<Length, string> = { short: t.aiwLenShort, medium: t.aiwLenMedium, long: t.aiwLenLong };
  function send() {
    if (!target || !prompt.trim()) return;
    void run(target, target.kind === "edit" ? { task: "custom", instruction: prompt.trim() } : undefined);
  }
  return createPortal(
    <div ref={panel} className="ecx-ai-inline" style={{ top, left, width }} data-ecx-ui="" data-ecx-ai-write={writing || undefined}
      data-ecx-ai-edit={!writing || undefined} aria-label={writing ? labels.aiWrite : labels.aiAsk} onKeyDown={(event) => {
        if (event.key === "Escape") { event.stopPropagation(); close(); }
      }}>
      {!proposal && !waiting && (
        <form onSubmit={(event) => { event.preventDefault(); send(); }}>
          <label className="ecx-ai-label" htmlFor="ecx-ai-prompt">{writing ? labels.aiWrite : labels.aiAsk}</label>
          <textarea id="ecx-ai-prompt" className="ecx-input" rows={2} value={prompt} onChange={(event) => setPrompt(event.target.value)}
            placeholder={writing ? labels.aiWritePrompt : labels.aiCustomPrompt} data-ai-write-prompt
            onKeyDown={(event) => { if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) { event.preventDefault(); send(); } }} />
          {writing ? <>
            {!prompt && <div className="ecx-ai-chips" role="group" aria-label={t.aiwTryTitle}>
              {[t.aiwEx1, t.aiwEx2, t.aiwEx3, t.aiwEx4].map((text) => <button key={text} type="button" className="ecx-chip" onClick={() => setPrompt(text)}>{text}</button>)}
            </div>}
            <div className="ecx-ai-opts">
              <label className="ecx-ai-opt"><span>{t.aiwTone}</span>
                <select className="ecx-input" value={tone} onChange={(event) => setTone(event.target.value as Tone)}>{TONES.map((key) => <option key={key} value={key}>{toneLabel[key]}</option>)}</select></label>
              <label className="ecx-ai-opt"><span>{t.aiwLength}</span>
                <select className="ecx-input" value={length} onChange={(event) => setLength(event.target.value as Length)}>{LENGTHS.map((key) => <option key={key} value={key}>{lenLabel[key]}</option>)}</select></label>
            </div>
            <label className="ecx-check"><input type="checkbox" checked={structured} onChange={(event) => setStructured(event.target.checked)} />{t.aiwStructured}</label>
          </> : <div className="ecx-ai-chips">
            {quickTasks(labels).map(({ label, ...task }) => <button key={label} type="button" className="ecx-chip" onClick={() => void run(target, task)}>{label}</button>)}
          </div>}
          <button type="submit" className="ecx-btn ecx-btn-primary" disabled={!prompt.trim()} data-ai-write-run>{writing ? labels.aiWriteRun : labels.aiAsk}</button>
        </form>
      )}
      {waiting && <p role="status">{labels.aiWorking}</p>}
      {error && <p className="ecx-ai-error" role="alert">{error}</p>}
      {stale && <p className="ecx-ai-error" role="alert">{labels.aiStale}</p>}
      {proposal?.nodes && !stale && <div className="ecx-ai-insertion" data-ecx-ai-result inert><NodesView nodes={proposal.nodes} /></div>}
      {proposal?.diff && !stale && <span className="ecx-ai-label" data-ecx-ai-result>{labels.aiReviewText}</span>}
      <div className="ecx-popover-actions">
        <button type="button" className="ecx-btn" onClick={close}>{labels.aiDiscard}</button>
        {waiting && <button type="button" className="ecx-btn" onClick={stop}>{labels.aiStop}</button>}
        {!waiting && (proposal || error) && <button type="button" className="ecx-btn" onClick={() => void run(target, last.current, stale ? "" : lastFollow.current, proposal ?? undefined)}>{labels.aiRetry}</button>}
        {!waiting && proposal && !stale && <button type="button" className="ecx-btn ecx-btn-primary" onClick={apply}
          data-ai-write-insert={writing || undefined} data-ai-apply={writing ? undefined : "replace"}>{writing ? labels.aiInsert : labels.aiAccept}</button>}
      </div>
      {!waiting && proposal && !stale && (
        <form className="ecx-ai-follow" onSubmit={(event) => { event.preventDefault(); if (follow.trim()) void run(target, last.current, follow.trim(), proposal); }}>
          <input className="ecx-input" aria-label={labels.aiFollow} placeholder={labels.aiFollow} value={follow} onChange={(event) => setFollow(event.target.value)} />
          <button type="submit" className="ecx-btn" disabled={!follow.trim()}>{labels.aiFollow}</button>
        </form>
      )}
    </div>, doc.body,
  );
}

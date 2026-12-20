import { Sparkles } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useEditor, useEditorState, useUiTick, type AiGhost, type AiTextRequest, type AiWriteLocation } from "../context";
import type { RichNode } from "@ecomcx/ecomweb-content";
import { AiGhostView } from "../canvas/ai-ghost";
import { Button, Checkbox, Chip, Field, Row, Select, Spinner, Status, Surface, TextInput, Textarea } from "../../kit";
export { AiGhostView };
import { fromRich, inlineLength, inlineText, splitInline, type BNode } from "../core/model";
import { inlineNodes, markdownToNodes } from "../core/markdown";
import { useMsgs } from "../i18n";
import { Dropdown, MenuItem, ToolButton } from "./toolbar";
import { createPortal } from "react-dom";
import { applyTextProposal, stripPlaceholders } from "../text/ai-diff";
import { showAiDiff } from "../text/ai-decoration";
import { aiWaitText } from "./ai-wait";
import { reserveSpace } from "./ai-reserve";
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
  // Khối trống: các lệnh sửa chữ vô nghĩa → nút AI mở thẳng hộp viết mới tại chỗ
  if (!inlineText(block.inline ?? []).trim())
    return <ToolButton label={labels.aiWrite} onClick={() => ui.openAiText?.(block.id)} data-ai-write-here>
      <span className="ecx-tool-text"><Sparkles className="ecx-icon" />{labels.ai}</span></ToolButton>;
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
  const tell = (message: string) => (host.notify ? host.notify(message, "error") : window.alert(message));
  const run = async () => {
    if (!Number.isFinite(id) || id <= 0) { tell(labels.aiAltNoMedia); return; }
    setBusy(true);
    try { setAttrs({ alt: (await host.ai!.altText!(id, labels.lang === "vi" ? "Vietnamese" : "English")).trim() }); }
    catch (e) { tell((e as Error).message); }
    finally { setBusy(false); }
  };
  return <ToolButton label={labels.aiAlt} onClick={() => void run()} disabled={busy} aria-busy={busy || undefined} data-ai-alt>
    {busy ? <Spinner /> : <Sparkles className="ecx-icon" />}<span className="ecx-tool-text">Alt</span></ToolButton>;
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

/** Bỏ lớp ```markdown … ``` model đôi khi bọc quanh câu trả lời (cả khi đang stream, chưa có dấu đóng). */
const stripFence = (text: string) => text.replace(/^\s*```[\w-]*[ \t]*\n?/, "").replace(/\n?```\s*$/, "");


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
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    if (!waiting) return;
    setSeconds(0);
    const started = Date.now(), timer = setInterval(() => setSeconds((Date.now() - started) / 1000), 1000);
    return () => clearInterval(timer);
  }, [waiting]);
  const [error, setError] = useState("");
  const request = useRef<AbortController | null>(null);
  const last = useRef<AiTextRequest | undefined>(undefined);
  const lastFollow = useRef("");
  const panel = useRef<HTMLDivElement>(null);
  const reserve = useRef<HTMLElement | null>(null); // khối cần chừa chỗ (đặt lúc vẽ)
  /** Chữ AI đã stream về của lượt đang chạy (Dừng giữa chừng thì giữ lại phần này). */
  const partial = useRef<{ source: Source; text: string } | null>(null);
  useSyncExternalStore(ui.subscribeAiGhost, () => ui.aiGhostVersion);

  /** Chữ AI (đủ hoặc mới stream được một phần) → đề xuất: sửa = diff trên đoạn, viết = cây khối. */
  function proposalFrom(source: Source, text: string, nodes?: unknown[]): Proposal | null {
    if (source.kind === "edit") {
      const body = stripPlaceholders(text).trim();
      if (!body) return null;
      const rich = body.split(/\r?\n/).flatMap((line, index): RichNode[] => [...(index ? [{ type: "hardBreak" }] : []), ...inlineNodes(line)]);
      return { source, text: body, diff: applyTextProposal(source.inline, source.from, source.to, rich) };
    }
    const body = stripPlaceholders(stripFence(text)).trim();
    const list = Array.isArray(nodes) && nodes.length ? nodes as RichNode[] : markdownToNodes(body);
    return list.length ? { source, text: body, nodes: list } : null;
  }

  function stop() {
    request.current?.abort();
    request.current = null;
    setWaiting(false);
  }
  /**
   * Nút Dừng: huỷ request. Viết mới thì giữ phần AI đã viết (chèn được, hỏi tiếp được) — mạng / model chậm không mất công chờ;
   * sửa chữ thì bỏ (chấp nhận nửa câu sẽ cắt mất phần sau của đoạn).
   */
  function halt() {
    const got = partial.current;
    stop();
    const kept = got?.source.kind === "write" ? proposalFrom(got.source, got.text) : null;
    setProposal(kept);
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
    // Stream: vẽ chữ đã nhận ngay tại chỗ, gộp theo khung hình (model nhanh không bắt vẽ lại từng mẩu nhỏ)
    partial.current = null;
    const win = ui.canvasDoc?.defaultView ?? window;
    let frame = 0;
    const onText = (text: string) => {
      if (request.current !== controller) return;
      partial.current = { source, text };
      if (frame) return;
      frame = win.requestAnimationFrame(() => {
        frame = 0;
        if (request.current === controller && partial.current) setProposal(proposalFrom(partial.current.source, partial.current.text));
      });
    };
    try {
      let result: Proposal | null;
      if (source.kind === "edit" && task) {
        const text = inlineText(splitInline(splitInline(source.inline, source.from)[1], source.to - source.from)[0]);
        if (!text.trim()) throw new Error(labels.aiEmptySelection);
        result = proposalFrom(source, await host.ai.run(context ? "custom" : task.task, text, {
          language: task.language,
          instruction: context ? `Revise the previous proposal according to the follow-up request. Return only the updated text.${context}` : task.instruction,
          signal: controller.signal, onText,
        }));
      } else {
        const full = composePrompt(prompt, { tone, length, structured }) + context;
        const response = host.ai.write ? await host.ai.write(full, { signal: controller.signal, onText }) : { text: await host.ai.run("write", full, { signal: controller.signal, onText }) };
        result = proposalFrom(source, response.text ?? "", response.nodes);
      }
      if (!result) throw new Error("");
      if (request.current === controller) { setProposal(result); setFollow(""); }
    } catch (e) {
      if (request.current === controller) { setProposal(previous ?? null); setError(friendlyError((e as Error).message ?? "", t)); }
    } finally {
      if (frame) win.cancelAnimationFrame(frame);
      if (request.current === controller) { request.current = null; setWaiting(false); partial.current = null; }
    }
  }

  const handlers = useRef({ openText: (_: string, _task?: AiTextRequest) => {}, openWrite: (_: AiWriteLocation) => {} });
  handlers.current = {
    openText(id, task) {
      // Khối chữ trống: không có gì để sửa → viết mới, kết quả thay đúng khối trống đó
      const loc = store.locate(id);
      if (loc && !inlineText(loc.block.inline ?? []).trim()) {
        handlers.current.openWrite({ blockId: id, docId: loc.docId, parentId: loc.parent?.id ?? null, index: loc.index });
        return;
      }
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
    if (!view || !proposal?.diff || stale) return;
    showAiDiff(view, proposal.diff.changes);
    return () => { if (!view.isDestroyed) showAiDiff(view, []); };
  }, [view, proposal, stale]);

  // Viết mới: bản AI nằm ngay trong bài (thay đoạn trống / chèn đúng vị trí), lớn dần theo chữ stream về
  const ghost = useMemo<AiGhost | null>(() => target?.kind === "write" && proposal?.nodes && !stale
    ? { docId: target.at.docId, parentId: target.at.parentId, index: target.at.index, replaces: target.at.blockId, nodes: proposal.nodes, writing: waiting }
    : null, [target, proposal, stale, waiting]);
  useLayoutEffect(() => {
    ui.setAiGhost(ghost);
    return () => ui.setAiGhost(null);
  }, [ui, ghost]);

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

  // Hộp nổi nằm trên chữ: chừa chỗ để không đè đoạn kế tiếp (đo lại mỗi lần vẽ, trả margin cũ khi đóng / đổi chỗ)
  useLayoutEffect(() => {
    const r = reserve.current, h = panel.current?.offsetHeight;
    if (!r || !h) return;
    return reserveSpace(r, h + 10, "bottom");
  });

  const doc = ui.canvasDoc;
  if (!target || !host.ai || !doc) { reserve.current = null; return null; }
  const writing = target.kind === "write";
  const list = writing ? siblings(target.at) : [];
  const following = writing && !target.at.blockId ? list[target.at.index]?.id : undefined;
  const anchorId = writing ? target.at.blockId ?? following ?? list[target.at.index - 1]?.id ?? target.at.parentId : target.id;
  // Đã có bản AI trong bài: hộp nằm ngay dưới nó (chỉ còn nút duyệt), không che chữ đang hiện
  const ghostEl = ghost ? doc.querySelector<HTMLElement>("[data-ecx-ai-ghost]") : null;
  const anchor = ghostEl ?? (anchorId ? ui.blockEl(anchorId) : null);
  const fallback = doc.querySelector(".ecx-canvas-root")?.getBoundingClientRect();
  const box = anchor?.getBoundingClientRect() ?? fallback;
  const width = Math.max(0, Math.min(440, (doc.documentElement.clientWidth || 440) - 24));
  const left = Math.max(12, Math.min(box?.left ?? 12, doc.documentElement.clientWidth - width - 12));
  const top = (!ghostEl && (following || !anchor) ? box?.top ?? 0 : box?.bottom ?? 0) + (doc.defaultView?.scrollY ?? 0) + (anchor ? (ghostEl ? 10 : 5) : 44);
  reserve.current = anchor && (ghostEl || !following) ? anchor : null; // hộp dưới khối: chừa chỗ phía dưới (hộp chèn trước khối kế thì không — margin đẩy luôn hộp)
  const toneLabel: Record<Tone, string> = { auto: t.aiwToneAuto, friendly: t.aiwToneFriendly, pro: t.aiwTonePro, sell: t.aiwToneSell };
  const lenLabel: Record<Length, string> = { short: t.aiwLenShort, medium: t.aiwLenMedium, long: t.aiwLenLong };
  function send() {
    if (!target || !prompt.trim()) return;
    void run(target, target.kind === "edit" ? { task: "custom", instruction: prompt.trim() } : undefined);
  }
  const retry = () => void run(target, last.current, stale ? "" : lastFollow.current, proposal ?? undefined);
  return createPortal(
    <Surface ref={panel} className="ecx-ai-inline" style={{ top, left, width }} data-ecx-ui="" data-ecx-ai-write={writing || undefined}
      data-ecx-ai-edit={!writing || undefined} aria-label={writing ? labels.aiWrite : labels.aiAsk}
      // Bấm nút không lấy tiêu điểm khỏi ô nhập: rời ô làm khối bên dưới đổi cỡ → hộp dịch chỗ giữa lúc nhấn và nhả, cú bấm trượt (Safari, Firefox)
      onMouseDown={(event) => { if ((event.target as Element).closest("button")) event.preventDefault(); }}
      onKeyDown={(event) => {
        if (event.key === "Escape") { event.stopPropagation(); close(); }
      }}>
      {!proposal && !waiting && (
        <form onSubmit={(event) => { event.preventDefault(); send(); }}>
          <Row stack>
            <Field label={writing ? labels.aiWrite : labels.aiAsk}>
              <Textarea rows={2} value={prompt} onChange={(event) => setPrompt(event.target.value)}
                placeholder={writing ? labels.aiWritePrompt : labels.aiCustomPrompt} data-ai-write-prompt
                onKeyDown={(event) => { if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) { event.preventDefault(); send(); } }} />
            </Field>
            {writing ? <>
              {!prompt && <Row className="ecx-ai-chips" role="group" aria-label={t.aiwTryTitle}>
                {[t.aiwEx1, t.aiwEx2, t.aiwEx3, t.aiwEx4].map((text) => <Chip key={text} onClick={() => setPrompt(text)}>{text}</Chip>)}
              </Row>}
              <Row>
                <Field label={t.aiwTone} className="ek-grow">
                  <Select value={tone} onChange={(event) => setTone(event.target.value as Tone)} options={TONES.map((key) => ({ value: key, label: toneLabel[key] }))} />
                </Field>
                <Field label={t.aiwLength} className="ek-grow">
                  <Select value={length} onChange={(event) => setLength(event.target.value as Length)} options={LENGTHS.map((key) => ({ value: key, label: lenLabel[key] }))} />
                </Field>
              </Row>
              <Checkbox checked={structured} onChange={(event) => setStructured(event.target.checked)} label={t.aiwStructured} />
            </> : <Row className="ecx-ai-chips">
              {quickTasks(labels).map(({ label, ...task }) => <Chip key={label} onClick={() => void run(target, task)}>{label}</Chip>)}
            </Row>}
            <Row end>
              <Button onClick={close}>{labels.aiDiscard}</Button>
              <Button type="submit" variant="primary" icon={<Sparkles />} disabled={!prompt.trim()} data-ai-write-run>{writing ? labels.aiWriteRun : labels.aiAsk}</Button>
            </Row>
          </Row>
        </form>
      )}
      {(proposal || waiting || error) && <Row stack>
        {waiting && <Status busy>{aiWaitText(labels, seconds, !!proposal)}</Status>}
        {error && <Status tone="error" className="ecx-ai-error">{error}</Status>}
        {stale && <Status tone="error" className="ecx-ai-error">{labels.aiStale}</Status>}
        {proposal?.diff && !stale && !waiting && <Status><span data-ecx-ai-result>{labels.aiReviewText}</span></Status>}
        <Row end>
          <Button onClick={close}>{labels.aiDiscard}</Button>
          {waiting && <Button onClick={halt}>{labels.aiStop}</Button>}
          {!waiting && (proposal || error) && <Button onClick={retry}>{labels.aiRetry}</Button>}
          {!waiting && proposal && !stale && <Button variant="primary" onClick={apply}
            data-ai-write-insert={writing || undefined} data-ai-apply={writing ? undefined : "replace"}>{writing ? labels.aiInsert : labels.aiAccept}</Button>}
        </Row>
        {!waiting && proposal && !stale && (
          <form onSubmit={(event) => { event.preventDefault(); if (follow.trim()) void run(target, last.current, follow.trim(), proposal); }}>
            <Row>
              <TextInput className="ek-grow" aria-label={labels.aiFollow} placeholder={labels.aiFollow} value={follow} onChange={(event) => setFollow(event.target.value)} />
              <Button type="submit" disabled={!follow.trim()}>{labels.aiFollow}</Button>
            </Row>
          </form>
        )}
      </Row>}
    </Surface>, doc.body,
  );
}

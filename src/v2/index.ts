/**
 * @ecomcx/ecomweb-editor/v2 — trình soạn dạng cây khối (không phải một tài liệu văn bản liền):
 * khung soạn là iframe mang CSS của website, sửa header/footer ngay trong template, một lịch sử hoàn tác xuyên tài liệu,
 * mỗi khối chữ là một ProseMirror nhỏ (gõ tiếng Việt ổn định). Đọc/ghi đúng định dạng của @ecomcx/ecomweb-content.
 */
export { BlockEditor, DeviceSwitcher, EditorProvider, EditorOverlays, saveAll, blocksFromContent, contentFromBlocks, splitContent, type BlockEditorProps, type EditorProviderProps } from "./editor";
export { Canvas, DEVICE_WIDTH, type CanvasProps, type Device } from "./canvas/canvas";
export { BlockToolbar, BlockContextMenu, DropIndicator, ToolButton, Dropdown, MenuItem } from "./ui/toolbar";
export { InserterPanel, InserterPopover, rankOptions, useInsertOptions, type InsertOption } from "./ui/inserter";
export { Inspector } from "./ui/inspector";
export { STYLE_CONTROL_IDS, STYLE_SECTION_IDS, STYLE_FIELD_IDS, controlFilter } from "./ui/style-supports";
export { AttrForm } from "./ui/attr-form";
export { MediaPlaceholder, TextPlaceholder, LinkPlaceholder, PickPlaceholder, AddBlockButton, AddItemButton, MissingNote, type MediaPlaceholderProps, type TextPlaceholderProps, type LinkPlaceholderProps, type PickPlaceholderProps, type AddBlockButtonProps } from "./ui/placeholders";
export { MediaActions, useFileDrop } from "./ui/media-actions";
export { placeholderFields } from "./blocks/compat";
export { ListView, blockLabel } from "./ui/list-view";
export { Block, InnerBlocks, NestedDoc, DocBlocks, Appender, FallbackEdit, useBlockProps } from "./canvas/block-list";
export { RichText, richViews, type RichTextProps } from "./text/rich-text";
export { EditorContext, EditorUi, useEditor, useEditorState, useUiTick, useDocScope, useDynamicData, LoopPostContext, type EditorContextValue } from "./context";
export { EditorStore, type DocRecord, type EditorState, type EditingMode, type Selection, type Caret } from "./core/store";
export { BlockTypeRegistry, type BlockType, type BlockEditProps, type BlockProps, type BlockVariation, type BlockTransform, type BlockCategory } from "./core/registry";
export { registerCoreBlocks, coreBlockTypes } from "./blocks";
export { blocksFromDoc, docFromBlocks, fromRich, toRich, makeBlock, cloneBlock, newId, kindOf, setBlockKind, setInlineType, inlineText, inlineNodeText, type BNode, type BlockKind } from "./core/model";
export { findBlock, flatten, mapBlock, insertBlocks, removeBlocks, moveBlocks } from "./core/ops";
export { canContain, fixTree, setStructureRule, type StructureRule } from "./core/structure";
export { htmlToRich, textToRich, richToHtml, BLOCKS_MIME } from "./core/clipboard";
export { viV2, enV2, labelsV2, type V2Labels } from "./labels";
export { registerLocale, availableLocales, type Messages } from "../i18n";
export type { EditorHost, LinkHit, DocumentHost, DynamicData, DynamicPost, QueryArgs, Choice, ChoiceKind, NestedDocRef, LoadedDoc, SavedContent } from "./core/host";
export { MoreMenu, PreferencesModal, ShortcutsModal, CodeEditor, Breadcrumbs } from "./ui/options";
export { PrefsStore, localPrefsStorage, usePrefs, DEFAULT_PREFS, type EditorPrefs, type PrefsStorage } from "./prefs";
export { NoteMarks, type NoteMark, type NoteMarksProps } from "./ui/notes";
export type { NoteAnchor } from "./core/notes";
export { DocTitle } from "./ui/doc-title";
export { registerIcons } from "./ui/icon-svg";
export { registerBindingSource, unregisterBindingSource, bindingSources, BindingsPanel, BoundText, useBindingPreview, CORE_BINDABLE, type EditorBindingSource, type Binding } from "./ui/bindings";
export { storeAnimation as registerAnimation, dropAnimation as unregisterAnimation, pluginAnimations, type MotionEffect } from "../shared/animation-store";
export { defineBlock, type BlockDefinition } from "@ecomcx/ecomweb-content";
export { registerBlock, unregisterBlock, registeredBlocks, type RegisterBlockOptions } from "../shared/block-defs";
export { AiKey } from "./ui/attr-form";
export { registerBlockPanel, unregisterBlockPanel, blockPanels, registerBlockAction, unregisterBlockAction, onBlockReady, registerBlockAssets, type BlockPanel, type BlockPanelProps, type BlockAction, type BlockActionContext, type BlockReadyFn, type BlockAsset } from "../shared/panel-store";
export { registerPattern, unregisterPattern, registeredPatterns, registerCorePatterns, patternNodes, PATTERN_CATEGORIES, type Pattern } from "../shared/patterns";
export { viLabels, enLabels, labelsLegacy, type EditorLabels } from "../shared/labels";
export { StylePanel } from "../shared/style-panel";
export { cleanPastedHtml } from "../shared/paste";
export type { ContentDoc, MediaItem, MediaKind, MediaProvider, MediaSize } from "../shared/types";

export { ChangePreview, type ChangePreviewProps } from "./canvas/change-preview";
export { mergeDecisions, restoreSections, type ChangeMarks, type ChangeDecisions } from "./canvas/change-decisions";
export { aiWritten, resetAiHistory } from "./ai/history";
export { runAiOps, AiSession, AI_OP_NAMES, AI_MAX_OPS, type AiOp, type AiBlockSpec, type AiChange, type AiRunOptions, type AiRunResult, type AiStepEvent } from "./ai/run-ops";
export { aiSafeAttrs, aiSafeValue, secretName } from "./ai/controls";
export { AI_COMMAND_NAMES, aiControls, aiStyleFields, normalizeValue, type AiControl } from "./ai/commands";
export { aiOutline, type OutlineOptions } from "./ai/outline";
export type { AiOpResult } from "./ai/run-ops";
export { buildSection, type AiBuildSpec, type AiBuildOptions } from "./ai/build";
export { useAiReview } from "./ai/review-ui";
export type { ReviewGroup, ReviewItem } from "./ai/groups";
export { keepAll as aiKeepAll, undoAll as aiUndoAll, discardChange as aiDiscardChange, keepChange as aiKeepChange } from "./ai/review";

export { useAiChat, type UseAiChatOptions } from "./ai/chat/use-ai-chat";
export type { AiChatPort, AiChatRequest, AiChatEvent, AiChatMessage, AiChatTurnInput, AiChatFields, AiChatExtraRun, AiChatRewind, AiChatFeedback } from "./ai/chat/port";
export { aiUi, preparePostOps, editorOutline, editorSelection, type AiOp as ChatCommand, type OpResult as ChatOpResult, type DraftEdit } from "./ai/chat/ops";
export { designCatalog, type BindingValues } from "./ai/chat/catalog";
export { batchReceiptResults } from "./ai/chat/safety";
export type { DraftFields } from "./ai/chat/checkpoints";
export { splitDots } from "./ai/chat/activity";
export { chatText } from "./ai/chat/text";
export { AiChatPanel, type AiChatPanelProps, type AiChatComposerSlot, type AiChatController } from "./ai/chat/panel";
export { AiChatActions, type AiChatMessageAction } from "./ai/chat/actions";
export type { AiChatTooltip } from "./ai/chat/review-dock";

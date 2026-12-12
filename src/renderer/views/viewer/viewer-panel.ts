// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
/**
 * viewer-panel.js — Unified viewer component for CodeMirror-based panels.
 *
 * A single component used by plan viewer, memory viewer, and file panel.
 * Manages toolbar, editor, preview area, and all interactions.
 * Watches files for external changes and reloads automatically.
 *
 * Toolbar buttons are shown/hidden automatically based on file type:
 *   - Preview: shown for markdown, HTML and JSON/JSONC files (JSON opens as a tree)
 *   - Images, PDFs and PowerPoint: read-only previews with text editing controls hidden
 *   - Wrap: shown for text (defaults on for markdown, off for others)
 *   - Save: shown if onSave is provided
 *   - Open in default app: always shown
 *   - Share: macOS share menu, shown while a file is open
 *   - Reveal in Finder/Explorer: shown while a file is open
 *   - Smaller / larger text: always shown for text, just before Preview
 *   - Open in a window of its own: shown if onPopOut is provided
 *   - Close: shown if onClose is provided
 *   - Copy path/content: shown if opted in
 *
 * With `autosaveMs`, an edit is saved that long after the typing stops
 * (the Note's pad); Save and Cmd/Ctrl+S still work as everywhere else.
 *
 * The editor is the app's one editor (createCodeEditor, codemirror-bundle.js).
 * Its find bar (Cmd/Ctrl+F, replace with ⌥⌘F or Ctrl+H), go to line (Ctrl+G)
 * and go to symbol (Cmd/Ctrl+Shift+O) open from the toolbar too, from its
 * Find button, and when no field has the focus (the last viewer used); in a
 * Markdown or JSON preview Cmd/Ctrl+F searches the rendered text. The title
 * shows a dot while there are unsaved changes; a viewer asked to show another
 * file in their place asks about them first (confirmLeave). A change on disk
 * while there are none reloads the text in place, keeping the cursor; with
 * unsaved changes it asks (Reload, Keep Mine, Compare) instead of losing them.
 *
 * In a file that can be saved (not an autosaving pad) the gutter marks the new,
 * edited and removed lines (editor/change-marks.mjs), measured from git's
 * staged copy of the file or, when git has none, from the text as opened. The
 * staged copy is read again after a save, a change on disk, and when the window
 * or the editor gets the focus.
 *
 * Unsaved text is never held by the editor alone: a moment after the typing
 * pauses, and when the window closes, it goes into the file's draft
 * (file-drafts.js), which any viewer opening the file puts back, after a
 * restart too. Viewers of the same file, in this window or another, show the
 * same unsaved text. A save, or Don't Save, drops the draft.
 *
 * A link of a Markdown preview never moves the window: a section is scrolled
 * to, a web address goes to the browser, a file opens in the app.
 *
 * Depends on: viewer-toolbar.js, codemirror-bundle.js, markdown-links.js,
 * terminal-zoom.js (the zoom wheel)
 */

import { resolveHtmlImages, resolveImageHref } from './markdown-images';
import { createElement } from 'react';
import type { EditorView } from '@codemirror/view';
import type { Compartment } from '@codemirror/state';
import { mountIsland } from '../../app/mount';
import { JsonReader } from './json-reader';
import type { JsonReaderState } from './json-reader';
import { ViewerPanelView, initialViewerPanelUi } from './ViewerPanelView';
import type { ViewerPanelHooks, ViewerPanelUi, ViewerPreviewContent } from './ViewerPanelView';
import { createViewerToolbar, setToolbarButton } from './viewer-toolbar';
import { headingSlugs, parseMarkdownLink } from '../../../../shared/src/markdown-links';
import { sanitizeMarkdownHtml } from '../../ui/markdown-html';
import { pageEditor, pageMarked } from '../../app/page-vendors';
import type { PageEditor } from '../../app/page-vendors';
import type { ViewerToolbarApi } from './viewer-toolbar';
import { alertOnTarget } from '../../ui/overlay-target';
import { listenOnBothWindows } from '../sidebar/owner-document';
import { registerKeys } from '../../app/keymap/keymap';
import { createZoomWheelListener } from '../../terminal/terminal-zoom';

// ── Types of what this file talks to ────────────────────────────────

/** The editor of a viewer: CodeMirror's view, with the wrap compartment the factories attach. */
export type ViewerEditorView = EditorView & { _wrapCompartment?: Compartment };

/** What a file's syntax check found (null for a file without one). */
export type ViewerSyntax = { errors: number; warnings: number; first: string } | null;

/** The viewer toolbar's handle (viewer-toolbar.tsx, createViewerToolbar). */
export type ViewerToolbarHandle = ViewerToolbarApi;

export interface ViewerToolbarOptions {
  copyPath: boolean;
  copyContent: boolean;
  preview: boolean;
  wrap: boolean;
  find: boolean;
  gotoLine: boolean;
  save: boolean;
  openExternal: boolean;
  share: boolean;
  reveal: boolean;
  fontSize: boolean;
  popOut: boolean;
  close: boolean;
}

/** A place in a file, 1-based (Go Back and Go Forward keep these). */
export interface ViewerPlace {
  filePath: string;
  line?: number;
  column?: number;
}

export interface ViewerHistory {
  back: ViewerPlace[];
  forward: ViewerPlace[];
}

/** What a file's unsaved text did (file-drafts.js): kept ('dirty') or dropped ('clean'). */
export interface ViewerDraftChange {
  filePath?: string;
  state?: string;
  content?: string | null;
  base?: string | null;
}

export type ViewerSaveResult = { ok?: boolean; error?: string } | null | undefined | void;

/** The Preview/Source choice kept under `key`: `byDefault` until one is made. */
function storedPreview(key: string | undefined, byDefault: boolean): boolean {
  if (!key) return false;
  const value = localStorage.getItem(key);
  return value === null ? byDefault : value === 'true';
}

export interface ViewerPanelOptions {
  onSave?: (filePath: string, content: string, options?: { create: boolean }) => Promise<ViewerSaveResult> | ViewerSaveResult;
  onClose?: () => void;
  onPopOut?: () => void;
  autosaveMs?: number;
  copyPath?: boolean;
  copyContent?: boolean;
  language?: string;
  storageKey?: string;
  /** A Markdown file opens formatted while `storageKey` holds no choice yet (then the last choice wins). */
  previewByDefault?: boolean;
  openFile?: (filePath: string, at: { line?: number; column?: number }) => Promise<false | ViewerPanel | void> | false | ViewerPanel | void;
  openLinked?: (filePath: string, at: { line?: number; column?: number; anchor?: string }) => Promise<false | ViewerPanel | void> | false | ViewerPanel | void;
  history?: ViewerHistory;
  onDirtyChange?: (dirty: boolean) => void;
  onSyntaxChange?: (syntax: ViewerSyntax) => void;
}

/** What open() takes besides the text: how a file read for the panel is shown, and where. */
export interface ViewerOpenPreview {
  fresh?: boolean;
  missing?: boolean;
  previewUrl?: string;
  previewType?: string;
  base64?: string;
  mimeType?: string;
  line?: number;
  column?: number;
}

/** What api().readFileForPanel answers. */
export type ViewerFileResult = ViewerOpenPreview & { ok?: boolean; error?: string; content: string };

/** The members of window.api this file calls (window.api is typed loosely: see common/ipc/types.ts). */
interface ViewerApi {
  platform: string;
  readFileForPanel?(filePath: string): Promise<ViewerFileResult>;
  watchFile?(filePath: string): unknown;
  unwatchFile?(filePath: string): unknown;
  onFileChanged?(callback: (filePath: string) => void): unknown;
  onDraftChanged?(callback: (change: ViewerDraftChange) => void): unknown;
  getDraft?(filePath: string): { content?: unknown; base?: unknown } | null | undefined;
  setDraft?(filePath: string, draft: { content: string; base: string | null }): { ok?: boolean; error?: string } | null | undefined;
  removeDraft?(filePath: string, change?: ViewerDraftChange): unknown;
  getFileChangeBase?(filePath: string): Promise<{ base?: unknown } | null | undefined>;
  confirmUnsavedChanges?(name: string | undefined): Promise<string>;
  revealFile(filePath: string): unknown;
  openExternal(url: string): Promise<unknown>;
  openPath(target: string): Promise<unknown>;
  resolveDocumentLink(reference: string, fromFile: string): Promise<{
    directory?: boolean; viewable?: boolean; filePath: string; line?: number; column?: number;
  } | null | undefined>;
  openFileExternally(filePath: string, projectRoot: string | null): Promise<{ ok?: boolean; error?: string } | null | undefined>;
  shareFile(filePath: string): Promise<{ ok?: boolean; error?: string } | null | undefined>;
}

/** The page globals the viewer reads: what the head script (theme-boot.js) put on window, read when used. */
interface ViewerPageGlobals {
  AppTheme?: { frame(frame: HTMLIFrameElement, stylesheet: string): void };
}

const api = (): ViewerApi => window.api as unknown as ViewerApi;
const page = (): ViewerPageGlobals => window as unknown as ViewerPageGlobals;
/** clearTimeout of a timer that may not be set. */
type Timer = ReturnType<typeof setTimeout>;
/** The editor's own bars, remembered on the element it sits in (editor/find.ts). */
type EditorHost = HTMLElement & { _cmSearchBar?: unknown; _cmGotoLine?: unknown; _cmSymbolPicker?: unknown };
const clearTimer = (timer: Timer | null): void => clearTimeout(timer as Timer);

// The text size of every editor and Markdown preview, as steps of one pixel
// from their own size. One value for all of them, remembered, and followed by
// every open editor, in this window and in the others. Changed with A− / A+, or
// Ctrl + wheel (Cmd too on the Mac) over the text.
export const VIEWER_FONT_STEP_KEY = 'viewerFontStep';
export const VIEWER_FONT_STEP_MIN = -4;
export const VIEWER_FONT_STEP_MAX = 12;
export const VIEWER_FONT_STEP_EVENT = 'viewer-font-step';

export function clampViewerFontStep(step: unknown): number {
  const n = Math.round(Number(step));
  return Number.isFinite(n) ? Math.min(VIEWER_FONT_STEP_MAX, Math.max(VIEWER_FONT_STEP_MIN, n)) : 0;
}

export function readViewerFontStep(): number {
  try { return clampViewerFontStep(localStorage.getItem(VIEWER_FONT_STEP_KEY) || 0); } catch { return 0; }
}

export function setViewerFontStep(step: unknown): void {
  const value = clampViewerFontStep(step);
  try { localStorage.setItem(VIEWER_FONT_STEP_KEY, String(value)); } catch {}
  window.dispatchEvent(new CustomEvent(VIEWER_FONT_STEP_EVENT, { detail: value }));
}

export const IS_MAC_VIEWER = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

/**
 * Which of the editor's keys `e` is, as its find bar takes them
 * (codemirror-bundle.js, editor/find.mjs): find, replace, next, previous,
 * gotoLine, symbol; null for any other key.
 */
export function viewerFindKey(e: KeyboardEvent): string | null {
  const key = (e.key || '').toLowerCase();
  const mod = IS_MAC_VIEWER ? e.metaKey : e.ctrlKey;
  const replace = IS_MAC_VIEWER
    ? e.metaKey && e.altKey && !e.ctrlKey && e.code === 'KeyF'
    : e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey && key === 'h';
  if (replace) return 'replace';
  if (mod && !e.altKey && !e.shiftKey && key === 'f') return 'find';
  if (key === 'f3' || (IS_MAC_VIEWER && e.metaKey && !e.altKey && !e.ctrlKey && e.code === 'KeyG')) return e.shiftKey ? 'previous' : 'next';
  if (e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && key === 'g') return 'gotoLine';
  if (mod && e.shiftKey && !e.altKey && key === 'o') return 'symbol';
  return null;
}

export function isTypingTarget(target: unknown): boolean {
  const el = target as HTMLElement | null | undefined;
  return !!el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName || ''));
}

// Every viewer of this window, and the one used last: Cmd/Ctrl+F pressed where
// no field has the focus (a row of the sidebar, the page) opens its find bar.
export const viewerPanels = new Set<ViewerPanel>();
export let lastViewerPanel: ViewerPanel | null = null;

// How long after the last edit the draft is written, and the longest it waits
// while the typing goes on.
export const VIEWER_DRAFT_DELAY_MS = 300;
export const VIEWER_DRAFT_MAX_WAIT_MS = 2000;
// Told to the window when a file's draft is written or dropped (editor-tabs.js, files-view.js).
export const VIEWER_DRAFTS_EVENT = 'viewer-drafts-changed';

/**
 * A file's unsaved text was kept, or dropped: this window's viewers of it follow
 * (but `from`, which did it), and whoever lists the drafts is told.
 */
export function shareViewerDraft(change: ViewerDraftChange, from: ViewerPanel | null = null): void {
  for (const panel of viewerPanels) if (panel !== from) panel._draftChangedElsewhere(change);
  window.dispatchEvent(new CustomEvent(VIEWER_DRAFTS_EVENT, { detail: change }));
}

/** Whether two texts differ in their line breaks at most. */
export function sameViewerText(a: string | null | undefined, b: string | null | undefined): boolean {
  return pageEditor()?.cmNormalizeEol ? pageEditor()!.cmNormalizeEol!(a, '\n') === pageEditor()!.cmNormalizeEol!(b, '\n') : a === b;
}

/** What is typed in every viewer goes into the drafts now. False when one could not be written. */
export function flushViewerDrafts(): boolean {
  let kept = true;
  for (const panel of viewerPanels) if (!panel._flushDraft()) kept = false;
  return kept;
}

// One subscription for every viewer of this window: a file changed on disk, its
// unsaved text changed in another window, and the window closing.
let viewerEventsBound = false;

export function bindViewerEvents(): void {
  if (viewerEventsBound) return;
  viewerEventsBound = true;
  api().onFileChanged?.((changedPath) => {
    for (const panel of [...viewerPanels]) panel._onFileChanged(changedPath);
  });
  api().onDraftChanged?.((change) => {
    for (const panel of [...viewerPanels]) panel._draftChangedElsewhere(change);
    window.dispatchEvent(new CustomEvent(VIEWER_DRAFTS_EVENT, { detail: change }));
  });
  // Back from a terminal or another app: something may have been staged or committed.
  listenOnBothWindows('window', 'focus', () => {
    for (const panel of viewerPanels) if (panel.isShown()) panel._refreshChangeBase();
  });
  // What is typed goes into the drafts before the window does. One that cannot
  // be written holds the window until main has asked (will-prevent-unload).
  window.addEventListener('beforeunload', (event) => {
    if (flushViewerDrafts()) return;
    event.preventDefault();
    event.returnValue = false;
  });
}

// Cmd/Ctrl+F (and the other keys of the find bar) pressed where no field has
// the focus: the legacy script bound it when it loaded, so a page calls this
// once, where it loaded the script.
let viewerKeysBound = false;

export function installViewerPanelEvents(): void {
  if (viewerKeysBound) return;
  viewerKeysBound = true;
  // Added when the page installs, before the sidebar bridge: it never heard the sidebar's window, and still does not.
  registerKeys({ id: 'viewer-find', target: 'document', phase: 'bubble', windows: 'this', handler: (e) => {
    if (e.defaultPrevented) return;
    const action = viewerFindKey(e);
    if (!action || isTypingTarget(e.target)) return;
    for (const panel of viewerPanels) if (panel.container.contains(e.target as Node | null)) return;
    const shown = [...viewerPanels].filter(panel => panel.isShown());
    const panel = lastViewerPanel && shown.includes(lastViewerPanel) ? lastViewerPanel : shown[shown.length - 1];
    if (panel && panel.runFindKey(action, e)) e.preventDefault();
  } });
}

export class ViewerPanel {
  // Declared only: none is defined before the constructor (or the method)
  // that first sets it, as in the classic script.
  declare container: HTMLElement;
  declare opts: ViewerPanelOptions;
  declare _history: ViewerHistory;
  declare _draftTimer: Timer | null;
  declare _draftDue: number;
  declare _draftStored: boolean;
  declare _draftContent: string | null;
  declare _base: string | null;
  declare _applyingShared: boolean;
  declare _discarded: boolean;
  declare _missing: boolean;
  declare _dirtyShown: boolean;
  declare syntax: ViewerSyntax;
  declare filePath: string;
  declare editorView: ViewerEditorView | null;
  declare previewMode: boolean;
  declare wrapMode: boolean;
  declare _watchedPath: string | null;
  declare _saving: boolean;
  declare _savedContent: string | null;
  declare _autosaveTimer: Timer | null;
  declare _openedContent: string | null;
  declare _savedMarkBase: string | null;
  declare _changeBaseRequest: number;
  declare _changeBaseAt: number;
  declare previewType: string;
  declare _objectUrl: string | null;
  declare _openVersion: number;
  declare _jsonState: JsonReaderState;
  declare toolbar: ViewerToolbarHandle;
  declare editorEl: HTMLElement;
  declare previewFindHost: HTMLElement;
  declare _previewFindBar: ReturnType<NonNullable<PageEditor['cmCreatePreviewFind']>> | null;
  declare previewEl: HTMLElement;
  declare _onFontStep: (e: Event) => void;
  declare _onStorage: (e: StorageEvent) => void;
  declare previewUrl: string;
  declare _presentationBytes: Uint8Array | null;
  declare noticeEl: HTMLElement;
  declare conflictEl: HTMLElement;
  declare _diskContent: string;
  declare _compareView: { destroy(): void } | null;
  declare _compareHost: HTMLElement | null;
  /** What the panel's markup (ViewerPanelView, React) is drawn from, and the refs and handlers it gets. */
  declare _ui: ViewerPanelUi;
  declare _hooks: ViewerPanelHooks;
  declare _previewKey: number;

  /**
   * @param {HTMLElement} container - Parent element to render into
   * @param {Object} opts
   * @param {Function}  opts.onSave       - async (filePath, content) => result
   * @param {Function}  opts.onClose      - () => void
   * @param {Function}  opts.onPopOut     - () => void, opens the file in a window of its own
   * @param {number}    opts.autosaveMs   - save this long after the last edit (off when not given)
   * @param {boolean}   opts.copyPath     - Show copy-path button
   * @param {boolean}   opts.copyContent  - Show copy-content button
   * @param {string}    opts.language     - 'markdown' or 'auto' (default 'markdown')
   * @param {string}    opts.storageKey   - localStorage key for preview mode persistence
   * @param {Function}  opts.openFile     - async (filePath, { line, column }) => false | ViewerPanel | void, how
   *                                        the host opens another file (Go to Definition): the panel it opened it
   *                                        in when not this one; false (or none) and this viewer opens it
   * @param {Function}  opts.openLinked   - async (filePath, { line, column, anchor }) => ViewerPanel | void, how
   *                                        the host opens the file a Markdown link names, when not as `openFile`
   *                                        does: the panel it opened it in when not this one
   * @param {Object}    opts.history      - { back: [], forward: [] }, Go Back's places, shared by a host's tabs
   * @param {Function}  opts.onDirtyChange - (dirty) => void, as unsaved changes come and go
   * @param {Function}  opts.onSyntaxChange - ({ errors, warnings, first } | null) => void, as the syntax
   *                                        check of the file shown (a .env file's) finds something else
   */
  constructor(container: HTMLElement, opts: ViewerPanelOptions = {}) {
    this.container = container;
    this.opts = opts;
    // Where Go to Definition came from, for Go Back and Go Forward: { filePath, line, column }.
    this._history = opts.history || { back: [], forward: [] };

    // The draft: whether one is kept for the file shown, its text, and the
    // file's text the edits started from.
    this._draftTimer = null;
    this._draftDue = 0;
    this._draftStored = false;
    this._draftContent = null;
    this._base = null;
    // The text being put in the editor comes from disk or a draft, not the keyboard.
    this._applyingShared = false;
    this._discarded = false;
    // Unsaved text shown for a file that is no longer on disk.
    this._missing = false;
    this._dirtyShown = false;
    // What the file's syntax check found (see _updateSyntax): null for a file without one.
    this.syntax = null;

    // State
    this.filePath = '';
    this.editorView = null;
    this.previewMode = storedPreview(opts.storageKey, !!opts.previewByDefault);
    this.wrapMode = false;
    this._watchedPath = null;
    this._saving = false;
    // The text as last read from or written to disk: what an edit differs from.
    this._savedContent = null;
    this._autosaveTimer = null;
    // The file's text as first opened here, and the latest read of git's copy
    // of it: what the change marks are measured from.
    this._openedContent = null;
    // The text of the last save: from then on the marks show only what was typed since.
    this._savedMarkBase = null;
    this._changeBaseRequest = 0;
    this._changeBaseAt = 0;
    this.previewType = 'text';
    this._objectUrl = null;
    this._openVersion = 0;
    // Expanded nodes in the JSON reader, kept across reloads of the same file.
    this._jsonState = { open: null };

    // Create toolbar — always include preview, wrap, save; visibility managed in open()
    this.toolbar = createViewerToolbar({
      copyPath: !!opts.copyPath,
      copyContent: !!opts.copyContent,
      preview: true,
      wrap: true,
      find: true,
      gotoLine: true,
      save: !!opts.onSave,
      openExternal: true,
      share: api().platform === 'darwin',
      reveal: true,
      fontSize: true,
      popOut: !!opts.onPopOut,
      close: !!opts.onClose,
    });
    // The panel's markup is a React tree in the container: the editor's slot, the find
    // bar's anchor and the preview (ViewerPanelView). The toolbar goes first, before it.
    this._ui = initialViewerPanelUi();
    this._previewKey = 0;
    this._compareHost = null;
    this._previewFindBar = null;
    this._hooks = {
      editor: (element) => { if (element) this.editorEl = element; },
      compare: (element) => { if (element) this._compareHost = element; },
      findAnchor: (element) => { if (element) this.previewFindHost = element; },
      preview: (element) => { if (element) this.previewEl = element; },
      notice: (element) => { if (element) this.noticeEl = element; },
      conflict: (element) => { if (element) this.conflictEl = element; },
      onPreviewClick: (e) => this._onPreviewClick(e),
      onConflictClick: (e) => this._onConflictClick(e),
    };
    this._paint();
    container.insertBefore(this.toolbar.el, container.firstChild);

    // Hide preview initially (shown in open() if markdown)
    if (this.toolbar.previewBtn) setToolbarButton(this.toolbar, 'previewBtn', { hidden: true });

    // Wire toolbar events
    this._wireEvents();
    this._wireZoomWheel();

    this._applyFontStep(readViewerFontStep());
    this._onFontStep = (e) => this._applyFontStep((e as CustomEvent<number>).detail);
    window.addEventListener(VIEWER_FONT_STEP_EVENT, this._onFontStep);
    // Another window changed it (localStorage is shared by the app's windows).
    this._onStorage = (e) => {
      if (e.key === VIEWER_FONT_STEP_KEY) this._applyFontStep(readViewerFontStep());
    };
    window.addEventListener('storage', this._onStorage);

    // Listen for Cmd/Ctrl+S from CM editors
    container.addEventListener('cm-save', () => this._save());

    // The editor's keys from the toolbar and the preview; this panel as the last one used.
    container.addEventListener('keydown', (e) => this._onKeyDown(e));
    container.addEventListener('focusin', () => {
      lastViewerPanel = this;
      // Moving between the editor and its bars asks git once, not every time.
      if (Date.now() - this._changeBaseAt > 2000) this._refreshChangeBase();
    });
    viewerPanels.add(this);

    bindViewerEvents();
  }

  /** Draw the markup from `_ui` now (a root of the container, made the first time). */
  _paint(): void {
    mountIsland(this.container, createElement(ViewerPanelView, { ui: this._ui, hooks: this._hooks }), { sync: true });
  }

  /** Change the markup's state; drawn at once, and only when something differs. */
  _setUi(patch: Partial<ViewerPanelUi>): void {
    const keys = Object.keys(patch) as (keyof ViewerPanelUi)[];
    if (keys.every(key => this._ui[key] === patch[key])) return;
    this._ui = { ...this._ui, ...patch };
    this._paint();
  }

  /** The file changed on disk (main process). */
  _onFileChanged(changedPath: unknown): void {
    if (changedPath === this._watchedPath && !this._saving) this._reloadFromDisk();
  }

  _wireEvents(): void {
    const { toolbar, opts } = this;

    if (toolbar.previewBtn) {
      toolbar.previewBtn.addEventListener('click', () => this._togglePreview());
    }

    if (toolbar.wrapBtn) {
      toolbar.wrapBtn.addEventListener('click', () => this._toggleWrap());
    }

    if (toolbar.findBtn) {
      toolbar.findBtn.addEventListener('click', () => this.openFind());
    }

    if (toolbar.gotoLineBtn) {
      toolbar.gotoLineBtn.addEventListener('click', () => {
        if (this.previewMode) this._setPreview(false);
        if (this.editorView && pageEditor()?.cmOpenGotoLine) {
          pageEditor()!.cmOpenGotoLine!(this.editorView);
        }
      });
    }

    if (toolbar.saveBtn && opts.onSave) {
      toolbar.saveBtn.addEventListener('click', () => this._save());
    }

    if (toolbar.openExternalBtn) {
      toolbar.openExternalBtn.addEventListener('click', () => this._openExternally());
    }

    if (toolbar.shareBtn) {
      toolbar.shareBtn.addEventListener('click', () => this._share());
    }

    if (toolbar.revealBtn) {
      toolbar.revealBtn.addEventListener('click', () => {
        if (this.filePath) api().revealFile(this.filePath);
      });
    }

    if (toolbar.fontSmallerBtn) {
      toolbar.fontSmallerBtn.addEventListener('click', () => setViewerFontStep(readViewerFontStep() - 1));
    }

    if (toolbar.fontLargerBtn) {
      toolbar.fontLargerBtn.addEventListener('click', () => setViewerFontStep(readViewerFontStep() + 1));
    }

    if (toolbar.popOutBtn && opts.onPopOut) {
      toolbar.popOutBtn.addEventListener('click', () => opts.onPopOut!());
    }

    if (toolbar.closeBtn && opts.onClose) {
      toolbar.closeBtn.addEventListener('click', async () => {
        if (await this.confirmLeave()) opts.onClose!();
      });
    }

    if (toolbar.copyPathBtn) {
      toolbar.copyPathBtn.addEventListener('click', () => {
        navigator.clipboard.writeText(this.filePath);
        toolbar.flashCopyPath();
      });
    }

    if (toolbar.copyContentBtn) {
      toolbar.copyContentBtn.addEventListener('click', () => {
        const content = this.getContent();
        navigator.clipboard.writeText(content);
        toolbar.flashCopyContent();
      });
    }
  }

  /** The zoom wheel over the editor or the Markdown preview is A− / A+. */
  _wireZoomWheel(): void {
    const zoom = createZoomWheelListener({
      mac: IS_MAC_VIEWER, onStep: step => setViewerFontStep(readViewerFontStep() + step),
    });
    const options = { capture: true, passive: false };
    this.editorEl.addEventListener('wheel', zoom, options);
    // The other previews drawn there do not follow the text size.
    this.previewEl.addEventListener('wheel', (e) => {
      if (this.previewEl.className === 'markdown-preview') zoom(e);
    }, options);
  }

  /** Size the editor's text and the preview's: a step of one pixel from their own size. */
  _applyFontStep(step: unknown): void {
    const value = clampViewerFontStep(step);
    const backToPlace = this._holdPreviewPlace();
    this.container.style.setProperty('--viewer-font-step', String(value));
    backToPlace?.();
    const { fontSmallerBtn, fontLargerBtn } = this.toolbar;
    if (fontSmallerBtn) setToolbarButton(this.toolbar, 'fontSmallerBtn', { disabled: value <= VIEWER_FONT_STEP_MIN });
    if (fontLargerBtn) setToolbarButton(this.toolbar, 'fontLargerBtn', { disabled: value >= VIEWER_FONT_STEP_MAX });
    // CodeMirror measures its lines again for the new size.
    if (this.editorView) this.editorView.requestMeasure();
  }

  /**
   * Where the Markdown preview is being read, as a function that scrolls back
   * there once the text changed size: Chromium's scroll anchoring does not hold
   * it. Null at the top, and in a preview that is hidden or of another kind.
   */
  _holdPreviewPlace(): (() => void) | null {
    const view = this.previewEl;
    if (view?.className !== 'markdown-preview' || !view.scrollTop) return null;
    const top = view.getBoundingClientRect().top;
    const block = Array.from(view.children).find(child => child.getBoundingClientRect().bottom > top);
    if (!block) return null;
    const { top: blockTop, height } = block.getBoundingClientRect();
    const offset = blockTop - top;
    // A block that starts above the view keeps the same share of itself above.
    const share = offset < 0 ? offset / height : 0;
    return () => {
      const now = block.getBoundingClientRect();
      view.scrollTop += now.top - top - (offset < 0 ? share * now.height : offset);
    };
  }

  /**
   * Open a file in the viewer. `preview.fresh`: the text given replaces what is
   * typed (a save that changed the file). `preview.missing`: the file is gone
   * and `content` is what its kept draft started from.
   */
  open(title: string, filePath: string, content = '', preview: ViewerOpenPreview = {}): void {
    // What was typed in the file shown is kept before it goes.
    if (!preview.fresh) this._flushDraft();
    clearTimer(this._draftTimer);
    this._draftStored = false;
    this._draftContent = null;
    this._discarded = false;
    this._base = null;
    this._missing = !!preview.missing;
    this._hideNotice();
    this._unwatchFile();
    this._clearPreview();
    this._hideConflict();
    this._openVersion++;
    lastViewerPanel = this;

    const previousPath = this.filePath;
    this.filePath = filePath;
    if (previousPath !== filePath) {
      this._jsonState = { open: null };
      this.previewEl.scrollTop = 0;
    }
    this.previewUrl = preview.previewUrl || '';
    this.previewType = preview.previewType || (/\.html?$/i.test(filePath) ? 'html' : 'text');
    this.toolbar.setTitle(title);
    this.toolbar.setPath(filePath);
    if (this.toolbar.shareBtn) setToolbarButton(this.toolbar, 'shareBtn', { hidden: !filePath });
    if (this.toolbar.revealBtn) setToolbarButton(this.toolbar, 'revealBtn', { hidden: !filePath });

    const isMd = this._isMarkdown(filePath);
    const isJson = this._isJson(filePath);
    const isMedia = this._isMedia();
    const isHtml = this.previewType === 'html';

    // Show/hide preview button based on file type
    if (this.toolbar.previewBtn) {
      setToolbarButton(this.toolbar, 'previewBtn', { hidden: isMedia || !(isMd || isHtml || isJson) });
    }
    for (const key of ['wrapBtn', 'findBtn', 'gotoLineBtn', 'saveBtn', 'copyContentBtn', 'fontSmallerBtn', 'fontLargerBtn'] as const) {
      if (this.toolbar[key]) setToolbarButton(this.toolbar, key, { hidden: isMedia });
    }

    // Save preview preference before resetting
    // JSON opens in the reader unless this viewer was last switched to editing it.
    const jsonKey = this._jsonPreviewKey();
    const wantPreview = isHtml || (isMd && storedPreview(this.opts.storageKey, !!this.opts.previewByDefault))
      || (isJson && (!jsonKey || localStorage.getItem(jsonKey) !== 'false'));

    // Reset to edit mode before updating content (without touching localStorage)
    this._setUi({ editorHidden: isMedia });
    this.previewMode = false;
    this.toolbar.setPreviewMode(false);
    if (this.toolbar.previewBtn) {
      const label = this._previewLabel();
      setToolbarButton(this.toolbar, 'previewBtn', { title: label, label, pressed: false });
    }

    if (previousPath !== filePath) {
      this._openedContent = null;
      this._savedMarkBase = null;
    }

    // Recreate when changing files so language, undo history and search state
    // cannot leak from the previous file into this one.
    if (this.editorView && (previousPath !== filePath || isMedia)) {
      this._destroyEditor();
    }
    this.wrapMode = isMd;
    if (isMedia) {
      const bytes = Uint8Array.from(atob(preview.base64 || ''), char => char.charCodeAt(0));
      if (this.previewType === 'pptx') this._presentationBytes = bytes;
      else this._objectUrl = URL.createObjectURL(new Blob([bytes], { type: preview.mimeType }));
      this.previewMode = true;
      this._renderPreview();
      this._watchFile(filePath);
      return;
    }

    // Create or update editor
    clearTimer(this._autosaveTimer);
    this._savedContent = content;
    if (!this.editorView) {
      this._createEditor(content, filePath);
    } else {
      this._setEditorText(content);
    }
    // What an edit differs from: the text as the editor gives it back (its
    // line breaks made one kind), so a file of mixed line breaks is not
    // "changed" before anything is typed.
    this._savedContent = this.getContent();
    this._base = this._savedContent;
    this._openedContent ??= this._savedContent;
    this._updateDirty();
    if (!preview.fresh) this._restoreDraft();
    this._refreshChangeBase();
    if (this._missing) this._showNotice('This file is no longer on disk. Save writes it again.');

    // Set wrap default based on file type
    this.wrapMode = isMd;
    this.toolbar.setWrapMode(this.wrapMode);
    if (this.editorView && this.editorView._wrapCompartment) {
      this.editorView.dispatch({
        effects: this.editorView._wrapCompartment.reconfigure(
          this.wrapMode ? pageEditor()!.CMEditorView!.lineWrapping : []
        ),
      });
    }

    // Re-apply preview preference
    if (wantPreview) {
      this._setPreview(true);
    }

    // Watch for external changes
    this._watchFile(filePath);
    if (preview.line) this.goToLocation(preview.line, preview.column);
  }

  // ── Go to Definition, Go Back, Go Forward ───────────────────────────

  /** What the editor calls to open another file here and to step back and forth. */
  _editorHooks() {
    return {
      openLocation: (filePath: string, at: { line?: number; column?: number } = {}) => this._openLocation(filePath, at),
      remember: () => this._remember(),
      back: () => this._step(this._history.back, this._history.forward),
      forward: () => this._step(this._history.forward, this._history.back),
    };
  }

  /** Where the cursor is now: { filePath, line, column } (1-based). */
  _here(): (ViewerPlace & { line: number; column: number }) | null {
    if (!this.editorView || !this.filePath) return null;
    const state = this.editorView.state;
    const head = state.selection.main.head;
    const line = state.doc.lineAt(head);
    return { filePath: this.filePath, line: line.number, column: head - line.from + 1 };
  }

  /** Before a jump: here goes on the Back list, and Forward is forgotten. */
  _remember(): void {
    const here = this._here();
    if (!here) return;
    const { back, forward } = this._history;
    const last = back[back.length - 1];
    if (!last || last.filePath !== here.filePath || last.line !== here.line) back.push(here);
    if (back.length > 50) back.shift();
    forward.length = 0;
  }

  _step(from: ViewerPlace[], to: ViewerPlace[]): boolean {
    const place = from.pop();
    if (!place) return false;
    const here = this._here();
    if (here) to.push(here);
    this._openLocation(place.filePath, place);
    return true;
  }

  /** Open `filePath` at { line, column }: the host's way when it has one, else in this viewer. */
  async _openLocation(filePath: string, { line, column }: { line?: number; column?: number } = {}): Promise<ViewerEditorView | null> {
    if (filePath === this.filePath) {
      this.goToLocation(line || 1, column || 1);
      this.editorView?.focus();
      return this.editorView;
    }
    if (this.opts.openFile) {
      const opened = await this.opts.openFile(filePath, { line, column });
      if (opened !== false) {
        // Shown here, or in the panel (a tab) the host answers with.
        const panel = opened?.filePath !== undefined ? opened : this;
        if (panel.filePath !== filePath) return null;
        // The keys (Go Back, F12 again) go on in the file just opened.
        panel.editorView?.focus();
        return panel.editorView;
      }
    }
    return this.openHere(filePath, { line, column });
  }

  /** Open `filePath` in this viewer, at { line, column }, after Save / Don't Save for unsaved changes. */
  async openHere(filePath: string, { line, column }: { line?: number; column?: number } = {}): Promise<ViewerEditorView | null> {
    if (!(await this.confirmLeave())) return null;
    let result;
    try { result = await api().readFileForPanel!(filePath); } catch (err) { result = { ok: false, error: (err as Error).message }; }
    if (!result?.ok || typeof result.content !== 'string') {
      alertOnTarget(result?.error || `Could not open ${filePath}`);
      return null;
    }
    this.open(filePath.split(/[\\/]/).pop()!, filePath, result.content, { line, column });
    this.editorView?.focus();
    return this.editorView;
  }

  // ── Links of a Markdown preview ─────────────────────────────────────

  _onPreviewClick(e: MouseEvent): void {
    if (!this._isMarkdown(this.filePath)) return;
    const link = (e.target as Element).closest?.('a[href]');
    if (!link) return;
    e.preventDefault();
    this.openLink(link.getAttribute('href')).catch((err) => alertOnTarget(err.message || 'Could not open the link.'));
  }

  /**
   * What the link `href` of the shown file does. A file with no preview is
   * shown in the file manager, never launched: a Markdown file may be
   * somebody else's text.
   */
  async openLink(href: string | null): Promise<void> {
    const link = parseMarkdownLink(href as string);
    if (link.kind === 'anchor') { this.showAnchor(link.anchor); return; }
    // The main process opens web addresses only.
    if (link.kind === 'external') { await api().openExternal(link.url); return; }
    if (link.kind !== 'file') return;
    const from = this.filePath;
    const target = await api().resolveDocumentLink(link.path, from);
    if (this.filePath !== from) return;
    if (!target) { alertOnTarget(`${link.path} was not found`); return; }
    if (target.directory) { await api().openPath(target.filePath); return; }
    if (!target.viewable) { await api().revealFile(target.filePath); return; }
    const { filePath, line, column } = target;
    if (filePath === from) {
      if (line) this.goToLocation(line, column);
      else this.showAnchor(link.anchor);
      return;
    }
    // The host's way for links, else as Go to Definition opens a file: in a
    // tab of the host's (the panel it answers with), else here.
    let opened: false | void | ViewerPanel = false;
    if (this.opts.openLinked) opened = await this.opts.openLinked(filePath, { line, column, anchor: link.anchor });
    else if (this.opts.openFile) opened = await this.opts.openFile(filePath, { line, column });
    if (opened === false) {
      await this.openHere(filePath, { line, column });
      opened = this;
    }
    const panel = opened?.filePath !== undefined ? opened : this;
    if (panel.filePath === filePath) panel.showAnchor(link.anchor);
  }

  /** Scroll the Markdown preview to the section `anchor` names, as GitHub names headings. */
  showAnchor(anchor: string | undefined): void {
    if (!anchor || !this.previewMode) return;
    const headings = [...this.previewEl.querySelectorAll('h1, h2, h3, h4, h5, h6')];
    const slugs = headingSlugs(headings.map(h => h.textContent as string));
    const found = headings[slugs.indexOf(anchor.toLowerCase())]
      // An anchor written in the file as HTML.
      || [...this.previewEl.querySelectorAll('[id], a[name]')].find(el => el.id === anchor || el.getAttribute('name') === anchor);
    // Only the preview scrolls (scrollIntoView would move the boxes around it too).
    if (found) this.previewEl.scrollTop += found.getBoundingClientRect().top - this.previewEl.getBoundingClientRect().top;
  }

  goToLocation(line: number, column = 1): void {
    if (!this.editorView || !Number.isSafeInteger(line) || line < 1) return;
    const doc = this.editorView.state.doc;
    const target = doc.line(Math.min(line, doc.lines));
    const offset = Number.isSafeInteger(column) ? Math.max(0, Math.min(column - 1, target.length)) : 0;
    if (this.previewMode) this._setPreview(false);
    this.editorView.dispatch({ selection: { anchor: target.from + offset }, scrollIntoView: true });
  }

  /** Select `length` characters at a 1-based line and 0-based column, centred in view (a search match). */
  selectRange(line: number, column: number, length: number): void {
    if (!this.editorView || !Number.isSafeInteger(line) || line < 1) return;
    if (this.previewMode) this._setPreview(false);
    const doc = this.editorView.state.doc;
    const target = doc.line(Math.min(line, doc.lines));
    const from = target.from + Math.max(0, Math.min(Number(column) || 0, target.length));
    const to = Math.min(target.to, from + Math.max(0, Number(length) || 0));
    const effects = pageEditor()?.CMEditorView?.scrollIntoView ? [pageEditor()!.CMEditorView!.scrollIntoView(from, { y: 'center' })] : [];
    this.editorView.dispatch({ selection: { anchor: from, head: to }, effects, scrollIntoView: !effects.length });
  }

  _createEditor(content: string, filePath: string): void {
    const onChange = () => this._edited();
    if (pageEditor()?.createCodeEditor) {
      this.editorView = pageEditor()!.createCodeEditor!(this.editorEl, {
        doc: content,
        filename: filePath,
        language: this.opts.language === 'auto' ? 'auto' : 'markdown',
        wrap: this.wrapMode,
        onChange,
        changeMarks: this._marksChanges(),
        // A file on disk: its language server and Go to Definition, which opens other files here.
        file: /^(\/|[A-Za-z]:[\\/])/.test(filePath || '') ? filePath : null,
        hooks: this._editorHooks(),
      });
    } else if (this.opts.language === 'auto') {
      this.editorView = pageEditor()!.createEditableViewer!(
        this.editorEl, content, filePath, { wrap: this.wrapMode, onChange },
      );
    } else {
      this.editorView = pageEditor()!.createPlanEditor!(this.editorEl, { onChange });
      if (content) {
        this.editorView.dispatch({
          changes: { from: 0, to: this.editorView.state.doc.length, insert: content },
        });
      }
    }
  }

  /** Whether this viewer's editor marks changed lines: a file to save, not an autosaving pad. */
  _marksChanges(): boolean {
    return !!this.opts.onSave && !this.opts.autosaveMs;
  }

  /** The change marks are measured from the last save; before one, from git's staged copy of the file, else from the text as opened. */
  async _refreshChangeBase(): Promise<void> {
    const view = this.editorView;
    if (!view || !this.filePath || !this._marksChanges() || !pageEditor()?.cmSetChangeBase || this._isMedia()) return;
    const version = this._openVersion;
    const request = ++this._changeBaseRequest;
    this._changeBaseAt = Date.now();
    if (this._savedMarkBase !== null) {
      pageEditor()!.cmSetChangeBase!(view, this._savedMarkBase);
      return;
    }
    let staged = null;
    try { staged = (await api().getFileChangeBase?.(this.filePath))?.base; } catch {}
    // Another file, or a later read, since.
    if (request !== this._changeBaseRequest || version !== this._openVersion || view !== this.editorView) return;
    pageEditor()!.cmSetChangeBase!(view, typeof staged === 'string' ? staged : this._openedContent);
  }

  /** The text differs from what is on disk. */
  isDirty(): boolean {
    return !!this.editorView && !!this.filePath && this._savedContent !== null
      && (this._missing || this.getContent() !== this._savedContent);
  }

  /** The editor's text replaced with `content`, changing only what differs (the cursor stays). */
  _setEditorText(content: string): void {
    if (!this.editorView) return;
    if (pageEditor()?.cmSetText) pageEditor()!.cmSetText!(this.editorView, content);
    else this.editorView.dispatch({ changes: { from: 0, to: this.editorView.state.doc.length, insert: content } });
  }

  /**
   * What the file's syntax check finds, kept in `syntax` for the file's tab:
   * null when the file has no check, else { errors, warnings, first }.
   */
  _updateSyntax(): void {
    const found = this.editorView && this.filePath && !this._isMedia() && pageEditor()?.cmSyntaxCheck
      ? pageEditor()!.cmSyntaxCheck!(this.filePath, this.getContent()) : null;
    const same = found === this.syntax
      || (found && this.syntax && found.errors === this.syntax.errors
        && found.warnings === this.syntax.warnings && found.first === this.syntax.first);
    if (same) return;
    this.syntax = found;
    this.opts.onSyntaxChange?.(found);
  }

  /** The title's dot follows whether there are unsaved changes. */
  _updateDirty(): void {
    this._updateSyntax();
    const dirty = this.isDirty();
    if (this.toolbar.setDirty) this.toolbar.setDirty(dirty);
    if (dirty === this._dirtyShown) return;
    this._dirtyShown = dirty;
    this.opts.onDirtyChange?.(dirty);
  }

  /**
   * Before this viewer shows another file or closes: with unsaved changes,
   * ask whether to save them (Save, Don't Save, Cancel). Resolves to false
   * when the user cancels, true when it can go on. An autosaving viewer saves.
   */
  async confirmLeave(): Promise<boolean> {
    if (!this.isDirty()) return true;
    if (this.opts.autosaveMs) { await this.flush(); return true; }
    if (!this.opts.onSave || !api().confirmUnsavedChanges) return true;
    const name = this.toolbar.titleEl.textContent || this.filePath.split(/[\\/]/).pop();
    const choice = await api().confirmUnsavedChanges!(name);
    if (choice === 'cancel') return false;
    if (choice === 'save') {
      await this._save({ quiet: true });
      return !this.isDirty();
    }
    this.discardDraft();
    return true;
  }

  /** Whether this viewer is on screen with a text or a preview in it. */
  isShown(): boolean {
    return this.container.isConnected && this.container.getClientRects().length > 0 && !!this.filePath;
  }

  /** Cmd/Ctrl+F: the find bar of the editor, or of the preview while a Markdown or JSON preview is shown. */
  openFind({ replace = false }: { replace?: boolean } = {}): boolean {
    if (this._isMedia()) return false;
    if (this.previewMode) {
      if (!replace && this._canFindInPreview()) {
        this._previewFind().open();
        return true;
      }
      this._setPreview(false);
    }
    if (!this.editorView || !pageEditor()?.cmOpenSearch) return false;
    return pageEditor()!.cmOpenSearch!(this.editorView, { replace });
  }

  _canFindInPreview(): boolean {
    return this.previewMode && !this._isMedia() && this.previewType !== 'html' && !!pageEditor()?.cmCreatePreviewFind;
  }

  _previewFind() {
    if (!this._previewFindBar) {
      this._previewFindBar = pageEditor()!.cmCreatePreviewFind!(this.previewFindHost, this.previewEl, {
        onReplaceInSource: () => this.openFind({ replace: true }),
      });
    }
    return this._previewFindBar;
  }

  /** One of the editor's keys (viewerFindKey), pressed outside its text: true when it did something. */
  runFindKey(action: string, event: KeyboardEvent): boolean {
    if (this.previewMode) {
      if (action === 'find' || action === 'replace') return this.openFind({ replace: action === 'replace' });
      if ((action === 'next' || action === 'previous') && this._canFindInPreview()) {
        this._previewFind().findNext(action === 'next' ? 1 : -1);
        return true;
      }
      if (action === 'gotoLine' || action === 'symbol') this._setPreview(false);
      else return false;
    }
    if (!this.editorView) return false;
    if (action === 'find' || action === 'replace') return this.openFind({ replace: action === 'replace' });
    return !!(pageEditor()?.cmRunEditorKeys && pageEditor()!.cmRunEditorKeys!(this.editorView, event));
  }

  /** Keys on the toolbar or the preview (the editor and its bars take their own). */
  _onKeyDown(e: KeyboardEvent): void {
    if (e.defaultPrevented) return;
    if (this.editorView && this.editorView.dom.contains(e.target as Node | null)) return;
    if ((e.target as Element).closest && (e.target as Element).closest('.terminal-search-bar, .cm-symbol-picker, .viewer-conflict-bar')) return;
    if (isTypingTarget(e.target)) return;
    const mod = IS_MAC_VIEWER ? e.metaKey : e.ctrlKey;
    if (mod && !e.shiftKey && !e.altKey && (e.key || '').toLowerCase() === 's' && this.editorView) {
      e.preventDefault();
      this._save();
      return;
    }
    const action = viewerFindKey(e);
    if (action && this.runFindKey(action, e)) e.preventDefault();
  }

  /** After an edit: keep the draft; with autosave, save once the typing has stopped. */
  _edited(): void {
    this._updateDirty();
    if (this._applyingShared) return;
    this._discarded = false;
    if (this._draftsOn()) {
      clearTimer(this._draftTimer);
      this._draftDue ||= Date.now() + VIEWER_DRAFT_MAX_WAIT_MS;
      const wait = Math.max(0, Math.min(VIEWER_DRAFT_DELAY_MS, this._draftDue - Date.now()));
      this._draftTimer = setTimeout(() => this._flushDraft(), wait);
    }
    if (!this.opts.autosaveMs || !this.opts.onSave) return;
    clearTimer(this._autosaveTimer);
    this._autosaveTimer = setTimeout(() => {
      if (this.isDirty()) this._save({ quiet: true });
    }, this.opts.autosaveMs);
  }

  /** Save now what is not saved yet (closing, moving to a window): resolves when it is written. */
  async flush(): Promise<void> {
    clearTimer(this._autosaveTimer);
    if (this.isDirty()) await this._save({ quiet: true });
  }

  // ── Drafts: unsaved text kept until it is saved or dropped ─────────

  _draftsOn(): boolean {
    return !!(this.opts.onSave && api().setDraft && this.editorView && this.filePath) && !this._isMedia();
  }

  /** The unsaved text kept for this file, put back in the editor. */
  _restoreDraft(): void {
    if (!this._draftsOn()) return;
    const draft = api().getDraft?.(this.filePath);
    if (typeof draft?.content !== 'string') return;
    const disk = this._savedContent;
    this._draftStored = true;
    if (!this._missing && sameViewerText(draft.content, disk)) {
      this._dropDraft();
      return;
    }
    this._applyShared(draft.content);
    this._draftContent = this.getContent();
    this._base = typeof draft.base === 'string' ? draft.base : disk;
    this._updateDirty();
    // The file moved on since the edits began: asked, as for a change on disk.
    if (!this._missing && !sameViewerText(this._base, disk)) this._showConflict(disk as string);
    if (this.opts.autosaveMs) this._edited();
  }

  /** Write what is unsaved to the draft now, or drop the draft when nothing is. False when it could not be written. */
  _flushDraft(): boolean {
    clearTimer(this._draftTimer);
    this._draftDue = 0;
    if (this._discarded || !this._draftsOn() || this._savedContent === null) return true;
    if (!this.isDirty()) {
      this._dropDraft();
      return true;
    }
    const content = this.getContent();
    if (this._draftStored && content === this._draftContent) return true;
    const draft = { content, base: this._base ?? this._savedContent };
    const result = api().setDraft!(this.filePath, draft);
    if (!result?.ok) {
      this._draftContent = null;
      this._showNotice(`Axiboard could not keep a copy of your unsaved changes (${result?.error || 'unknown error'}). Save the file.`);
      return false;
    }
    if (!this._missing) this._hideNotice();
    this._draftStored = true;
    this._draftContent = content;
    this._shareDraft({ filePath: this.filePath, state: 'dirty', ...draft });
    return true;
  }

  _dropDraft(): void {
    if (!this._draftStored) return;
    this._draftStored = false;
    this._draftContent = null;
    const change = { filePath: this.filePath, state: 'clean', content: this._savedContent };
    api().removeDraft?.(this.filePath, change);
    this._shareDraft(change);
  }

  /** Don't Save: the draft goes, and is not written again unless something more is typed. */
  discardDraft(): void {
    clearTimer(this._draftTimer);
    this._discarded = true;
    this._dropDraft();
  }

  /** The other viewers of the file in this window follow (main tells the other windows). */
  _shareDraft(change: ViewerDraftChange): void {
    shareViewerDraft(change, this);
  }

  /** The file's unsaved text changed, or went, in another viewer: this one follows. */
  _draftChangedElsewhere({ filePath, state, content, base }: ViewerDraftChange = {}): void {
    if (filePath !== this.filePath || typeof content !== 'string' || !this._draftsOn()) return;
    clearTimer(this._draftTimer);
    this._applyShared(content);
    this._draftStored = state === 'dirty';
    if (state === 'dirty') {
      this._draftContent = this.getContent();
      this._base = base ?? this._base;
    } else {
      this._draftContent = null;
      this._savedContent = this.getContent();
      this._base = this._savedContent;
      this._missing = false;
      this._hideConflict();
      this._hideNotice();
    }
    this._updateDirty();
    if (this.previewMode) this._renderPreview();
  }

  /** Put text in the editor that was not typed here: no draft, no autosave for it. */
  _applyShared(content: string): void {
    this._applyingShared = true;
    try { this._setEditorText(content); } finally { this._applyingShared = false; }
  }

  _showNotice(text: string): void {
    const { bars } = this._ui;
    // Each bar is put right under the toolbar: the last made is first.
    this._setUi({ bars: bars.includes('notice') ? bars : ['notice', ...bars], noticeText: text, noticeHidden: false });
  }

  _hideNotice(): void {
    if (this._ui.bars.includes('notice')) this._setUi({ noticeHidden: true });
  }

  _togglePreview(): void {
    if (this._isMedia() || (!this._isMarkdown(this.filePath) && !this._isJson(this.filePath) && this.previewType !== 'html')) return;
    if (this.previewMode && this._previewFindBar) this._previewFindBar.close({ focus: false });
    this.previewMode = !this.previewMode;
    if (this.previewMode) this._renderPreview();
    else this._clearPreview();
    this._setUi({ editorHidden: this.previewMode });
    this.toolbar.setPreviewMode(this.previewMode);
    const label = this._previewLabel();
    setToolbarButton(this.toolbar, 'previewBtn', { title: label, label, pressed: this.previewMode });
    if (this._isMarkdown(this.filePath) && this.opts.storageKey) {
      localStorage.setItem(this.opts.storageKey, String(this.previewMode));
    } else if (this._isJson(this.filePath) && this._jsonPreviewKey()) {
      localStorage.setItem(this._jsonPreviewKey() as string, String(this.previewMode));
    }
  }

  _isMedia(): boolean {
    return ['image', 'pdf', 'pptx'].includes(this.previewType);
  }

  _renderPreview(): void {
    const name = this.filePath.split(/[\\/]/).pop()!;
    const key = ++this._previewKey;
    let className = 'markdown-preview';
    let display: ViewerPanelUi['previewDisplay'] = 'block';
    let preview: ViewerPreviewContent;
    if (this.previewType === 'pptx') {
      className = 'viewer-media-preview';
      const bytes = this._presentationBytes;
      const version = this._openVersion;
      this._presentationBytes = null;
      preview = {
        kind: 'frame', key, title: `PowerPoint preview: ${name}`, src: this.previewUrl, isolated: true,
        // Once the frame loaded (its listener fires once).
        onLoad: (frame) => {
          if (version !== this._openVersion || !frame.contentWindow) return;
          // The sandbox has an opaque origin, so postMessage needs '*'. The
          // destination is this exact frame, and only deck bytes are shared.
          frame.contentWindow.postMessage({ type: 'axiboard-pptx', buffer: bytes!.buffer }, '*', [bytes!.buffer]);
          // The page around the slides in the app theme, now and when it changes.
          page().AppTheme?.frame(frame, 'pptx-preview.css');
        },
      };
    } else if (this.previewType === 'image') {
      className = 'viewer-media-preview viewer-media-preview--image';
      display = 'flex';
      preview = { kind: 'image', key, alt: name, src: this._objectUrl as string };
    } else if (this.previewType === 'pdf' || this.previewType === 'html') {
      className = 'viewer-media-preview';
      const title = `${this.previewType === 'pdf' ? 'PDF' : 'HTML'} preview: ${name}`;
      if (this.previewType === 'pdf') {
        // Chromium's built-in PDF viewer provides zoom, page navigation and print.
        preview = { kind: 'frame', key, title, src: this._objectUrl as string, isolated: false };
      } else {
        // Scripts run with an opaque origin: no parent DOM, app APIs or
        // shared storage. Never combine allow-scripts with allow-same-origin.
        const doc = new DOMParser().parseFromString(this.getContent(), 'text/html');
        const policy = doc.createElement('meta');
        policy.httpEquiv = 'Content-Security-Policy';
        // Only the current asset scope can be fetched. No file:// reads or
        // connections to local app services; CDN scripts/images still work.
        const assetOrigin = /^axiboard-preview:\/\/[a-f0-9]+\//.exec(this.previewUrl)?.[0] || '';
        policy.content = `default-src 'none'; script-src 'unsafe-inline' ${assetOrigin} https: http:; img-src ${assetOrigin} data: blob: https: http:; style-src 'unsafe-inline' ${assetOrigin} https: http:; font-src ${assetOrigin} data: https: http:; connect-src ${assetOrigin || "'none'"}; base-uri ${assetOrigin || "'none'"}; form-action 'none'`;
        if (assetOrigin) {
          const base = doc.createElement('base');
          base.href = this.previewUrl;
          doc.head.prepend(base);
        }
        doc.head.prepend(policy);
        preview = { kind: 'frame', key, title, srcDoc: '<!DOCTYPE html>\n' + doc.documentElement.outerHTML, isolated: true };
      }
    } else if (this._isJson(this.filePath)) {
      className = 'json-reader';
      preview = this._jsonPreview(key);
    } else {
      // A relative image, Markdown or raw HTML <img>, is the file's folder's (markdown-images.ts).
      const walkTokens = (token: { type: string; href?: string; text?: string }) => {
        if (token.type === 'image' && token.href) token.href = resolveImageHref(token.href, this.filePath);
        else if (token.type === 'html' && token.text) token.text = resolveHtmlImages(token.text, this.filePath);
      };
      preview = { kind: 'markdown', html: sanitizeMarkdownHtml(pageMarked()!.parse(this.getContent(), { walkTokens }) as string) };
    }
    this._setUi({ previewClass: className, previewDisplay: display, preview });
    // The text was drawn again: an open find bar searches it again.
    if (this._previewFindBar) this._previewFindBar.refresh();
  }

  /** The tree from the live buffer, or where the file breaks and a way to get there. */
  _jsonPreview(key: number): ViewerPreviewContent {
    const parsed = JsonReader.parseJsonForReader(this.getContent(), { comments: /\.jsonc$/i.test(this.filePath) });
    if (parsed.ok) {
      const firstRender = !this._jsonState.open;
      if (firstRender) this._jsonState.open = new Set();
      return { kind: 'json', key, tree: parsed.root, state: this._jsonState, firstRender };
    }
    return {
      kind: 'json-error', key,
      message: `This file is not valid JSON: ${parsed.message} (line ${parsed.line}, column ${parsed.column}).`,
      onJump: () => {
        // Going to fix one broken file is not a choice to stop reading JSON as a tree.
        const storageKey = this._jsonPreviewKey();
        const saved = storageKey ? localStorage.getItem(storageKey) : null;
        this.goToLocation(parsed.line, parsed.column);
        if (storageKey) {
          if (saved === null) localStorage.removeItem(storageKey);
          else localStorage.setItem(storageKey, saved);
        }
      },
    };
  }

  _clearPreview(): void {
    if (this._previewFindBar) this._previewFindBar.close({ focus: false });
    this._setUi({ preview: null, previewDisplay: 'none' });
    if (this._objectUrl) URL.revokeObjectURL(this._objectUrl);
    this._objectUrl = null;
    this._presentationBytes = null;
  }

  _setPreview(show: boolean): void {
    if (this.previewMode === show) return;
    this._togglePreview();
  }

  _toggleWrap(): void {
    if (!this.editorView || !this.editorView._wrapCompartment) return;
    this.wrapMode = !this.wrapMode;
    this.editorView.dispatch({
      effects: this.editorView._wrapCompartment.reconfigure(
        this.wrapMode ? pageEditor()!.CMEditorView!.lineWrapping : []
      ),
    });
    this.toolbar.setWrapMode(this.wrapMode);
  }

  async _save({ quiet = false }: { quiet?: boolean } = {}): Promise<void> {
    if (!this.opts.onSave || !this.filePath || this._isMedia()) return;
    clearTimer(this._autosaveTimer);
    this._saving = true;
    const content = this.getContent();
    const filePath = this.filePath;
    const version = this._openVersion;
    const kept = this._draftStored;
    try {
      const result = await (this._missing
        ? this.opts.onSave(filePath, content, { create: true })
        : this.opts.onSave(filePath, content));
      if (result && result.ok !== false) {
        if (this.filePath === filePath) {
          // A host that opened other text while saving (the project's brief) set what is saved.
          if (version === this._openVersion && typeof this._savedContent === 'string') {
            this._savedContent = content;
            this._missing = false;
            this._hideNotice();
          }
          this._base = this._savedContent;
          this._savedMarkBase = this._savedContent;
          // What was on disk has been replaced: the question about it is answered.
          this._hideConflict();
        }
        this._updateDirty();
        this._settleDraft(filePath, kept);
        if (this.filePath === filePath) this._refreshChangeBase();
        // An autosave says nothing: the button flashing every few seconds would only distract.
        if (!quiet) this.toolbar.flashSave();
      }
    } finally {
      setTimeout(() => { this._saving = false; }, 500);
    }
  }

  /** After a save: nothing is kept for what is on disk; text typed meanwhile stays kept. */
  _settleDraft(filePath: string, kept: boolean): void {
    if (this.filePath !== filePath) {
      if (kept) api().removeDraft?.(filePath);
      return;
    }
    if (kept) this._draftStored = true;
    this._draftContent = null;
    this._flushDraft();
  }

  // Opens the file as saved on disk; unsaved edits stay in this editor.
  async _openExternally(): Promise<void> {
    if (!this.filePath) return;
    try {
      const opened = await api().openFileExternally(this.filePath, null);
      if (!opened?.ok) throw new Error(opened?.error || 'Could not open the file in its default application.');
    } catch (error) {
      alertOnTarget((error as Error).message || 'Could not open the file in its default application.');
    }
  }

  // Shares the file as saved on disk; unsaved edits stay in this editor.
  async _share(): Promise<void> {
    if (!this.filePath) return;
    try {
      const shared = await api().shareFile(this.filePath);
      if (!shared?.ok) throw new Error(shared?.error || 'Could not share the file.');
    } catch (error) {
      alertOnTarget((error as Error).message || 'Could not share the file.');
    }
  }

  // Keep the current buffer when its file (or an ancestor folder) is renamed.
  async relocate(title: string, filePath: string): Promise<ViewerFileResult | null | undefined> {
    const dirty = this.isDirty();
    const saved = this._savedContent;
    const base = this._base;
    // The draft went with the file (file-drafts.js follow); it is written again below.
    clearTimer(this._draftTimer);
    this._draftStored = false;
    this._draftContent = null;
    this._unwatchFile();
    const version = ++this._openVersion;
    this.filePath = filePath;
    this.toolbar.setTitle(title);
    this.toolbar.setPath(filePath);
    let result;
    try { result = await api().readFileForPanel!(filePath); } catch {}
    if (version !== this._openVersion) return null;
    if (result?.ok) {
      // A new extension must not discard an editable buffer by switching it
      // to a binary preview. Reopening later uses the new file type normally.
      const preview = this.editorView && ['image', 'pdf', 'pptx'].includes(result.previewType as string)
        ? { ...result, previewType: 'text' } : result;
      this.open(title, filePath, this.editorView ? this.getContent() : result.content, { ...preview, fresh: true });
      if (dirty && this.editorView) {
        this._savedContent = saved;
        this._base = base;
        this._updateDirty();
      }
    } else {
      this._watchFile(filePath);
    }
    if (dirty) this._flushDraft();
    return result;
  }

  /** The editor's text, with the file's line breaks (CRLF stays CRLF). */
  getContent(): string {
    if (!this.editorView) return '';
    return pageEditor()?.cmGetText ? pageEditor()!.cmGetText!(this.editorView) : this.editorView.state.doc.toString();
  }

  /** Empty the viewer. Unsaved text stays in its draft, unless `discard` (the file went to the Trash). */
  destroy({ discard = false }: { discard?: boolean } = {}): void {
    if (discard) this.discardDraft();
    else this._flushDraft();
    clearTimer(this._draftTimer);
    this._draftStored = false;
    this._draftContent = null;
    this._base = null;
    this._missing = false;
    this._hideNotice();
    this._unwatchFile();
    clearTimer(this._autosaveTimer);
    this._hideConflict();
    this._savedContent = null;
    this._openedContent = null;
    this._savedMarkBase = null;
    this._openVersion++;
    this._destroyEditor();
    this._clearPreview();
    this.filePath = '';
    this.previewMode = false;
    this._jsonState = { open: null };
    this._updateDirty();
  }

  /** Gone for good (a closed tab): the viewer is emptied and stops listening. */
  dispose(options?: { discard?: boolean }): void {
    this.destroy(options);
    viewerPanels.delete(this);
    if (lastViewerPanel === this) lastViewerPanel = null;
    window.removeEventListener?.(VIEWER_FONT_STEP_EVENT, this._onFontStep);
    window.removeEventListener?.('storage', this._onStorage);
  }

  _destroyEditor(): void {
    if (this.editorView) {
      this.editorView.destroy();
      this.editorView = null;
    }
    // Clear stale search/goto-line/symbol bar references so they get recreated with the new editor
    delete (this.editorEl as EditorHost)._cmSearchBar;
    delete (this.editorEl as EditorHost)._cmGotoLine;
    delete (this.editorEl as EditorHost)._cmSymbolPicker;
    this.editorEl.replaceChildren();
  }

  // ── File Watching ──────────────────────────────────────────────────

  _watchFile(filePath: string): void {
    if (!filePath || !api().watchFile) return;
    this._watchedPath = filePath;
    api().watchFile!(filePath);
  }

  _unwatchFile(): void {
    if (this._watchedPath && api().unwatchFile) {
      api().unwatchFile!(this._watchedPath);
      this._watchedPath = null;
    }
  }

  async _reloadFromDisk(): Promise<void> {
    if (!this.filePath || !api().readFileForPanel) return;
    const version = this._openVersion;
    const result = await api().readFileForPanel!(this.filePath);
    if (version !== this._openVersion) return;
    if (!result.ok) return;
    if (this._isMedia()) {
      this.open(this.toolbar.titleEl.textContent, this.filePath, result.content, result);
      return;
    }

    this._refreshChangeBase();
    const newContent = result.content;
    const wasMissing = this._missing;
    this._missing = false;
    if (wasMissing) this._hideNotice();
    if (sameViewerText(newContent, this.getContent())) {
      // On disk is what the editor has (the save just made, or the same edit).
      this._savedContent = this.getContent();
      this._base = this._savedContent;
      this._hideConflict();
      this._updateDirty();
      this._dropDraft();
      return;
    }
    if (this.isDirty()) {
      // Unsaved changes are never overwritten: ask.
      this._showConflict(newContent);
      return;
    }
    this._applyDiskContent(newContent);
  }

  /** The file as it is on disk in the editor (only what changed), as the text an edit differs from. */
  _applyDiskContent(content: string): void {
    this._hideConflict();
    clearTimer(this._draftTimer);
    this._applyShared(content);
    this._savedContent = this.getContent();
    this._base = this._savedContent;
    this._updateDirty();
    this._dropDraft();
    if (this.previewMode) this._renderPreview();
  }

  // ── The file changed on disk while there are unsaved changes ──────

  _showConflict(diskContent: string): void {
    this._diskContent = diskContent;
    const { bars } = this._ui;
    this._setUi({ bars: bars.includes('conflict') ? bars : ['conflict', ...bars], conflictHidden: false });
    if (this._compareView) this._toggleCompare(true);
  }

  _onConflictClick(e: MouseEvent): void {
    const act = (e.target as Element).closest<HTMLElement>('[data-act]')?.dataset.act;
    if (act === 'reload') this._applyDiskContent(this._diskContent);
    else if (act === 'keep') this._keepMine();
    else if (act === 'compare') this._toggleCompare();
  }

  /** Keep Mine: the edits now start from the file as it is on disk. */
  _keepMine(): void {
    this._base = this._diskContent;
    this._draftContent = null;
    this._hideConflict();
    this._flushDraft();
  }

  _hideConflict(): void {
    this._closeCompare();
    if (this._ui.bars.includes('conflict')) this._setUi({ conflictHidden: true });
  }

  /** Compare: the file on disk (as the original) and the editor's text, in one column; again to go back. */
  _toggleCompare(refresh = false): void {
    if (this._compareView && !refresh) { this._closeCompare(); return; }
    this._closeCompare();
    if (!pageEditor()?.createUnifiedMergeViewer) return;
    if (this.previewMode) this._setPreview(false);
    // The compare slot is made after the editor, which is hidden meanwhile.
    this._setUi({ compareHost: true, editorHidden: true });
    this._compareView = pageEditor()!.createUnifiedMergeViewer!(this._compareHost as HTMLElement, this._diskContent || '', this.getContent(), this.filePath, { readOnly: true });
    this._setUi({ comparing: true });
  }

  _closeCompare(): void {
    if (!this._compareView) return;
    this._compareView.destroy();
    this._compareView = null;
    this._setUi({
      compareHost: false, comparing: false,
      editorHidden: !this.previewMode && !this._isMedia() ? false : this._ui.editorHidden,
    });
    this._compareHost = null;
  }

  _isMarkdown(filePath: string): boolean {
    if (!filePath) return this.opts.language === 'markdown';
    const ext = filePath.split('.').pop()?.toLowerCase();
    return ext === 'md' || ext === 'mdx' || ext === 'markdown';
  }

  _isJson(filePath: string): boolean {
    return !!filePath && /\.jsonc?$/i.test(filePath);
  }

  // Remembered apart from markdown's, so switching one does not switch the other.
  _jsonPreviewKey(): string | null {
    return this.opts.storageKey ? `${this.opts.storageKey}:json` : null;
  }

  _previewLabel(): string {
    if (this.previewMode) return 'Back to editor';
    if (this.previewType === 'html') return 'Preview HTML';
    if (this._isJson(this.filePath)) return 'Read JSON as a tree';
    return 'Toggle markdown preview';
  }
}


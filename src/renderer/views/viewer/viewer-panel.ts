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

import { saveViewerPanel } from './viewer-save';
import { documentPreview } from './viewer-documents';
import type { ViewerHistory } from './history';
import type { ViewerPreviewContent } from './ViewerPanelView';
import { VIEWER_FONT_STEP_EVENT, VIEWER_FONT_STEP_KEY, readViewerFontStep } from './viewer-font-step';
import { alertOnTarget } from '../../ui/overlay-target';
import { elementOf } from '../../ui/event-target';
import { parseMarkdownLink } from '../../../../shared/src/markdown-links';
import { maybe } from '../../../common/maybe';
import { present } from '../../../common/present';
import { messageIn, messageOf } from '../../../common/unknown-values';
import { api, page, readForPanel } from './viewer-bridge';
import type { ViewerEditorView, ViewerFileResult, ViewerOpenPreview } from './viewer-bridge';
import { bindViewerEvents, lastViewerPanel, setLastViewerPanel, shareViewerDraft, viewerPanels } from './viewer-panels';
import type { ViewerDraftChange } from './viewer-bridge';
import { ViewerEditing } from './viewer-editing';

export { VIEWER_FONT_STEP_EVENT, clampViewerFontStep, readViewerFontStep, setViewerFontStep } from './viewer-font-step';
export { IS_MAC_VIEWER, isTypingTarget, viewerFindKey } from './viewer-keys';
export { sameViewerText } from './viewer-bridge';
export type { ViewerOpenPreview } from './viewer-bridge';
export { flushViewerDrafts, installViewerPanelEvents, lastViewerPanel, shareViewerDraft, viewerPanels } from './viewer-panels';
export type { ViewerHistory };

/** What a file's syntax check found (null for a file without one). */
export type ViewerSyntax = { errors: number; warnings: number; first: string } | null;

/** What a save answers: `code` CHANGED when the file on disk is not the version the panel read, `version` that of the file now. */
export type ViewerSaveResult = { ok?: boolean; error?: string; code?: string; version?: string } | null | undefined;

export interface ViewerPanelOptions {
  onSave?: (filePath: string, content: string, options?: { create?: boolean; expectedVersion?: string }) => Promise<ViewerSaveResult> | ViewerSaveResult;
  onClose?: () => void;
  onPopOut?: () => void;
  autosaveMs?: number;
  copyPath?: boolean;
  copyContent?: boolean;
  language?: string;
  storageKey?: string;
  /** A Markdown file opens formatted while `storageKey` holds no choice yet (then the last choice wins). */
  previewByDefault?: boolean;
  openFile?: (filePath: string, at: { line?: number | undefined; column?: number | undefined }) => Promise<void> | Promise<false | ViewerPanel | null | undefined> | false | ViewerPanel | null | undefined;
  openLinked?: (filePath: string, at: { line?: number | undefined; column?: number | undefined; anchor?: string }) => Promise<void> | Promise<false | ViewerPanel | undefined> | false | ViewerPanel | undefined;
  history?: ViewerHistory;
  onDirtyChange?: (dirty: boolean) => void;
  onSyntaxChange?: (syntax: ViewerSyntax) => void;
}

/** What a host answers when asked to open a file: false (or nothing) when it did not, else the panel it used. */
type HostAnswer = Awaited<ReturnType<NonNullable<ViewerPanelOptions['openFile']>>>;

/** What the editor calls to open another file here and to step back and forth. */
export interface ViewerEditorHooks {
  openLocation: (filePath: string, at?: { line?: number; column?: number }) => Promise<ViewerEditorView | null>;
  remember: () => void;
  edits: ViewerHistory['edits'];
  back: () => boolean;
  forward: () => boolean;
}

/** A picture or a document has no text: what was read of it goes with it. */
const isMedia = (result: ViewerFileResult): boolean => result.base64 !== undefined || !!result.unreadable;

/** The file as read to be shown here, or null once it was said why it cannot be. */
async function readToShow(filePath: string): Promise<ViewerFileResult | null> {
  let result: ViewerFileResult | { ok: false; error: string; content?: undefined } | null | undefined;
  try {
    result = maybe(await readForPanel(filePath));
  } catch (err) {
    result = { ok: false, error: messageOf(err) };
  }
  if (result?.ok && (isMedia(result) || typeof result.content === 'string')) return result;
  alertOnTarget(result?.error || `Could not open ${filePath}`);
  return null;
}

abstract class ViewerNavigation extends ViewerEditing {
  /** What the editor calls to open another file here and to step back and forth. */
  _editorHooks(): ViewerEditorHooks {
    return {
      openLocation: (filePath: string, at: { line?: number; column?: number } = {}) => this._openLocation(filePath, at),
      remember: () => this._remember(),
      edits: this._history.edits,
      back: () => this._step(this._history.back, this._history.forward),
      forward: () => this._step(this._history.forward, this._history.back),
    };
  }

  /** Open `filePath` at { line, column }: the host's way when it has one, else in this viewer. */
  async _openLocation(filePath: string, { line, column }: { line?: number | undefined; column?: number | undefined } = {}): Promise<ViewerEditorView | null> {
    if (filePath === this.filePath) {
      this.goToLocation(line || 1, column || 1);
      this.editorView?.focus();
      return this.editorView;
    }
    if (this.opts.openFile) {
      const opened = await this.opts.openFile(filePath, { line, column });
      // Shown here, or in the panel (a tab) the host answers with.
      if (opened !== false) return this._focusOpened(opened?.filePath !== undefined ? opened : this, filePath);
    }
    return this.openHere(filePath, { line, column });
  }

  /** The editor of the panel that opened `filePath`, focused: the keys (Go Back, F12 again) go on there; null when it shows another. */
  _focusOpened(panel: ViewerNavigation, filePath: string): ViewerEditorView | null {
    if (panel.filePath !== filePath) return null;
    panel.editorView?.focus();
    return panel.editorView;
  }

  /** Open `filePath` in this viewer, at { line, column }, after Save / Don't Save for unsaved changes. */
  async openHere(filePath: string, { line, column }: { line?: number | undefined; column?: number | undefined } = {}): Promise<ViewerEditorView | null> {
    if (!(await this.confirmLeave())) return null;
    const result = await readToShow(filePath);
    if (!result) return null;
    const name = String(filePath.split(/[\\/]/).pop());
    if (isMedia(result)) this.open(name, filePath, result.content, result);
    else this.open(name, filePath, result.content, { line, column, version: result.version });
    this.editorView?.focus();
    return this.editorView;
  }

  _onPreviewClick(e: MouseEvent): void {
    if (!this._isMarkdown(this.filePath)) return;
    const link = elementOf(e.target)?.closest('a[href]');
    if (!link) return;
    e.preventDefault();
    this.openLink(link.getAttribute('href')).catch((err: unknown) => alertOnTarget(messageIn(err) || 'Could not open the link.'));
  }

  /**
   * What the link `href` of the shown file does. A file with no preview is
   * shown in the file manager, never launched: a Markdown file may be
   * somebody else's text.
   */
  async openLink(href: string | null): Promise<void> {
    const link = parseMarkdownLink(href);
    if (link.kind === 'anchor') {
      this.showAnchor(link.anchor);
      return;
    }
    // The main process opens web addresses only.
    if (link.kind === 'external') {
      await api().openExternal(link.url);
      return;
    }
    if (link.kind !== 'file') return;
    const from = this.filePath;
    const target = await api().resolveDocumentLink(link.path, from);
    if (this.filePath !== from) return;
    if (!target) {
      alertOnTarget(`${link.path} was not found`);
      return;
    }
    if (target.directory) {
      await api().openPath(target.filePath);
      return;
    }
    if (!target.viewable) {
      await api().revealFile(target.filePath);
      return;
    }
    await this._openLinked(target, link.anchor, from);
  }

  /** A file a link names that the viewer shows: gone to here when it is the shown one, else opened. */
  async _openLinked({ filePath, line, column }: { filePath: string; line?: number; column?: number }, anchor: string, from: string): Promise<void> {
    if (filePath === from) {
      if (line) this.goToLocation(line, column);
      else this.showAnchor(anchor);
      return;
    }
    // The host's way for links, else as Go to Definition opens a file: in a
    // tab of the host's (the panel it answers with), else here.
    let opened: HostAnswer = false;
    if (this.opts.openLinked) opened = await this.opts.openLinked(filePath, { line, column, anchor });
    else if (this.opts.openFile) opened = await this.opts.openFile(filePath, { line, column });
    if (opened === false) await this.openHere(filePath, { line, column });
    const panel = opened !== false && opened?.filePath !== undefined ? opened : this;
    if (panel.filePath === filePath) panel.showAnchor(anchor);
  }
}

export class ViewerPanel extends ViewerNavigation {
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
    super();
    this._initState(container, opts);
    this._createToolbar(opts);
    this._initDom(container);

    // Wire toolbar events
    this._wireEvents();
    this._wireWindowButtons();
    this._wireZoomWheel();

    this._followFontStep();
    // Listen for Cmd/Ctrl+S from CM editors
    container.addEventListener('cm-save', () => {
      void this._save();
    });

    // The editor's keys from the toolbar and the preview; this panel as the last one used.
    container.addEventListener('keydown', (e) => this._onKeyDown(e));
    container.addEventListener('focusin', () => {
      setLastViewerPanel(this);
      // Moving between the editor and its bars asks git once, not every time.
      if (Date.now() - this._changeBaseAt > 2000) void this._refreshChangeBase();
    });
    viewerPanels.add(this);

    bindViewerEvents();
  }

  /** The text size of every viewer, now and when another one or another window changes it. */
  _followFontStep(): void {
    this._applyFontStep(readViewerFontStep());
    this._onFontStep = (e) => this._applyFontStep(Number(Reflect.get(e, 'detail')));
    window.addEventListener(VIEWER_FONT_STEP_EVENT, this._onFontStep);
    // Another window changed it (localStorage is shared by the app's windows).
    this._onStorage = (e) => {
      if (e.key === VIEWER_FONT_STEP_KEY) this._applyFontStep(readViewerFontStep());
    };
    window.addEventListener('storage', this._onStorage);
  }

  _panel(): this {
    return this;
  }

  _documentPreview(key: number, name: string): ViewerPreviewContent {
    return documentPreview(this, key, name);
  }

  _pptxPreview(key: number, name: string): ViewerPreviewContent {
    const bytes = this._presentationBytes;
    const version = this._openVersion;
    this._presentationBytes = null;
    return {
      kind: 'frame',
      key,
      title: `PowerPoint preview: ${name}`,
      src: this.previewUrl,
      isolated: true,
      // Once the frame loaded (its listener fires once).
      onLoad: (frame) => {
        if (version !== this._openVersion || !frame.contentWindow) return;
        // The sandbox has an opaque origin, so postMessage needs '*': to this exact frame, deck bytes only.
        // nosemgrep: javascript.browser.security.wildcard-postmessage-configuration.wildcard-postmessage-configuration -- an opaque origin has no other target
        frame.contentWindow.postMessage({ type: 'axiboard-pptx', buffer: present(bytes, 'bytes of the deck').buffer }, '*', [present(bytes, 'bytes of the deck').buffer]); // eslint-disable-line sonarjs/post-message -- the sandboxed frame has an opaque origin, which no other target reaches
        // The page around the slides in the app theme, now and when it changes.
        page().AppTheme?.frame(frame, 'pptx-preview.css');
      },
    };
  }

  /**
   * Open a file in the viewer. `preview.fresh`: the text given replaces what is
   * typed (a save that changed the file). `preview.missing`: the file is gone
   * and `content` is what its kept draft started from: empty for one still to be made.
   */
  open(title: string, filePath: string, content = '', preview: ViewerOpenPreview = {}): void {
    this._resetForOpen(preview);
    setLastViewerPanel(this);

    const previousPath = this.filePath;
    this._showFile(title, filePath, previousPath, preview);
    this._showButtons(filePath);
    // Read before the edit mode is restored below.
    const wantPreview = this._wantsPreview(filePath, content, preview);
    this._resetToEdit();
    this._forgetFile(previousPath !== filePath);
    const isMd = this._isMarkdown(filePath);
    this.wrapMode = isMd;
    if (this._isMedia()) {
      this._openMedia(filePath, preview);
      return;
    }
    this._fillEditor(filePath, content, preview);

    // Set wrap default based on file type
    this.wrapMode = isMd;
    this._applyWrap();

    // Re-apply preview preference
    if (wantPreview) {
      this._setPreview(true);
    }

    // Watch for external changes
    this._watchFile(filePath);
    if (preview.line) this.goToLocation(preview.line, preview.column);
  }

  async _save({ quiet = false }: { quiet?: boolean } = {}): Promise<void> {
    await saveViewerPanel(this, quiet);
  }

  /** The other viewers of the file in this window follow (main tells the other windows). */
  _shareDraft(change: ViewerDraftChange): void {
    shareViewerDraft(change, this);
  }

  /** Gone for good (a closed tab): the viewer is emptied and stops listening. */
  dispose(options?: { discard?: boolean }): void {
    this.destroy(options);
    viewerPanels.delete(this);
    if (lastViewerPanel === this) setLastViewerPanel(null);
    // A window that is going may have no events any more.
    if (typeof window.removeEventListener !== 'function') return;
    window.removeEventListener(VIEWER_FONT_STEP_EVENT, this._onFontStep);
    window.removeEventListener('storage', this._onStorage);
  }
}

// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a viewer panel holds and draws whatever it shows: its state, the markup's, the notice and the watched file
// (ViewerPanel, viewer-panel.ts, is made of this and the classes over it).
import { createElement } from 'react';
import { isBoardPath } from '../../../../shared/src/workboard/paths';
import { mountIsland } from '../../app/mount';
import { editorGlobal, requireEditorGlobal } from '../../editor/factories';
import type { PageEditor } from '../../app/page-vendors';
import type { JsonReaderState } from './json-reader';
import { ViewerPanelView } from './ViewerPanelView';
import type { ViewerPanelHooks, ViewerPanelUi } from './ViewerPanelView';
import type { ViewerToolbarApi } from './viewer-toolbar';
import type { ViewerHistory } from './history';
import type { ViewerDocument } from '../../documents/viewer-document';
import { isDocumentType } from '../../documents/kinds';
import { api, storedPreview } from './viewer-bridge';
import type { Timer, ViewerEditorView } from './viewer-bridge';
import type { ViewerPanelOptions, ViewerSyntax } from './viewer-panel';

/** Whether two syntax checks say the same. */
function sameSyntax(a: ViewerSyntax, b: ViewerSyntax): boolean {
  return a === b || (!!a && !!b && a.errors === b.errors && a.warnings === b.warnings && a.first === b.first);
}

export abstract class ViewerState {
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
  /** The notice shown says the last save did not happen. */
  declare _saveFailed: boolean;
  /** The version of the file on disk that the text last read or written is, and that of the text a conflict shows. */
  declare _diskVersion: string | undefined;
  declare _conflictVersion: string | undefined;
  declare _savedContent: string | null;
  declare _autosaveTimer: Timer | null;
  /** The editor shows a draft nobody has typed in yet: it is not saved by itself. */
  _draftHeld = false;
  declare _openedContent: string | null;
  declare _savedMarkBase: string | null;
  declare _changeBaseRequest: number;
  declare _changeBaseAt: number;
  declare previewType: string;
  /** The editor of the document shown, or why its place is taken by a message. */
  declare _document: ViewerDocument | null;
  declare _documentWhy: string | null;
  declare _objectUrl: string | null;
  declare _openVersion: number;
  declare _jsonState: JsonReaderState;
  declare toolbar: ViewerToolbarApi;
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

  /** The panel before anything is shown in it. */
  _initState(container: HTMLElement, opts: ViewerPanelOptions): void {
    this.container = container;
    this.opts = opts;
    // Where Go to Definition came from, for Go Back and Go Forward: { filePath, line, column }.
    this._history = opts.history || { back: [], forward: [], edits: [] };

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
    this._document = null;
    this._documentWhy = null;
    this._objectUrl = null;
    this._openVersion = 0;
    // Expanded nodes in the JSON reader, kept across reloads of the same file.
    this._jsonState = { open: null };
  }

  /** Draw the markup from `_ui` now (a root of the container, made the first time). */
  _paint(): void {
    mountIsland(this.container, createElement(ViewerPanelView, { ui: this._ui, hooks: this._hooks }), { sync: true });
  }

  /** Change the markup's state; drawn at once, and only when something differs. */
  _setUi(patch: Partial<ViewerPanelUi>): void {
    if (Object.entries(patch).every(([key, value]) => Reflect.get(this._ui, key) === value)) return;
    this._ui = { ...this._ui, ...patch };
    this._paint();
  }

  _isMedia(): boolean {
    return this.previewType === 'image' || isDocumentType(this.previewType);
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
    if (isBoardPath(this.filePath)) return 'See the drawing';
    if (this._isJson(this.filePath)) return 'Read JSON as a tree';
    return 'Toggle markdown preview';
  }

  /** The editor's text, with the file's line breaks (CRLF stays CRLF). */
  getContent(): string {
    if (!this.editorView) return '';
    return editorGlobal('cmGetText') ? requireEditorGlobal('cmGetText')(this.editorView) : this.editorView.state.doc.toString();
  }

  /** The text differs from what is on disk. */
  isDirty(): boolean {
    if (this._document) return this._document.changed;
    return !!this.editorView && !!this.filePath && this._savedContent !== null && ((this._missing && !!this._savedContent) || this.getContent() !== this._savedContent);
  }

  /**
   * What the file's syntax check finds, kept in `syntax` for the file's tab:
   * null when the file has no check, else { errors, warnings, first }.
   */
  _updateSyntax(): void {
    const found = this._checkSyntax();
    if (sameSyntax(found, this.syntax)) return;
    this.syntax = found;
    this.opts.onSyntaxChange?.(found);
  }

  _checkSyntax(): ViewerSyntax {
    return this.editorView && this.filePath && !this._isMedia() && editorGlobal('cmSyntaxCheck') ? requireEditorGlobal('cmSyntaxCheck')(this.filePath, this.getContent()) : null;
  }

  /** The title's dot follows whether there are unsaved changes. */
  _updateDirty(): void {
    this._updateSyntax();
    const dirty = this.isDirty();
    // A host's toolbar may have no dot for unsaved changes.
    const toolbar: Partial<Pick<ViewerToolbarApi, 'setDirty'>> = this.toolbar;
    toolbar.setDirty?.(dirty);
    if (dirty === this._dirtyShown) return;
    this._dirtyShown = dirty;
    this.opts.onDirtyChange?.(dirty);
  }

  /** The editor's text replaced with `content`, changing only what differs (the cursor stays). */
  _setEditorText(content: string): void {
    if (!this.editorView) return;
    if (editorGlobal('cmSetText')) requireEditorGlobal('cmSetText')(this.editorView, content);
    else this.editorView.dispatch({ changes: { from: 0, to: this.editorView.state.doc.length, insert: content } });
  }

  /** Put text in the editor that was not typed here: no draft, no autosave for it. */
  _applyShared(content: string): void {
    this._applyingShared = true;
    try {
      this._setEditorText(content);
    } finally {
      this._applyingShared = false;
    }
  }

  /** `failedSave`: the notice says the last save did not happen, which a draft being kept does not take down. */
  _showNotice(text: string, failedSave = false): void {
    this._saveFailed = failedSave;
    const { bars } = this._ui;
    // Each bar is put right under the toolbar: the last made is first.
    this._setUi({ bars: bars.includes('notice') ? bars : ['notice', ...bars], noticeText: text, noticeHidden: false });
  }

  _hideNotice(): void {
    this._saveFailed = false;
    if (this._ui.bars.includes('notice')) this._setUi({ noticeHidden: true });
  }

  _watchFile(filePath: string): void {
    if (!filePath || !api().watchFile) return;
    this._watchedPath = filePath;
    api().watchFile?.(filePath);
  }

  _unwatchFile(): void {
    if (this._watchedPath && api().unwatchFile) {
      api().unwatchFile?.(this._watchedPath);
      this._watchedPath = null;
    }
  }
}

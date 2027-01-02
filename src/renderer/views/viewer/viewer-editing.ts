// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The file a viewer panel shows and its editor: made, filled, marked, moved with a rename and emptied.
import { editorGlobal, requireEditorGlobal } from '../../editor/factories';
import { setToolbarButton } from './viewer-toolbar';
import { closeDocument, decodeBase64, openDocument } from './viewer-documents';
import { isDocumentType } from '../../documents/kinds';
import { api, clearTimer, storedPreview } from './viewer-bridge';
import type { EditorHost, ViewerEditorView, ViewerFileResult, ViewerOpenPreview } from './viewer-bridge';
import type { ViewerEditorHooks, ViewerPanel } from './viewer-panel';
import { ViewerControls } from './viewer-controls';

export abstract class ViewerEditing extends ViewerControls {
  abstract _editorHooks(): ViewerEditorHooks;
  abstract _panel(): ViewerPanel;

  /** The file shown goes: its draft kept, its watcher and its preview gone. */
  _resetForOpen(preview: ViewerOpenPreview): void {
    // What was typed in the file shown is kept before it goes.
    if (!preview.fresh) this._flushDraft();
    clearTimer(this._draftTimer);
    this._draftStored = false;
    this._draftContent = null;
    this._discarded = false;
    this._base = null;
    this._missing = !!preview.missing;
    this._diskVersion = preview.version;
    this._hideNotice();
    this._unwatchFile();
    closeDocument(this._panel());
    this._clearPreview();
    this._hideConflict();
    this._openVersion++;
  }

  /** The title, path and buttons of `filePath`, and what kind of preview it has. */
  _showFile(title: string, filePath: string, previousPath: string, preview: ViewerOpenPreview): void {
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
  }

  /** The buttons a file of this kind has. */
  _showButtons(filePath: string): void {
    const isMedia = this._isMedia();
    const previews = this._isMarkdown(filePath) || this.previewType === 'html' || this._isJson(filePath);

    // Show/hide preview button based on file type
    if (this.toolbar.previewBtn) {
      setToolbarButton(this.toolbar, 'previewBtn', { hidden: isMedia || !previews });
    }
    for (const key of ['wrapBtn', 'findBtn', 'gotoLineBtn', 'saveBtn', 'copyContentBtn', 'fontSmallerBtn', 'fontLargerBtn'] as const) {
      if (this.toolbar[key]) setToolbarButton(this.toolbar, key, { hidden: isMedia });
    }
  }

  /** Whether the file opens formatted. JSON opens in the reader unless this viewer was last switched to editing it. */
  _wantsPreview(filePath: string, content: string, preview: ViewerOpenPreview): boolean {
    const isMd = this._isMarkdown(filePath);
    const isHtml = this.previewType === 'html';
    const jsonKey = this._jsonPreviewKey();
    return isHtml || (isMd && !(preview.missing && !content) && storedPreview(this.opts.storageKey, !!this.opts.previewByDefault)) || (this._isJson(filePath) && (!jsonKey || localStorage.getItem(jsonKey) !== 'false'));
  }

  /** Back to edit mode before the content changes (without touching localStorage). */
  _resetToEdit(): void {
    // Reset to edit mode before updating content (without touching localStorage)
    this._setUi({ editorHidden: this._isMedia() });
    this.previewMode = false;
    this.toolbar.setPreviewMode(false);
    if (this.toolbar.previewBtn) {
      const label = this._previewLabel();
      setToolbarButton(this.toolbar, 'previewBtn', { title: label, label, pressed: false });
    }
  }

  /** Another file: what was measured and built for the last one goes. */
  _forgetFile(isNew: boolean): void {
    if (isNew) {
      this._openedContent = null;
      this._savedMarkBase = null;
    }

    // Recreate when changing files so language, undo history and search state
    // cannot leak from the previous file into this one.
    if (this.editorView && (isNew || this._isMedia())) {
      this._destroyEditor();
    }
  }

  /** An image, read-only; a deck; or a document with its editor (viewer-documents.ts). */
  _openMedia(filePath: string, preview: ViewerOpenPreview): void {
    if (openDocument(this._panel(), filePath, preview)) return;
    const bytes = decodeBase64(preview.base64 || '');
    if (this.previewType === 'pptx') this._presentationBytes = bytes;
    else this._objectUrl = URL.createObjectURL(new Blob([bytes], { type: preview.mimeType ?? '' }));
    this.previewMode = true;
    this._renderPreview();
    this._watchFile(filePath);
  }

  /** The file's text in the editor, its draft put back over it. */
  _fillEditor(filePath: string, content: string, preview: ViewerOpenPreview): void {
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
    void this._refreshChangeBase();
    if (this._missing) this._showNotice(content ? 'This file is no longer on disk. Save writes it again.' : 'This file is not there yet. Save makes it.');
  }

  _createEditor(content: string, filePath: string): void {
    const onChange = () => this._edited();
    if (editorGlobal('createCodeEditor')) {
      this.editorView = requireEditorGlobal('createCodeEditor')(this.editorEl, {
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
      this.editorView = requireEditorGlobal('createEditableViewer')(this.editorEl, content, filePath, { wrap: this.wrapMode, onChange });
    } else {
      this.editorView = requireEditorGlobal('createPlanEditor')(this.editorEl, { onChange });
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

  /** The editor that marks the changed lines of the file shown, or null. */
  _marksView(): ViewerEditorView | null {
    const view = this.editorView;
    if (!view || !this.filePath || !this._marksChanges() || !editorGlobal('cmSetChangeBase') || this._isMedia()) return null;
    return view;
  }

  /** The change marks are measured from the last save; before one, from git's staged copy of the file, else from the text as opened. */
  async _refreshChangeBase(): Promise<void> {
    const view = this._marksView();
    if (!view) return;
    const version = this._openVersion;
    const request = ++this._changeBaseRequest;
    this._changeBaseAt = Date.now();
    if (this._savedMarkBase !== null) {
      requireEditorGlobal('cmSetChangeBase')(view, this._savedMarkBase);
      return;
    }
    let staged: unknown = null;
    try {
      staged = (await api().getFileChangeBase?.(this.filePath))?.base;
    } catch {
      /* no staged copy: the text as opened */
    }
    // Another file, or a later read, since.
    if (request !== this._changeBaseRequest || version !== this._openVersion || view !== this.editorView) return;
    requireEditorGlobal('cmSetChangeBase')(view, typeof staged === 'string' ? staged : this._openedContent);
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

  /** The renamed file as read, under the buffer there was; `unsaved` is what its edits differed from. */
  _showRelocated(title: string, result: ViewerFileResult, unsaved: { saved: string | null; base: string | null } | null): void {
    // A new extension must not discard an editable buffer by switching it
    // to a binary preview. Reopening later uses the new file type normally.
    const preview = this.editorView && (result.previewType === 'image' || isDocumentType(String(result.previewType))) ? { ...result, previewType: 'text' } : result;
    this.open(title, this.filePath, this.editorView ? this.getContent() : result.content, { ...preview, fresh: true });
    if (unsaved && this.editorView) {
      this._savedContent = unsaved.saved;
      this._base = unsaved.base;
      this._updateDirty();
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
    let result: ViewerFileResult | null | undefined;
    try {
      result = await api().readFileForPanel?.(filePath);
    } catch {
      /* not readable: the buffer stays */
    }
    if (version !== this._openVersion) return null;
    if (result?.ok) this._showRelocated(title, result, dirty ? { saved, base } : null);
    else this._watchFile(filePath);
    if (dirty) this._flushDraft();
    return result;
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
    if (discard) this._document?.discard();
    closeDocument(this._panel());
    this._clearPreview();
    this.filePath = '';
    this.previewMode = false;
    this._jsonState = { open: null };
    this._updateDirty();
  }
}

// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Unsaved text of a viewer panel: its draft, the file changing on disk and the question that asks which one stays.
import { present } from '../../../common/present';
import { elementOf } from '../../ui/event-target';
import { editorGlobal, requireEditorGlobal } from '../../editor/factories';
import { VIEWER_DRAFT_DELAY_MS, VIEWER_DRAFT_MAX_WAIT_MS, api, clearTimer, readForPanel, sameViewerText } from './viewer-bridge';
import type { ViewerDraftChange, ViewerFileResult, ViewerOpenPreview } from './viewer-bridge';
import { ViewerActions } from './viewer-actions';
import { decodeBase64 } from './viewer-documents';

export abstract class ViewerDrafts extends ViewerActions {
  abstract _shareDraft(change: ViewerDraftChange): void;
  abstract _refreshChangeBase(): Promise<void>;
  abstract open(title: string, filePath: string, content?: string, preview?: ViewerOpenPreview): void;

  /**
   * Before this viewer shows another file or closes: with unsaved changes,
   * ask whether to save them (Save, Don't Save, Cancel). Resolves to false
   * when the user cancels, true when it can go on. An autosaving viewer saves.
   */
  async confirmLeave(): Promise<boolean> {
    if (!this.isDirty()) return true;
    if (this.opts.autosaveMs) {
      await this.flush();
      return true;
    }
    if (!this.opts.onSave || !api().confirmUnsavedChanges) return true;
    const name = this.toolbar.titleEl.textContent || this.filePath.split(/[\\/]/).pop();
    const choice = await api().confirmUnsavedChanges?.(name);
    if (choice === 'cancel') return false;
    if (choice === 'save') {
      await this._save({ quiet: true });
      return !this.isDirty();
    }
    this.discardDraft();
    return true;
  }

  /** After an edit: keep the draft; with autosave, save once the typing has stopped. */
  _edited(): void {
    this._updateDirty();
    if (this._applyingShared) return;
    this._discarded = false;
    this._draftHeld = false;
    if (this._draftsOn()) {
      clearTimer(this._draftTimer);
      this._draftDue ||= Date.now() + VIEWER_DRAFT_MAX_WAIT_MS;
      const wait = Math.max(0, Math.min(VIEWER_DRAFT_DELAY_MS, this._draftDue - Date.now()));
      this._draftTimer = setTimeout(() => this._flushDraft(), wait);
    }
    if (!this.opts.autosaveMs || !this.opts.onSave) return;
    clearTimer(this._autosaveTimer);
    this._autosaveTimer = setTimeout(() => {
      if (this.isDirty()) void this._save({ quiet: true });
    }, this.opts.autosaveMs);
  }

  /** Save now what is not saved yet (closing, moving to a window): resolves when it is written. */
  async flush(): Promise<void> {
    clearTimer(this._autosaveTimer);
    if (this.isDirty() && !this._draftHeld) await this._save({ quiet: true });
  }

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
    this._takeDraft(draft.content, draft.base, disk);
  }

  /** The draft's text in the editor, over the file `disk` it may no longer match. */
  _takeDraft(content: string, base: unknown, disk: string | null): void {
    this._applyShared(content);
    this._draftContent = this.getContent();
    this._base = typeof base === 'string' ? base : disk;
    this._updateDirty();
    // The file moved on since the edits began: asked, as for a change on disk.
    if (!this._missing && !sameViewerText(this._base, disk)) this._showConflict(present(disk, 'text on disk'), this._diskVersion);
    if (this.opts.keepDraftUntilTyped) this._draftHeld = true;
    else if (this.opts.autosaveMs) this._edited();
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
    return this._writeDraft();
  }

  _draftNotKept(error: string | undefined): false {
    this._draftContent = null;
    this._showNotice(`Axiboard could not keep a copy of your unsaved changes (${error || 'unknown error'}). Save the file.`);
    return false;
  }

  _writeDraft(): boolean {
    const content = this.getContent();
    if (this._draftStored && content === this._draftContent) return true;
    const draft = { content, base: this._base ?? this._savedContent };
    const result = api().setDraft?.(this.filePath, draft);
    if (!result?.ok) return this._draftNotKept(result?.error);
    if (!this._missing && !this._saveFailed) this._hideNotice();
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
    this._document?.discard();
    clearTimer(this._draftTimer);
    this._discarded = true;
    this._dropDraft();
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
      // Saved by another viewer: the version it wrote is not known here, so a save is not held to the old one.
      this._diskVersion = undefined;
      this._missing = false;
      this._hideConflict();
      this._hideNotice();
    }
    this._updateDirty();
    if (this.previewMode) this._renderPreview();
  }

  /** The file changed on disk (main process). */
  _onFileChanged(changedPath: unknown): void {
    if (changedPath === this._watchedPath && !this._saving) void this._reloadFromDisk();
  }

  async _reloadFromDisk(): Promise<void> {
    if (!this.filePath || !api().readFileForPanel) return;
    const version = this._openVersion;
    const result = await readForPanel(this.filePath);
    if (version !== this._openVersion) return;
    if (!result.ok) return;
    if (this._isMedia()) {
      this._reloadMedia(result);
      return;
    }

    void this._refreshChangeBase();
    const newContent = result.content;
    const wasMissing = this._missing;
    this._missing = false;
    if (wasMissing) this._hideNotice();
    if (sameViewerText(newContent, this.getContent())) {
      // On disk is what the editor has (the save just made, or the same edit).
      this._savedContent = this.getContent();
      this._base = this._savedContent;
      this._diskVersion = result.version;
      this._hideConflict();
      this._updateDirty();
      this._dropDraft();
      return;
    }
    if (this.isDirty()) {
      // Unsaved changes are never overwritten: ask.
      this._showConflict(newContent, result.version);
      return;
    }
    this._applyDiskContent(newContent, result.version);
  }

  /** An image or a deck is shown again; a document's editor takes the file, or asks (viewer-documents.ts). */
  _reloadMedia(result: ViewerFileResult): void {
    if (!this._document) {
      this.open(this.toolbar.titleEl.textContent, this.filePath, result.content, result);
    } else if (result.base64 !== undefined && !result.unreadable) {
      this._document.diskChanged({ bytes: decodeBase64(result.base64), version: result.version });
    }
  }

  /** The file as it is on disk in the editor (only what changed), as the text an edit differs from. */
  _applyDiskContent(content: string, version?: string): void {
    this._diskVersion = version;
    this._hideConflict();
    clearTimer(this._draftTimer);
    this._applyShared(content);
    this._savedContent = this.getContent();
    this._base = this._savedContent;
    this._updateDirty();
    this._dropDraft();
    if (this.previewMode) this._renderPreview();
  }

  _showConflict(diskContent: string, version?: string): void {
    this._diskContent = diskContent;
    this._conflictVersion = version;
    const { bars } = this._ui;
    this._setUi({ bars: bars.includes('conflict') ? bars : ['conflict', ...bars], conflictHidden: false });
    if (this._compareView) this._toggleCompare(true);
  }

  _onConflictClick(e: MouseEvent): void {
    const act = elementOf(e.target)?.closest<HTMLElement>('[data-act]')?.dataset.act;
    if (act === 'reload') this._applyDiskContent(this._diskContent, this._conflictVersion);
    else if (act === 'keep') this._keepMine();
    else if (act === 'compare') this._toggleCompare();
  }

  /** Keep Mine: the edits now start from the file as it is on disk. */
  _keepMine(): void {
    this._base = this._diskContent;
    this._diskVersion = this._conflictVersion;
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
    if (this._compareView && !refresh) {
      this._closeCompare();
      return;
    }
    this._closeCompare();
    if (!editorGlobal('createUnifiedMergeViewer')) return;
    if (this.previewMode) this._setPreview(false);
    // The compare slot is made after the editor, which is hidden meanwhile.
    this._setUi({ compareHost: true, editorHidden: true });
    this._compareView = requireEditorGlobal('createUnifiedMergeViewer')(present(this._compareHost, 'slot of the comparison'), this._diskContent || '', this.getContent(), { filename: this.filePath, readOnly: true });
    this._setUi({ comparing: true });
  }

  _closeCompare(): void {
    if (!this._compareView) return;
    this._compareView.destroy();
    this._compareView = null;
    this._setUi({
      compareHost: false,
      comparing: false,
      editorHidden: !this.previewMode && !this._isMedia() ? false : this._ui.editorHidden,
    });
    this._compareHost = null;
  }
}

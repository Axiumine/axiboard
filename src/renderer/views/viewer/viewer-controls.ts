// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A viewer panel's toolbar and markup, and what their buttons do.
import { alertOnTarget } from '../../ui/overlay-target';
import { createZoomWheelListener } from '../../terminal/terminal-zoom';
import { editorGlobal, requireEditorGlobal } from '../../editor/factories';
import { messageOf } from '../../../common/unknown-values';
import { initialViewerPanelUi } from './ViewerPanelView';
import { createViewerToolbar, setToolbarButton } from './viewer-toolbar';
import { readViewerFontStep, setViewerFontStep } from './viewer-font-step';
import { api } from './viewer-bridge';
import { IS_MAC_VIEWER } from './viewer-keys';
import type { ViewerPanelOptions } from './viewer-panel';
import { ViewerDrafts } from './viewer-drafts';

export abstract class ViewerControls extends ViewerDrafts {
  abstract _onPreviewClick(e: MouseEvent): void;

  /** The toolbar with every button the options allow: which show follows the file (open). */
  _createToolbar(opts: ViewerPanelOptions): void {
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
  }

  /** The markup in the container, the toolbar first. */
  _initDom(container: HTMLElement): void {
    // The panel's markup is a React tree in the container: the editor's slot, the find
    // bar's anchor and the preview (ViewerPanelView). The toolbar goes first, before it.
    this._ui = initialViewerPanelUi();
    this._previewKey = 0;
    this._compareHost = null;
    this._previewFindBar = null;
    this._hooks = {
      editor: (element) => {
        if (element) this.editorEl = element;
      },
      compare: (element) => {
        if (element) this._compareHost = element;
      },
      findAnchor: (element) => {
        if (element) this.previewFindHost = element;
      },
      preview: (element) => {
        if (element) this.previewEl = element;
      },
      notice: (element) => {
        if (element) this.noticeEl = element;
      },
      conflict: (element) => {
        if (element) this.conflictEl = element;
      },
      onPreviewClick: (e) => this._onPreviewClick(e),
      onConflictClick: (e) => this._onConflictClick(e),
      onDocumentCommand: (id) => this._document?.command(id),
      onDocumentAction: (id) => {
        if (this._document) this._document.act(id);
        else this._setUi({ documentNotice: null });
      },
    };
    this._paint();
    container.insertBefore(this.toolbar.el, container.firstChild);

    // Hide preview initially (shown in open() if markdown)
    if (this.toolbar.previewBtn) setToolbarButton(this.toolbar, 'previewBtn', { hidden: true });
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
        if (this.editorView && editorGlobal('cmOpenGotoLine')) requireEditorGlobal('cmOpenGotoLine')(this.editorView);
      });
    }

    if (toolbar.saveBtn && opts.onSave) {
      toolbar.saveBtn.addEventListener('click', () => {
        void this._save();
      });
    }

    if (toolbar.openExternalBtn) {
      toolbar.openExternalBtn.addEventListener('click', () => {
        void this._openExternally();
      });
    }

    if (toolbar.shareBtn) {
      toolbar.shareBtn.addEventListener('click', () => {
        void this._share();
      });
    }

    if (toolbar.revealBtn) {
      toolbar.revealBtn.addEventListener('click', () => {
        if (this.filePath) api().revealFile(this.filePath);
      });
    }
  }

  /** The text size, the window, Close and the two copies. */
  _wireWindowButtons(): void {
    const { toolbar, opts } = this;

    if (toolbar.fontSmallerBtn) {
      toolbar.fontSmallerBtn.addEventListener('click', () => setViewerFontStep(readViewerFontStep() - 1));
    }

    if (toolbar.fontLargerBtn) {
      toolbar.fontLargerBtn.addEventListener('click', () => setViewerFontStep(readViewerFontStep() + 1));
    }

    if (toolbar.popOutBtn && opts.onPopOut) {
      toolbar.popOutBtn.addEventListener('click', () => opts.onPopOut?.());
    }

    if (toolbar.closeBtn && opts.onClose) {
      toolbar.closeBtn.addEventListener('click', () => {
        void this.confirmLeave().then((leave) => {
          if (leave) opts.onClose?.();
        });
      });
    }

    if (toolbar.copyPathBtn) {
      toolbar.copyPathBtn.addEventListener('click', () => {
        void navigator.clipboard.writeText(this.filePath);
        toolbar.flashCopyPath();
      });
    }

    if (toolbar.copyContentBtn) {
      toolbar.copyContentBtn.addEventListener('click', () => {
        const content = this.getContent();
        void navigator.clipboard.writeText(content);
        toolbar.flashCopyContent();
      });
    }
  }

  /** The zoom wheel over the editor or the Markdown preview is A− / A+. */
  _wireZoomWheel(): void {
    const zoom = createZoomWheelListener({
      mac: IS_MAC_VIEWER,
      onStep: (step) => setViewerFontStep(readViewerFontStep() + step),
    });
    const options = { capture: true, passive: false };
    this.editorEl.addEventListener('wheel', zoom, options);
    // The other previews drawn there do not follow the text size.
    this.previewEl.addEventListener(
      'wheel',
      (e) => {
        if (this.previewEl.className === 'markdown-preview') zoom(e);
      },
      options,
    );
  }

  // Opens the file as saved on disk; unsaved edits stay in this editor.
  async _openExternally(): Promise<void> {
    if (!this.filePath) return;
    try {
      const opened = await api().openFileExternally(this.filePath, null);
      if (!opened?.ok) alertOnTarget(opened?.error || 'Could not open the file in its default application.');
    } catch (error) {
      alertOnTarget(messageOf(error) || 'Could not open the file in its default application.');
    }
  }

  // Shares the file as saved on disk; unsaved edits stay in this editor.
  async _share(): Promise<void> {
    if (!this.filePath) return;
    try {
      const shared = await api().shareFile(this.filePath);
      if (!shared?.ok) alertOnTarget(shared?.error || 'Could not share the file.');
    } catch (error) {
      alertOnTarget(messageOf(error) || 'Could not share the file.');
    }
  }
}

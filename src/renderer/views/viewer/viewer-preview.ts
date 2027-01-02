// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The preview of a viewer panel: Markdown, a JSON tree, an image, a PDF, a page or a deck, its find bar and its text size.
import { present } from '../../../common/present';
import { headingSlugs } from '../../../../shared/src/markdown-links';
import { readBoardFile } from '../../../../shared/src/workboard/file';
import { isBoardPath } from '../../../../shared/src/workboard/paths';
import { sanitizeMarkdownHtml } from '../../ui/markdown-html';
import { requireEditorGlobal } from '../../editor/factories';
import { pageEditor } from '../../app/page-vendors';
import { JsonReader } from './json-reader';
import type { ViewerPanelUi, ViewerPreviewContent } from './ViewerPanelView';
import { previewMedia } from './markdown-images';
import { markdownText } from './markdown-text';
import { setToolbarButton } from './viewer-toolbar';
import { VIEWER_FONT_STEP_MAX, VIEWER_FONT_STEP_MIN, clampViewerFontStep } from './viewer-font-step';
import { ViewerState } from './viewer-state';

export abstract class ViewerPreview extends ViewerState {
  abstract _pptxPreview(key: number, name: string): ViewerPreviewContent;
  abstract _documentPreview(key: number, name: string): ViewerPreviewContent;
  abstract goToLocation(line: number, column?: number): void;
  abstract openFind(options?: { replace?: boolean }): boolean;

  _renderPreview(): void {
    const name = String(this.filePath.split(/[\\/]/).pop());
    const key = ++this._previewKey;
    const { className, display = 'block', preview } = this._previewOf(key, name);
    this._setUi({ previewClass: className, previewDisplay: display, preview });
    // The text was drawn again: an open find bar searches it again.
    if (this._previewFindBar) this._previewFindBar.refresh();
  }

  /** What the preview of the file shown draws, and how its box is laid out. */
  _previewOf(key: number, name: string): { className: string; display?: ViewerPanelUi['previewDisplay']; preview: ViewerPreviewContent } {
    const media = 'viewer-media-preview';
    if (this._document || this._documentWhy !== null) return { className: `${media} viewer-media-preview--document`, preview: this._documentPreview(key, name) };
    if (this.previewType === 'pptx') return { className: media, preview: this._pptxPreview(key, name) };
    if (this.previewType === 'image') {
      const preview: ViewerPreviewContent = { kind: 'image', key, alt: name, src: present(this._objectUrl, 'object URL of the image') };
      return { className: `${media} viewer-media-preview--image`, display: 'flex', preview };
    }
    if (this.previewType === 'html') return { className: media, preview: this._htmlPreview(key, name) };
    const drawing = this._drawingPreview(key, name);
    if (drawing) return { className: `${media} viewer-media-preview--document`, preview: drawing };
    if (this._isJson(this.filePath)) return { className: 'json-reader', preview: this._jsonPreview(key) };
    // Relative images and videos, and uploaded videos (markdown-images.ts).
    const walkTokens = previewMedia(this.filePath);
    return { className: 'markdown-preview', preview: { kind: 'markdown', html: sanitizeMarkdownHtml(markdownText(this.getContent(), { walkTokens })) } };
  }

  /** The page as typed, in a frame that reaches only its own folder's assets. */
  _htmlPreview(key: number, name: string): ViewerPreviewContent {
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
    return { kind: 'frame', key, title: `HTML preview: ${name}`, srcDoc: '<!DOCTYPE html>\n' + doc.documentElement.outerHTML, isolated: true };
  }

  /** A file of the Workboard, drawn; null for any other, and for one that cannot be drawn, which is read as the JSON it is. */
  _drawingPreview(key: number, name: string): ViewerPreviewContent | null {
    if (!isBoardPath(this.filePath)) return null;
    const read = readBoardFile(this.getContent());
    return read.ok ? { kind: 'drawing', key, label: read.file.name || name, file: read.file } : null;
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
      kind: 'json-error',
      key,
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
    this._rememberPreview();
  }

  /** The Preview/Source choice, kept for the next file of the kind. */
  _rememberPreview(): void {
    if (this._isMarkdown(this.filePath) && this.opts.storageKey) {
      localStorage.setItem(this.opts.storageKey, String(this.previewMode));
    } else if (this._isJson(this.filePath) && this._jsonPreviewKey()) {
      localStorage.setItem(String(this._jsonPreviewKey()), String(this.previewMode));
    }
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
    if (view.className !== 'markdown-preview' || !view.scrollTop) return null;
    const top = view.getBoundingClientRect().top;
    const block = Array.from(view.children).find((child) => child.getBoundingClientRect().bottom > top);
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

  _canFindInPreview(): boolean {
    return this.previewMode && !this._isMedia() && this.previewType !== 'html' && this._ui.preview?.kind !== 'drawing' && !!pageEditor()?.cmCreatePreviewFind;
  }

  _previewFind() {
    if (!this._previewFindBar) {
      this._previewFindBar = requireEditorGlobal('cmCreatePreviewFind')(this.previewFindHost, this.previewEl, {
        onReplaceInSource: () => this.openFind({ replace: true }),
      });
    }
    return this._previewFindBar;
  }

  /** Scroll the Markdown preview to the section `anchor` names, as GitHub names headings. */
  showAnchor(anchor: string | undefined): void {
    if (!anchor || !this.previewMode) return;
    const headings = [...this.previewEl.querySelectorAll('h1, h2, h3, h4, h5, h6')];
    const slugs = headingSlugs(headings.map((h) => h.textContent));
    const at = slugs.indexOf(anchor.toLowerCase());
    const found =
      (at < 0 ? undefined : headings[at]) ||
      // An anchor written in the file as HTML.
      [...this.previewEl.querySelectorAll('[id], a[name]')].find((el) => el.id === anchor || el.getAttribute('name') === anchor);
    // Only the preview scrolls (scrollIntoView would move the boxes around it too).
    if (found) this.previewEl.scrollTop += found.getBoundingClientRect().top - this.previewEl.getBoundingClientRect().top;
  }
}

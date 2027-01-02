// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The documents of a viewer panel: which preview they get, and what their editor (documents/viewer-document.ts) asks of the panel.
import { alertOnTarget } from '../../ui/overlay-target';
import { messageOf } from '../../../common/unknown-values';
import { emptyDocument } from '../../documents/kinds';
import { ViewerDocument } from '../../documents/viewer-document';
import type { DocumentPanel, DocumentRead } from '../../documents/viewer-document';
import type { ViewerPreviewContent } from './ViewerPanelView';
import { api, page, readForPanel } from './viewer-bridge';
import type { ViewerOpenPreview } from './viewer-bridge';
import { setToolbarButton } from './viewer-toolbar';
import type { ViewerPanel } from './viewer-panel';

export function decodeBase64(base64: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
}

async function readDocument(panel: ViewerPanel): Promise<DocumentRead | null> {
  const result = await readForPanel(panel.filePath);
  return result.ok && result.base64 !== undefined ? { bytes: decodeBase64(result.base64), version: result.version } : null;
}

/** Show `filePath`, in the host's way when it has one (a tab), else here; then say what the notice says there. */
async function showOther(panel: ViewerPanel, filePath: string, notice: Parameters<DocumentPanel['show']>[1]): Promise<void> {
  const opened = panel.opts.openFile ? await panel.opts.openFile(filePath, {}) : false;
  let target = panel;
  if (opened !== false && opened?.filePath !== undefined) target = opened;
  else if (opened === false) {
    const result = await readForPanel(filePath);
    if (result.ok) panel.open(String(filePath.split(/[\\/]/).pop()), filePath, '', result);
  }
  if (target.filePath === filePath) target._setUi({ documentNotice: notice });
}

/** A link of a document, which may be anybody's: only a web or mail address, after a yes. */
function follow(url: string): void {
  if (!/^(https?:|mailto:)/i.test(url)) return;
  if (window.confirm(`Open this link from the document?\n\n${url}`)) void api().openExternal(url);
}

function panelOf(panel: ViewerPanel): DocumentPanel {
  return {
    toolbar: (items) => panel._setUi({ documentBar: items }),
    notice: (notice) => panel._setUi({ documentNotice: notice }),
    changed: () => panel._updateDirty(),
    saved: () => panel.toolbar.flashSave(),
    read: () => readDocument(panel),
    show: (filePath, notice) => showOther(panel, filePath, notice),
    link: follow,
    unreadable: () => {
      closeDocument(panel);
      panel._documentWhy = 'damaged';
      if (panel.toolbar.saveBtn) setToolbarButton(panel.toolbar, 'saveBtn', { hidden: true });
      panel._renderPreview();
    },
  };
}

/** What stands in the place of a document that is not shown, and why. */
function emptyPreview(panel: ViewerPanel, key: number, why: string | undefined): ViewerPreviewContent {
  const filePath = panel.filePath;
  return {
    kind: 'document-empty',
    key,
    ...emptyDocument(panel.previewType, why),
    onOpen: () => {
      void api()
        .openFileExternally(filePath, null)
        .then((opened) => {
          if (!opened?.ok) alertOnTarget(opened?.error || 'Could not open the file in its default application.');
        })
        .catch((error: unknown) => alertOnTarget(messageOf(error)));
    },
    onReveal: () => void api().revealFile(filePath),
  };
}

/** Whether the file is shown by an editor of documents, or by what stands in its place. */
export function openDocument(panel: ViewerPanel, filePath: string, preview: ViewerOpenPreview): boolean {
  const type = panel.previewType;
  const empty = !!preview.unreadable || type === 'docx' || type === 'xlsx';
  if (!empty && type !== 'pdf') return false;
  panel.previewMode = true;
  if (empty) panel._documentWhy = preview.unreadable ?? '';
  else panel._document = new ViewerDocument(panelOf(panel), filePath, { bytes: decodeBase64(preview.base64 ?? ''), version: preview.version });
  if (panel.toolbar.saveBtn) setToolbarButton(panel.toolbar, 'saveBtn', { hidden: empty || !panel.opts.onSave });
  panel._renderPreview();
  panel._updateDirty();
  panel._watchFile(filePath);
  return true;
}

export function closeDocument(panel: ViewerPanel): void {
  panel._document?.dispose();
  panel._document = null;
  panel._documentWhy = null;
  panel._setUi({ documentBar: null, documentNotice: null });
}

/** The editor's page in its frame. */
export function documentPreview(panel: ViewerPanel, key: number, name: string): ViewerPreviewContent {
  const document_ = panel._document;
  if (!document_) return emptyPreview(panel, key, panel._documentWhy ?? undefined);
  return {
    kind: 'frame',
    key,
    title: `PDF: ${name}`,
    src: panel.previewUrl,
    isolated: true,
    onLoad: (frame) => {
      if (panel._document !== document_ || !frame.contentWindow) return;
      // The page around the document in the app theme, now and when it changes.
      page().AppTheme?.frame(frame, 'document-pdf.css');
      document_.attach(frame);
    },
  };
}

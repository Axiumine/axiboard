// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A file in a window of its own (main.js openFileWindow):
// file-window.html?file=<absolute path>. The editor of the sidebar's Files tab
// for that file alone: edit and save, preview, open elsewhere, and the pin
// that keeps the window above the others (tool-window.js).
// Was file-window.js.
// The window's message is React, rendered through a portal at the end of the
// panel's host (the root sits on an element outside the page), so the page
// has no wrapper it never had.

import { createPortal } from 'react-dom';
import { mountIsland } from '../../app/mount';
import { ViewerPanel } from './viewer-panel';
import type { ViewerOpenPreview } from './viewer-panel';
import { openUnsupportedFile } from './file-actions';

/** The message under the toolbar when the file cannot be shown here. */
function FileWindowMessage({ text }: { text: string }) {
  return <div className="plans-empty file-window-message">{text}</div>;
}

/** What the main process answers to readFileForPanel. */
type FileWindowResult = ViewerOpenPreview & { ok?: boolean; error?: string; content?: string; code?: string };

/** The members of window.api this window calls. */
interface FileWindowApi {
  saveFileForPanel(path: string, content: string, options?: { create: boolean }): Promise<{ ok?: boolean; error?: string } | null | undefined>;
  openFileWindow(filePath: string): Promise<unknown>;
  readFileForPanel(filePath: string): Promise<FileWindowResult | null | undefined>;
  getDraft?(filePath: string): { base?: unknown } | null | undefined;
}

const api = (): FileWindowApi => window.api as unknown as FileWindowApi;

export async function startFileWindow(): Promise<void> {
  const filePath = new URLSearchParams(location.search).get('file') || '';
  const name = filePath.split(/[\\/]/).pop() || 'File';
  document.title = name;

  const host = document.getElementById('file-window') as HTMLElement;
  const panel = new ViewerPanel(host, {
    copyPath: true, copyContent: true, language: 'auto', storageKey: 'markdownPreviewMode', previewByDefault: true,
    onSave: (path, content, options) => api().saveFileForPanel(path, content, options),
    // This window stays its file's: a linked file opens in a window of its own.
    openLinked: (filePath) => api().openFileWindow(filePath) as Promise<void>,
  });
  // The pin closes the toolbar's row of buttons.
  const pin = document.getElementById('tool-window-pin');
  const controls = panel.toolbar.el.querySelector('.viewer-toolbar-controls') || panel.toolbar.el;
  if (pin) controls.appendChild(pin);

  const showMessage = (text: string): void => {
    // The React root's own element, never in the page: the message is portalled into the host.
    const root = host.ownerDocument.createElement('div');
    mountIsland(root, createPortal(<FileWindowMessage text={text} />, host), { sync: true });
  };

  let result: FileWindowResult | null | undefined;
  try { result = await api().readFileForPanel(filePath); } catch (err) { result = { ok: false, error: (err as Error).message }; }
  // Unsaved text of a file that is gone is still shown, to be saved again.
  const draft = result?.ok ? null : api().getDraft?.(filePath);
  if (draft) {
    panel.open(name, filePath, draft.base as string, { missing: true });
    return;
  }
  if (await openUnsupportedFile(result, filePath)) {
    panel.toolbar.setTitle(name);
    panel.toolbar.setPath(filePath);
    showMessage('This file has no preview here: it opened in its default application.');
    return;
  }
  if (!result?.ok) {
    panel.toolbar.setTitle(name);
    panel.toolbar.setPath(filePath);
    showMessage(result?.error || 'Unable to open the file.');
    return;
  }
  panel.open(name, filePath, result.content || '', result);
}

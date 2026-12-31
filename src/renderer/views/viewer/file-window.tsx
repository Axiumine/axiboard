// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A file in a window of its own (main.js openFileWindow):
// file-window.html?file=<absolute path>. The editor of the sidebar's Files tab
// for that file alone: edit and save, preview, open elsewhere, and the pin
// that keeps the window above the others (tool-window.js).
// With ?untitled=<name> it starts as a new file that is nowhere yet
// (untitled-window.tsx), and is the file's from the first save.
// Was file-window.js.
// The window's message is React, rendered through a portal at the end of the
// panel's host (the root sits on an element outside the page), so the page
// has no wrapper it never had.

import { createPortal } from 'react-dom';
import { mountIsland } from '../../app/mount';
import { ViewerPanel } from './viewer-panel';
import type { ViewerOpenPreview } from './viewer-panel';
import { openUnsupportedFile } from './file-actions';
import { startUntitledWindow } from './untitled-window';
import type { TextPlace } from './untitled-window';
import { present } from '../../../common/present';
import { messageOf } from '../../../common/unknown-values';

/** The message under the toolbar when the file cannot be shown here. */
function FileWindowMessage({ text }: Readonly<{ text: string }>) {
  return <div className="plans-empty file-window-message">{text}</div>;
}

/** What the main process answers to readFileForPanel. */
type FileWindowResult = ViewerOpenPreview & { ok?: boolean; error?: string; content?: string; code?: string };

/** The members of window.api this window calls. */
interface FileWindowApi {
  saveFileForPanel(path: string, content: string, options?: { create?: boolean; expectedVersion?: string }): Promise<{ ok?: boolean; error?: string; code?: string; version?: string } | null | undefined>;
  openFileWindow(filePath: string): Promise<unknown>;
  readFileForPanel(filePath: string): Promise<FileWindowResult | null | undefined>;
  getDraft?(filePath: string): { base?: string } | null | undefined;
}

/** window.api as this window reads it (the overload says so). */
function api(): FileWindowApi;
function api(): object {
  return window.api;
}

/** The page: where the editor goes, and the window's pin, which closes the toolbar's row of buttons. */
interface FileWindowPage {
  host: HTMLElement;
  pin: HTMLElement | null;
}

function placePin({ pin }: FileWindowPage, controls: Element | null): void {
  if (pin) controls?.appendChild(pin);
}

export async function startFileWindow(): Promise<void> {
  const query = new URLSearchParams(location.search);
  const page: FileWindowPage = { host: present(document.getElementById('file-window'), '#file-window'), pin: document.getElementById('tool-window-pin') };
  const untitled = query.get('untitled');
  if (!untitled) {
    await showFile(page, query.get('file') || '');
    return;
  }
  document.title = untitled;
  placePin(
    page,
    startUntitledWindow(page.host, untitled, (filePath, at) => {
      // The window's page is the file's from now on, a reload included.
      history.replaceState(null, '', `?${new URLSearchParams({ file: filePath })}`);
      void showFile(page, filePath, at);
    }),
  );
}

/** A file of the window: its editor, the element it is in, and its name. */
interface ShownFile {
  panel: ViewerPanel;
  host: HTMLElement;
  name: string;
  filePath: string;
}

/** Says under the toolbar why the file is not in the editor. */
function showMessage({ panel, host, name, filePath }: ShownFile, text: string): void {
  panel.toolbar.setTitle(name);
  panel.toolbar.setPath(filePath);
  // The React root's own element, never in the page: the message is portalled into the host.
  const root = host.ownerDocument.createElement('div');
  mountIsland(root, createPortal(<FileWindowMessage text={text} />, host), { sync: true });
}

/** The file as main read it, or why it cannot be opened. */
function showResult(shown: ShownFile, result: FileWindowResult | null | undefined, at: TextPlace | undefined): void {
  if (!result?.ok) {
    showMessage(shown, result?.error || 'Unable to open the file.');
    return;
  }
  shown.panel.open(shown.name, shown.filePath, result.content || '', { ...result, ...at });
  if (at) shown.panel.editorView?.focus();
}

const fileNameOf = (filePath: string): string => filePath.split(/[\\/]/).pop() || 'File';

/** The editor of `filePath` in the window. `at`: it was being written here; it stays in the editor, the cursor there. */
async function showFile(page: FileWindowPage, filePath: string, at?: TextPlace): Promise<void> {
  const { host } = page;
  const name = fileNameOf(filePath);
  document.title = name;

  const panel = new ViewerPanel(host, {
    copyPath: true,
    copyContent: true,
    language: 'auto',
    // Without a key the choice of preview is this window's alone.
    ...(at ? {} : { storageKey: 'markdownPreviewMode', previewByDefault: true }),
    onSave: (path, content, options) => api().saveFileForPanel(path, content, options),
    // This window stays its file's: a linked file opens in a window of its own.
    openLinked: async (filePath) => {
      await api().openFileWindow(filePath);
    },
  });
  placePin(page, panel.toolbar.el.querySelector('.viewer-toolbar-controls') || panel.toolbar.el);
  const shown: ShownFile = { panel, host, name, filePath };

  let result: FileWindowResult | null | undefined;
  try {
    result = await api().readFileForPanel(filePath);
  } catch (err) {
    result = { ok: false, error: messageOf(err) };
  }
  // Unsaved text of a file that is gone is still shown, to be saved again.
  const draft = result?.ok ? null : api().getDraft?.(filePath);
  if (draft) {
    panel.open(name, filePath, draft.base, { missing: true });
    return;
  }
  if (await openUnsupportedFile(result, filePath)) {
    showMessage(shown, 'This file has no preview here: it opened in its default application.');
    return;
  }
  showResult(shown, result, at);
}

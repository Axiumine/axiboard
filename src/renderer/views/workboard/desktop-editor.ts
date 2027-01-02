// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// desktop-editor.ts — the editor of a board's file on the computer: ViewerPanel, the one of Files and of the note pad, which
// saves by itself through the board's own channel. What is typed is saved before the editor goes.
import { ViewerPanel } from '../viewer/viewer-panel';
import type { EditorOptions, MountedEditor } from './host';

const AUTOSAVE_MS = 1000;

function panelIn(host: HTMLElement, { save, onClose, onPopOut }: EditorOptions): ViewerPanel {
  return new ViewerPanel(host, {
    copyPath: true,
    copyContent: true,
    language: 'auto',
    storageKey: 'workboardEditorPreview',
    keepDraftUntilTyped: true,
    onClose,
    onPopOut,
    // This editor stays its file's: a linked one opens in a window of its own.
    openLinked: async (filePath) => {
      await window.api.openFileWindow(filePath);
    },
    ...(save && { autosaveMs: AUTOSAVE_MS, onSave: (_path: string, content: string, options?: { expectedVersion?: string }) => save(content, options?.expectedVersion) }),
  });
}

async function show(panel: ViewerPanel, host: HTMLElement, path: string | null): Promise<void> {
  if (path === null) {
    host.textContent = 'This file is not there.';
    return;
  }
  const result = await window.api.readFileForPanel(path);
  if (!result?.ok) {
    host.textContent = result?.error ?? 'This file cannot be read.';
    return;
  }
  panel.open(path.split(/[\\/]/).pop() ?? path, path, typeof result.content === 'string' ? result.content : '', result);
  if (!panel.previewMode) panel.editorView?.focus();
}

export function mountEditor(container: HTMLElement, pathOf: () => Promise<string | null>, options: EditorOptions): MountedEditor {
  // A node of its own: the editor builds in it, and it goes with the editor.
  const host = container.appendChild(document.createElement('div'));
  host.className = 'wb-editor-host';
  const panel = panelIn(host, options);
  const leaving = (): void => void panel.flush();
  window.addEventListener('beforeunload', leaving);
  let isClosed = false;
  const opened = pathOf().then((path) => (isClosed ? undefined : show(panel, host, path)));
  return {
    close: async () => {
      if (isClosed) return;
      isClosed = true;
      window.removeEventListener('beforeunload', leaving);
      host.hidden = true;
      await opened;
      await panel.flush();
      panel.dispose();
      host.remove();
    },
  };
}

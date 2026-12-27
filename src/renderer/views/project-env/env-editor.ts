// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Preload tab's editor and what is read and written for it. One ViewerPanel (viewer-panel.js, the CodeMirror
// editor) serves the tab: it is wrapped, never re-created, and its DOM moves between renders, so an unsaved edit
// survives a re-render.
import { messageIn } from '../../../common/unknown-values';
import { readSourcesAgain } from '../overview/use-sources';
import { saveRefused, saveWritten } from '../viewer/save-answer';
import { envMemory, envTabState } from './env-store';
import type { EnvEditor, Project, TabState } from './env-store';
import type { envTabPage } from './EnvTab';

/** What the tab reads from the rest of the page (EnvTab.tsx envTabPage). */
export type EnvPage = typeof envTabPage;

export function showEnvError(page: EnvPage, projectId: string | null, message: string): void {
  const project = projectId ? page.findTreeProject(projectId) : null;
  if (!project) return;
  envTabState(project).error = message;
  envMemory.repaint?.();
}

/** The sessions to restart are others now, and so are the folders that have a file: here and in the Overview. */
function localShChanged(projectId: string): void {
  void readSourcesAgain(projectId, ['restart', 'env']);
}

/** The answer to a change of a folder's file, which is told to those who show it. */
export async function told<Answer>(projectId: string, change: Promise<Answer>): Promise<Answer> {
  const answer = await change;
  localShChanged(projectId);
  return answer;
}

export function ensureEnvEditor(page: EnvPage): EnvEditor {
  if (envMemory.editor) return envMemory.editor;
  const host = document.createElement('div');
  host.className = 'ws-editor-panel';
  const ViewerPanel = page.ViewerPanel();
  const panel = new ViewerPanel(host, {
    copyPath: true,
    copyContent: true,
    language: 'auto',
    onSave: async (filePath: string, content: string, options: unknown) => {
      const result = await window.api.saveFileForPanel(filePath, content, options);
      if (!result || result.error || result.ok === false) return saveRefused(result, (message) => showEnvError(page, envMemory.editor?.projectId ?? null, message), 'Could not save the file.');
      if (envMemory.editor?.projectId) localShChanged(envMemory.editor.projectId);
      return saveWritten(result);
    },
  });
  envMemory.editor = { host, panel, projectId: null, dir: null };
  return envMemory.editor;
}

export async function loadEnvFiles(project: Project): Promise<TabState> {
  const state = envTabState(project);
  let result: Awaited<ReturnType<typeof window.api.projectEnvFiles>> | { ok?: false; error: string | undefined };
  try {
    result = await window.api.projectEnvFiles(project.id);
  } catch (err) {
    result = { error: messageIn(err) };
  }
  if (result?.ok) {
    state.entries = result.entries || [];
    state.error = null;
  } else {
    state.error = result?.error || 'Could not read the preload files.';
  }
  return state;
}

/** The line in place of the editor. */
export function editorNote(text: string): HTMLDivElement {
  const note = document.createElement('div');
  note.className = 'ws-editor-empty';
  note.textContent = text;
  return note;
}

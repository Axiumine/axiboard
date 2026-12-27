// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Where the editors remember what they have open, and the files that have a tab in one of them. The page's side of it
// (page.ts) is handed in by files-view.tsx.
import type { OpenEditorFile } from './open-files';

/** What this reads of the page: its projects, the sessions this window has loaded, the tabs the editors remember. */
interface EditorPages {
  projects(): readonly { id: string | number }[];
  sessionIds(): string[];
  filePanelIds(): string[];
  projectEditorStorageKey(projectId: string | number, inWindow: boolean): string;
  fileTabsKey(sessionId: string): string;
  storedEditorTabs(key: string): readonly { path: string; data?: { projectId?: string | number | null } | null }[];
}

interface EditorSource {
  key: string;
  projectId: string | number | null;
}

/** Where the editors remember what they have open: the projects', the sessions', the Files tab's (`filesKey`). */
export function editorSources(page: EditorPages, filesKey: string): EditorSource[] {
  const sources: EditorSource[] = [];
  for (const project of page.projects()) {
    for (const projectWindow of [false, true]) {
      sources.push({ key: page.projectEditorStorageKey(project.id, projectWindow), projectId: project.id });
    }
  }
  // The sessions loaded in this window: those of earlier days keep their tabs unseen.
  for (const sessionId of new Set([...page.sessionIds(), ...page.filePanelIds()])) {
    sources.push({ key: page.fileTabsKey(sessionId), projectId: null });
  }
  sources.push({ key: filesKey, projectId: null });
  return sources;
}

/** Every file with a tab somewhere, once, with the project whose Files tab holds it. */
export function editorFiles(page: EditorPages, sources: readonly EditorSource[]): OpenEditorFile[] {
  const byPath = new Map<string, OpenEditorFile>();
  for (const { key, projectId } of sources) {
    for (const { path, data } of page.storedEditorTabs(key)) {
      if (!byPath.has(path)) byPath.set(path, { filePath: path, projectId: data?.projectId ?? projectId });
    }
  }
  return [...byPath.values()];
}

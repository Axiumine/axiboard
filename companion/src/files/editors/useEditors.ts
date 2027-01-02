// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { router } from 'expo-router';
import { useCallback, useMemo } from 'react';

import { useProjectUi, useProjectUiStore } from '@/projects/ui-store';
import { loadPrefs, savePrefs } from '@/store/prefs';

import { openTab, readEditors, type Editors, type OpenTab } from './model';

/** The tabs of each project, kept for the next run as the desktop keeps its own. */
const PREF = 'editorTabs';
/** The projects looked at last whose tabs are kept. */
const MOST_PROJECTS = 30;

type Saved = Record<string, unknown>;
const savedTabs = (): Saved => {
  const saved = loadPrefs()[PREF];
  return saved && typeof saved === 'object' ? (saved as Saved) : {};
};

function keep(projectId: string, editors: Editors): void {
  const { [projectId]: _before, ...others } = savedTabs();
  savePrefs({ [PREF]: Object.fromEntries([[projectId, editors], ...Object.entries(others)].slice(0, MOST_PROJECTS)) });
}

const editorsOf = (projectId: string, roots: readonly string[]): Editors => useProjectUiStore.getState().get(projectId).files?.editors ?? readEditors(savedTabs()[projectId], roots);

/** Changes the files open in a project from what they are now: two changes one after the other are both made. */
function changeEditors(projectId: string, roots: readonly string[], change: (now: Editors) => Editors): void {
  const { get, patch } = useProjectUiStore.getState();
  const now = editorsOf(projectId, roots);
  const next = change(now);
  if (next === now) return;
  patch(projectId, { files: { ...get(projectId).files, editors: next } });
  keep(projectId, next);
}

/** The files open in a project's Files tab, and the change of them. */
export function useEditors(projectId: string, roots: readonly string[]): [Editors, (change: (now: Editors) => Editors) => void] {
  const [inMemory] = useProjectUi(projectId, (ui) => ui.files?.editors);
  const key = roots.join('\n');
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the folders by what they are, not by the list that names them
  const saved = useMemo(() => readEditors(savedTabs()[projectId], roots), [projectId, key]);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- as above
  const change = useCallback((next: (now: Editors) => Editors) => changeEditors(projectId, roots, next), [projectId, key]);
  return [inMemory ?? saved, change];
}

/** Opens a file in the Files tab of its project, beside the tree: what shows that tab finds it there. */
export function openInFiles(projectId: string, tab: OpenTab, roots: readonly string[]): void {
  changeEditors(projectId, roots, (now) => openTab(now, tab));
  const { get, patch } = useProjectUiStore.getState();
  patch(projectId, { files: { ...get(projectId).files, root: tab.root } });
}

/** Shows a file of a project: in its Files tab where the tree and the files are side by side (`isWide`), else on a page of its own. */
export function showFile(projectId: string, tab: OpenTab, { isWide, roots }: { isWide: boolean; roots: readonly string[] }): void {
  if (!isWide) {
    router.replace({ pathname: '/file', params: { root: tab.root, path: tab.path, ...(tab.line ? { line: String(tab.line) } : {}) } });
    return;
  }
  openInFiles(projectId, tab, roots);
  useProjectUiStore.getState().patch(projectId, { tab: 'files' });
  router.dismissTo({ pathname: '/project/[id]', params: { id: projectId } });
}

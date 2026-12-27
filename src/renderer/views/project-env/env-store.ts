// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Preload tab (EnvTab.tsx) keeps outside React: each project's state, the one editor that serves the tab, and
// the tab on screen that redraws when a state changes.
import type { EnvFileAnswer } from '../../../common/ipc/p3-answers';
import type { FilesProject } from '../files-common/paths';
import type { ViewerPanelOptions } from '../viewer/viewer-panel';
import { takeWantedEnvFolder } from './wanted-folder';

export type Project = FilesProject & { name: string };
export type Root = { path: string; label: string; kind: string };
export type Entry = Root & EnvFileAnswer;
export type TabState = { selected: string | null; entries: EnvFileAnswer[] | null; error: string | null };

type Panel = { filePath?: string | null; open(title: string, filePath: string | undefined, content: string, result: object): void; confirmLeave(): Promise<boolean> };
export type PanelClass = new (host: HTMLElement, options: ViewerPanelOptions) => Panel;
export type EnvEditor = { host: HTMLElement; panel: Panel; projectId: string | null; dir: string | null };

/** The editor once made; the redraw of the tab on screen; a number bumped where the legacy tab drew its list anew (paintEnvList): its rows are new elements then. */
export const envMemory: { editor: EnvEditor | null; repaint: (() => void) | null; listSeq: number } = { editor: null, repaint: null, listSeq: 0 };
const envTabs = new Map<string, TabState>();

export const paintList = (): void => {
  envMemory.listSeq++;
  envMemory.repaint?.();
};

/** Forgets the tabs' state and the editor (a new page, or a test). */
export function resetEnvTabs(): void {
  envMemory.editor = null;
  envTabs.clear();
  envMemory.listSeq = 0;
}

export function envTabState(project: Project): TabState {
  let state = envTabs.get(project.id);
  if (!state) {
    state = { selected: project.root, entries: null, error: null };
    envTabs.set(project.id, state);
  }
  return state;
}

/** The folders that main knows a file of, in `roots`' order and with their labels. */
export function knownEntries(roots: readonly Root[] | undefined, state: Pick<TabState, 'entries'>): Entry[] {
  const known = new Map((state.entries || []).map((entry) => [entry.path, entry]));
  return (roots ?? []).map((root) => ({ ...root, ...(known.get(root.path) || {}), label: root.label })).filter((entry) => known.has(entry.path));
}

/** The folder that is picked, which has a file; the first that has one in the place of one without. */
export function pickedEntry(state: TabState, entries: readonly Entry[]): Entry | undefined {
  if (!entries.some((entry) => entry.path === state.selected && entry.exists)) state.selected = entries.find((entry) => entry.exists)?.path || null;
  return entries.find((entry) => entry.path === state.selected);
}

/** The folder another part of the page asked for, when it has a file. */
export function wantedEntry(project: Project, entries: readonly Entry[]): Entry | undefined {
  const wanted = takeWantedEnvFolder(project.id);
  return entries.find((entry) => entry.path === wanted && entry.exists);
}

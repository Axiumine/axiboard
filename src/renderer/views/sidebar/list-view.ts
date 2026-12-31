// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How the one list of projects and sessions is shown (shared/src/one-list.ts): by project or all the sessions, with or
// without the projects that have none, and whether the filters of the sessions are open. Kept across restarts.
import { listChoice, type ListChoice, type ListView } from '../../../../shared/src/one-list';
import { projectWindow, sessionWindow } from '../../app/shell/window-mode';
import { ObservableValue } from '../../state/observable';

const KEY = 'sidebar.list';

export type ListState = ListChoice & { filtersOpen: boolean };

function saved(): ListState {
  let value: unknown = null;
  try {
    value = JSON.parse(localStorage.getItem(KEY) ?? 'null');
  } catch {
    // Storage that refuses, or words that are no choice: the list as it is at first.
  }
  const filtersOpen = typeof value === 'object' && value !== null && 'filtersOpen' in value && value.filtersOpen === true;
  return { ...listChoice(value), filtersOpen };
}

export const listState = new ObservableValue<ListState>(saved());

/** How many projects have no session, as the list last counted them. */
export const emptyProjects = new ObservableValue(0);

export function setListState(patch: Partial<ListState>): void {
  listState.set({ ...listState.get(), ...patch });
  try {
    localStorage.setItem(KEY, JSON.stringify(listState.get()));
  } catch {
    // Storage that refuses: the choice holds until the window closes.
  }
}

/** The view on screen. A project's or a session's window has its list by project only. */
export const shownView = (): ListView => (projectWindow() || sessionWindow() ? 'projects' : listState.get().view);

// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// renderProjects and renderFlatSessions of the Sessions tab (legacy sidebar.js): work the list out
// (model.ts), draw it as one live React root on #sidebar-content, then do what the legacy commit did:
// remember the order for the next render and the sessions a search showed, open the slug group that
// holds the active session, and give the terminal back the focus.
import { createElement } from 'react';
import { mountIsland } from '../../../app/mount';
import type { OrderEntry, SidebarFolder, SidebarSession } from '../types';
import { env } from './env';
import { withLater } from './later';
import type { ShownModel } from './later';
import { flatModel, projectsModel, rowsOf } from './model';
import type { ItemData, SessionRowData } from './model';
import { SessionsTree } from './SessionsTree';
import { SidebarUi } from './ui-state';
import { htmlElement } from '../../../ui/html-element';

/** The state the tree keeps beside the model. */
export let sidebarUi = new SidebarUi();

/** A new, empty state (a test's page starts from nothing). */
export function resetSidebarUi(): void {
  sidebarUi = new SidebarUi();
}

/** The number of the last render of the list. */
let generation = 0;

/** The sessions the last render showed for a search, folders and worktrees alike: what the search bar counts and what its Stop ends. */
let searchShown: SidebarSession[] = [];
export const getSidebarSearchShown = (): SidebarSession[] => searchShown;
export const setSidebarSearchShown = (value: SidebarSession[]): void => {
  searchShown = value;
};

/** Every item of the lists on screen, in order. */
function itemsOf(model: ShownModel): ItemData[] {
  const out: ItemData[] = [];
  for (const folder of model.folders || []) {
    out.push(...folder.list.visible, ...folder.list.older);
    for (const wt of folder.worktrees) out.push(...wt.list.visible, ...wt.list.older);
  }
  for (const list of [model.flat, model.later]) if (list) out.push(...list.visible, ...list.older);
  return out;
}

/** Every session row on screen, in order. */
function rowsOfModel(model: ShownModel): SessionRowData[] {
  return itemsOf(model).flatMap(rowsOf);
}

export function renderProjects(projects: SidebarFolder[], resort?: boolean): void {
  if (!env.sessionListPrefs.groupByFolders) return renderFlatSessions(projects, resort);
  commitSidebar(withLater(projects, resort, projectsModel));
}

/** "Group by folders" off: one list of every folder's sessions, worktrees included, each row naming its folder. */
export function renderFlatSessions(projects: SidebarFolder[], resort?: boolean): void {
  commitSidebar(withLater(projects, resort, flatModel));
}

/** Put a model on screen, and remember what it showed: the order for the next render, and the sessions a search found. */
function commitSidebar(model: ShownModel): void {
  const rows = rowsOfModel(model);
  // Re-apply active state
  const activeId = env.activeSessionId;
  if (activeId) {
    const activeRow = rows.find((row) => row.sessionId === activeId);
    if (activeRow) activeRow.active = true;
  }
  const bound = new Map<string, SidebarSession | undefined>();
  for (const row of rows) bound.set(row.sessionId, env.sessionMap.get(row.sessionId));

  const container = env.sidebarContent;
  const ui = sidebarUi;
  ui.sync(model);
  mountIsland(container, createElement(SessionsTree, { model, ui, bound, generation: ++generation }), { sync: true });

  // Save the full sorted order (project order + item order) as source of truth
  env.sortedOrder = model.sortedOrder as OrderEntry[];
  searchShown = env.searchMatchIds !== null ? model.shown : [];

  // Auto-expand slug group if it contains the active session
  if (activeId) {
    const holder = itemsOf(model).find((item) => item.kind === 'slug' && item.ordered.some((row) => row.sessionId === activeId));
    if (holder && ui.isCollapsed(holder.id)) {
      ui.setCollapsed(holder.id, false, true);
      env.saveExpandedSlugs();
    }
  }

  // Restore terminal focus after the list was drawn, but not if the user is interacting with an input/textarea (search box, rename input, dialogs, etc.)
  const ae = htmlElement(container.ownerDocument.activeElement);
  const isUserTyping = ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA' || ae.isContentEditable || ae.closest('.modal-overlay'));
  if (activeId && env.openSessions.has(activeId) && !isUserTyping) {
    env.openSessions.get(activeId)?.terminal.focus();
  }
}

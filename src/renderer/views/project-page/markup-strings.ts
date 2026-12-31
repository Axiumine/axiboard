// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page's pieces that other scripts ask for as markup (legacy folderChipLabelHtml,
// folderChipHtml, tabWithWindow, projectWindowHeaderHtml): strings, byte for byte what projects-view.js
// returned. The page itself draws the same pieces with React (FolderChip, TabGroup,
// ProjectWindowHeader); these are for the callers that put a string somewhere, and are kept in
// step with them.
import { ICONS, PICONS } from '../../ui/icons';
import { escapeAttr, escapeHtml } from '../../ui/utils';
import { pathBasename } from '../projects/helpers';
import { folderBranch } from './folder-git';
import { PROJECT_WINDOW_TAB_LABELS, PROJECT_WINDOW_TAB_ORDER } from './project-window';
import { maybe, call } from './shell-page';
import type { ShellFolder, ShellProject } from './shell-state';
import { windowHeaderModel } from './ProjectWindowHeader';

/** The header chip's label: the folder's name, then its branch in bold. */
export function folderChipLabelHtml(project: ShellProject, folder: ShellFolder): string {
  const branch = folderBranch(project, folder);
  const name = `<span class="ws-chip-name">${escapeHtml(pathBasename(folder.path))}</span>`;
  return branch ? `${name}<span class="ws-chip-sep"> · </span><b class="ws-chip-branch">${escapeHtml(branch)}</b>` : name;
}

export function folderChipHtml(project: ShellProject, folder: ShellFolder): string {
  const isWorktree = folder.mode === 'worktree';
  const icon = isWorktree ? PICONS.branch(12) : PICONS.folder(12);
  const detach = `Detach ${pathBasename(folder.path)}`;
  return (
    `<span class="ws-chip ws-chip--folder mono ${isWorktree ? 'ws-chip--worktree' : ''}" data-path="${escapeAttr(folder.path)}" title="${escapeAttr(folder.path)}">${icon}<span class="ws-chip-label">${folderChipLabelHtml(project, folder)}</span>` +
    (maybe.repoWebLinkHtml ? maybe.repoWebLinkHtml(folder.path) : '') +
    `<button type="button" class="ws-chip-x" title="Detach from the project" aria-label="${escapeAttr(detach)}">${PICONS.x(10)}</button></span>`
  );
}

/** A tab of the strip with the button beside it that opens the tab in a window of its own. */
export function tabWithWindow(tab: string, tabButton: string): string {
  const label = PROJECT_WINDOW_TAB_LABELS[tab];
  return `<span class="ws-tab-group">${tabButton}<button type="button" class="ws-tab-window" data-window-tab="${tab}" title="Open ${label} in a window of its own" aria-label="Open ${label} in a window of its own">${ICONS.popOut(12)}</button></span>`;
}

/** The header of a project window: the project, the tab it shows and the pin. */
export function projectWindowHeaderHtml(project: ShellProject, tabName: string): string {
  const { label, tabs, state } = windowHeaderModel(project, tabName);
  const tabStrip = tabs
    ? `
        <nav class="ws-window-tabs" aria-label="Tabs of ${escapeAttr(project.name)}">
          ${PROJECT_WINDOW_TAB_ORDER.map((tab) => `<button type="button" class="ws-window-tab-btn${tab === tabName ? ' active' : ''}" data-window-tab="${tab}"${tab === tabName ? ' aria-current="page"' : ''}>${escapeHtml(PROJECT_WINDOW_TAB_LABELS[tab])}</button>`).join('')}
        </nav>`
    : '';
  return `
    <div class="ws-header ws-header--window">
      <div class="ws-title-row">
        ${call.markHtml(project, 26)}
        <div class="ws-title-line">
          <span class="ws-title" title="${escapeAttr(project.name)}">${escapeHtml(project.name)}</span>
          ${tabs ? '' : `<span class="ws-window-tab">${escapeHtml(label)}</span>`}
          <span class="ws-title-status">${state ? call.stateDot(state, 'proj-dot--lg') : ''}</span>
        </div>${tabStrip}
        <span class="ws-flex"></span>
        <button type="button" id="tool-window-pin" class="tool-window-btn" aria-pressed="false"></button>
      </div>
    </div>`;
}

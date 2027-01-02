// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// desktop-host.ts — the host of the board on the computer: the channels of the Workboard (src/common/ipc/workboard-api.d.ts).
import type { WorkboardApi } from '../../../common/ipc/workboard-api';
import { commandOf } from '../../app/shortcuts/bindings';
import type { OpenTarget, WorkboardHost } from './host';

const api = (): WorkboardApi => window.api;

/** The path of a file of a board: from the folder it names, or from the project's own. */
async function pathOf(projectId: string, { path, root }: OpenTarget): Promise<string | null> {
  const folder = root ?? (await window.api.getProjectTree())?.projects.find((project) => project.id === projectId)?.root;
  return folder ? `${folder}/${path}` : null;
}

function save(name: string, content: Blob): void {
  const url = URL.createObjectURL(content);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export const desktopHost: WorkboardHost = {
  boards: (projectId) => api().getWorkboards(projectId),
  manage: (projectId, request) => api().manageWorkboards(projectId, request),
  read: (projectId, boardId, since) => api().getWorkboard(projectId, boardId, since),
  change: (projectId, boardId, ops) => api().changeWorkboard(projectId, boardId, ops),
  history: (projectId, boardId) => api().getWorkboardHistory(projectId, boardId),
  revert: (projectId, changeId) => api().revertWorkboardChange(projectId, changeId),
  widget: (projectId, request) => api().workboardWidget(projectId, request),
  addAsset: (projectId, name, bytes) => api().addWorkboardAsset(projectId, name, bytes),
  readAsset: (projectId, path) => api().readWorkboardAsset(projectId, path),
  subscribe: (listener) => api().onWorkboardChanged(listener),
  open: (projectId, target) => {
    void pathOf(projectId, target).then((path) => (path ? window.api.openFileWindow(path) : null));
  },
  copyText: (text) => void window.api.writeClipboard(text),
  saveFile: save,
  isAppShortcut: (event) => commandOf(event) !== null,
};

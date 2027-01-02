// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// desktop-host.ts — the host of the board on the computer: the channels of the Workboard (src/common/ipc/workboard-api.d.ts).
import type { WorkboardApi } from '../../../common/ipc/workboard-api';
import { commandOf } from '../../app/shortcuts/bindings';
import { alertOnTarget } from '../../ui/overlay-target';
import { followLink, type LinkDeps } from '../viewer/follow-link';
import { resolveImageHref } from '../viewer/markdown-images';
import { mountEditor } from './desktop-editor';
import type { Draft, OpenTarget, WorkboardHost } from './host';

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

/** The same path as main names a file it watches. */
function watchFile(projectId: string, target: OpenTarget, changed: () => void): () => void {
  let isStopped = false;
  const stops: (() => void)[] = [];
  void pathOf(projectId, target).then((path) => {
    if (!path || isStopped) return;
    const heard = (other: unknown): void => {
      if (other === path) changed();
    };
    void window.api.watchFile(path);
    stops.push(
      window.api.onFileChanged(heard),
      window.api.onDraftChanged((draft) => heard((draft as { filePath?: unknown } | null)?.filePath)),
      () => void window.api.unwatchFile(path),
    );
  });
  return () => {
    isStopped = true;
    for (const stop of stops) stop();
  };
}

async function mediaOf(projectId: string, target: OpenTarget): Promise<(href: string) => string> {
  const path = await pathOf(projectId, target);
  return (href) => (path ? resolveImageHref(href, path) : href);
}

async function linkFrom(projectId: string, target: OpenTarget, href: string): Promise<void> {
  const from = await pathOf(projectId, target);
  if (!from) return;
  await followLink(href, from, {
    api: window.api as LinkDeps['api'],
    anchor: () => {},
    open: (found) => window.api.openFileWindow(found.filePath),
    missing: (path) => alertOnTarget(`${path} was not found`),
  });
}

async function draftOf(projectId: string, target: OpenTarget): Promise<Draft | null> {
  const path = await pathOf(projectId, target);
  const draft = path ? (window.api.getDraft(path) as { content?: unknown; base?: unknown } | null | undefined) : null;
  if (!path || typeof draft?.content !== 'string') return null;
  return {
    content: draft.content,
    write: (content) => {
      window.api.setDraft(path, { content, base: draft.base ?? null });
    },
  };
}

export const desktopHost: WorkboardHost = {
  watch: watchFile,
  media: mediaOf,
  followLink: linkFrom,
  draft: draftOf,
  edit: (container, projectId, target, options) => mountEditor(container, () => pathOf(projectId, target), options),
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

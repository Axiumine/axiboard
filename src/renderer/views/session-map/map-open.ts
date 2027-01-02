// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The three ways to open what a card of the session map stands for: in the project's own window, beside the map, and where
// it is in the app, which leaves the map. Beside the map and where it is are the same page: only the map stays or goes.
import type { MapNode } from '../../../../shared/src/session-map/types';
import { app, sessionMap } from '../../app/shell/state';
import { openAgentPage } from '../agent-profiles/agents-page';
import { filesRootFor, relativeIn } from '../files-common/paths';
import { revealInProjectTree } from '../project-files/files-reveal';
import { isMapOwnWindow, showProjectHere } from '../project-page/project-window';
import { projectHelpers } from '../projects/helpers-island';
import type { PProject } from '../projects/types';
import { showSessionChanges } from '../session-changes/SessionChangesDialog';
import { selectSession } from '../stopped-session/stopped-session';
import { closeSessionMap, mapPlace, setMapPlace } from './map-place';

/** What a card opens, in words that go from one window to another. */
export type MapTarget = { kind: 'session'; id: string } | { kind: 'file'; sessionId: string; path: string } | { kind: 'page'; url: string } | { kind: 'agent'; id: string | null } | { kind: 'changes'; sessionId: string; title: string };

export function targetOf(node: MapNode): MapTarget {
  if (node.kind === 'session') return { kind: 'session', id: node.id };
  if (node.kind === 'question') return { kind: 'agent', id: node.question.agent.id };
  const { kind, place } = node.thing;
  if (kind === 'page') return { kind: 'page', url: place };
  return kind === 'more' ? { kind: 'changes', sessionId: node.owner.id, title: node.owner.title } : { kind: 'file', sessionId: node.owner.id, path: place };
}

export function projectOfSession(sessionId: string): PProject | null {
  return projectHelpers().projectForSession(sessionMap().get(sessionId))?.project ?? null;
}

/** Where a file is: in a folder of its session's project, else of another one; null out of them all. */
export function folderOfFile(sessionId: string, path: string): { project: PProject; root: string } | null {
  for (const project of [projectOfSession(sessionId), ...app.cachedProjectTreeAll.projects]) {
    const root = project && filesRootFor(project, path);
    if (root) return { project, root };
  }
  return null;
}

/** A file in the tree and the editor of its project; one that is in no project in a window of its own. */
async function showFile(sessionId: string, path: string): Promise<void> {
  const folder = folderOfFile(sessionId, path);
  if (!folder) {
    await window.api.openFileWindow(path);
    return;
  }
  const { project, root } = folder;
  await showProjectHere(project, 'files');
  await revealInProjectTree(project, root, relativeIn(root, path));
}

function showSession(id: string): void {
  const project = projectOfSession(id);
  const session = sessionMap().get(id);
  // The map's own window has no terminals: it shows the conversation.
  if (isMapOwnWindow() && project) void showProjectHere(project, 'sessions', id);
  else if (session) void selectSession(session);
}

/** Shows it in this window's page, whether the map is over it, beside it or closed. */
export function showTarget(target: MapTarget): void {
  if (target.kind === 'session') showSession(target.id);
  else if (target.kind === 'file') void showFile(target.sessionId, target.path);
  else if (target.kind === 'agent') openAgentPage(target.id);
  else if (target.kind === 'changes') showSessionChanges(target.sessionId, target.title);
  else void window.api.openExternal(target.url);
}

/** Whether the page beside the map can show it: the changes are a dialog, a file of no project has a window, and the agents' page is in the main one. */
export function opensBeside(target: MapTarget): boolean {
  if (target.kind === 'file') return folderOfFile(target.sessionId, target.path) !== null;
  return target.kind !== 'changes' && !(target.kind === 'agent' && isMapOwnWindow());
}

export function openBeside(node: MapNode): void {
  const target = targetOf(node);
  if (!opensBeside(target)) {
    showTarget(target);
    return;
  }
  const page = target.kind === 'page' ? target.url : null;
  setMapPlace({ isBeside: true, chosen: node.id, page });
  if (!page) showTarget(target);
}

/** The card chosen while a page is beside the map opens there. */
export function followBeside(node: MapNode): void {
  if (mapPlace.get().isBeside && opensBeside(targetOf(node))) openBeside(node);
}

export const closeBeside = (): void => setMapPlace({ isBeside: false, page: null });

/** Where it is in the app. From the map's own window the main one shows it, and the map stays. */
export function goTo(node: MapNode): void {
  const target = targetOf(node);
  if (isMapOwnWindow() && target.kind !== 'page') {
    void window.api.runInMainWindow('goToMapTarget', [target]);
    return;
  }
  if (target.kind !== 'page' && target.kind !== 'changes') closeSessionMap();
  showTarget(target);
}

/** In the main window, what the map's own window asked for. */
export function goToMapTarget(target: MapTarget): void {
  closeSessionMap();
  showTarget(target);
}

function openFileInWindow(sessionId: string, path: string): void {
  const folder = folderOfFile(sessionId, path);
  if (folder) void window.api.openProjectWindow(folder.project.id, 'files', { file: path });
  else void window.api.openFileWindow(path);
}

/** The whole project in a window of its own, already there. Of a question, the session that asked; a page has a window with its address. */
export function openInWindow(node: MapNode): void {
  const target = targetOf(node);
  const project = projectOfSession(node.owner.id);
  if (target.kind === 'page') void window.api.openWebWindow(target.url, node.owner.title);
  else if (target.kind === 'file') openFileInWindow(target.sessionId, target.path);
  else if (project) void window.api.openProjectWindow(project.id, 'sessions', { session: node.owner.id });
  else void window.api.openSessionWindow(node.owner.id);
}

// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the handlers of the widgets' actions share (actions.ts runs them).
import type { SourceName } from '../../../../shared/src/overview/sources';
import type { Action, ProjectTabKey } from '../../../../shared/src/overview/types';
import { fieldsOf } from '../../../common/unknown-values';
import { own as page } from '../project-page/shell-calls';
import { projectWindow } from '../project-page/project-window';
import { call, maybe } from '../project-page/shell-page';
import { projectViewerEl, ui, type ShellProject } from '../project-page/shell-state';
import { isComposed } from './edit/open-edits';

/** An action on its way. */
export interface Run {
  project: ShellProject;
  action: Action;
  /** What was pressed: a menu opens beside it. */
  anchor: HTMLElement;
  /** The sources of the widget it comes from. */
  sources: readonly SourceName[];
  /** Whether the user is still where they pressed. */
  isHere: () => boolean;
}

/** A handler throws what the user must read when it could not do it. */
export type Handlers = { readonly [O in Action['op']]: (action: Extract<Action, { op: O }>, run: Run) => unknown };

/** What the action is about is not there any more: the row is old, so its sources are read again. */
export class Gone extends Error {
  override readonly name = 'Gone';
}

/** The user went elsewhere before the answer came: what they pressed ends there, without a word. */
export class Left extends Error {
  override readonly name = 'Left';
}

/** The page of a project the user has in front in this window, by its tab; empty with something else there, as a session is. */
function placeNow(): string {
  const here = projectWindow();
  const viewer = projectViewerEl();
  const project = call.selectedProject();
  if (!project || (!here && (ui().working || !viewer || viewer.style.display === 'none'))) return '';
  // An Overview that is composed is not the one with the widgets.
  return [project.id, here ? here.tab : call.projectTab(project), isComposed(project.id)].join('\n');
}

/** Says, from now on, whether the user is still where they are now. */
export function hereNow(): Run['isHere'] {
  const at = placeNow();
  return () => placeNow() === at;
}

/** What `asked` answers, or why it failed, to a user who is still there: who left is not taken anywhere, and is told nothing. */
export async function whileHere<T>({ isHere }: Pick<Run, 'isHere'>, asked: Promise<T>): Promise<T> {
  await asked.catch(() => undefined);
  if (!isHere()) throw new Left();
  return asked;
}

/** The main window has the sessions: it comes forward, and does there what was asked of them (runSessionsAction in actions.ts). */
export async function askMainWindow({ project, action, sources }: Run): Promise<false> {
  if (!(await window.api.runInMainWindow('runSessionsAction', [project.id, action, sources]))) throw new Error('The main window is not open.');
  return false;
}

/** Throws why, when an answer of the main process says that it failed. */
export function done(answer: unknown, otherwise = 'It could not be done.'): void {
  const { error, ok } = fieldsOf(answer);
  if (typeof error === 'string' && error) throw new Error(error);
  if (error || ok === false) throw new Error(otherwise);
}

/** Throws when no session of the project is open: there is no Session tab without one, and the page would stay as it is, without a word. */
function needSession(project: Run['project']): void {
  if (!call.projectTabSession(project) && !maybe.projectHasOpenSessions?.(project)) throw new Error('No session of this project is open.');
}

/**
 * Opens a tab of the project; `prepare` says to it what to show, before it is drawn. In a tab's own window the window moves
 * to it, unless that tab has a window too: then the whole action is done there, where the tab is, and here it answers false.
 */
export async function showTab(run: Run, tab: ProjectTabKey, prepare?: () => void): Promise<boolean> {
  const { project, action, sources } = run;
  const here = projectWindow();
  if (here) {
    if (tab === 'session') return askMainWindow(run);
    if (await whileHere(run, window.api.askTabWindow(tab, action, sources))) return false;
    prepare?.();
    if (here.tab === tab) page.showProjectTab(project, tab);
    else await page.switchProjectWindowTab(project, tab);
    return true;
  }
  if (tab === 'session') needSession(project);
  prepare?.();
  page.showProjectTab(project, tab);
  return true;
}

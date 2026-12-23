// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the handlers of the widgets' actions share (actions.ts runs them).
import type { SourceName } from '../../../../shared/src/overview/sources';
import type { Action, ProjectTabKey } from '../../../../shared/src/overview/types';
import { fieldsOf } from '../../../common/unknown-values';
import { own as page } from '../project-page/shell-calls';
import { projectWindow } from '../project-page/project-window';
import { call, maybe } from '../project-page/shell-page';
import type { ShellProject } from '../project-page/shell-state';

/** An action on its way. */
export interface Run {
  project: ShellProject;
  action: Action;
  /** What was pressed: a menu opens beside it. */
  anchor: HTMLElement;
  /** The sources of the widget it comes from. */
  sources: readonly SourceName[];
}

/** A handler throws what the user must read when it could not do it. */
export type Handlers = { readonly [O in Action['op']]?: (action: Extract<Action, { op: O }>, run: Run) => unknown };

/** What the action is about is not there any more: the row is old, so its sources are read again. */
export class Gone extends Error {
  override readonly name = 'Gone';
}

/** Throws why, when an answer of the main process says that it failed. */
export function done(answer: unknown, otherwise = 'It could not be done.'): void {
  const { error, ok } = fieldsOf(answer);
  if (typeof error === 'string' && error) throw new Error(error);
  if (error || ok === false) throw new Error(otherwise);
}

/**
 * Opens a tab of the project; `prepare` says to it what to show, before it is drawn. In a tab's own window the window moves
 * to it, unless that tab has a window too: then the whole action is done there, where the tab is, and here it answers false.
 */
export async function showTab({ project, action, sources }: Run, tab: ProjectTabKey, prepare?: () => void): Promise<boolean> {
  const here = projectWindow();
  if (here) {
    if (tab === 'session') throw new Error('The sessions are in the main window.');
    if (await window.api.askTabWindow(tab, action, sources)) return false;
    prepare?.();
    if (here.tab === tab) page.showProjectTab(project, tab);
    else await page.switchProjectWindowTab(project, tab);
    return true;
  }
  // There is no Session tab without a session: the page would stay as it is, without a word.
  if (tab === 'session' && !call.projectTabSession(project) && !maybe.projectHasOpenSessions(project)) throw new Error('No session of this project is open.');
  prepare?.();
  page.showProjectTab(project, tab);
  return true;
}

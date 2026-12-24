// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { PROJECT_TABS, type ProjectTab } from '@/projects/tabs';
import type { Project } from '@/projects/model';
import type { StartRequest } from '@/components/project/StartSheet';
import type { SheetOption } from '@/components/Sheet';
import type { SourceName } from '@axiboard/shared/overview/sources';
import type { Action } from '@axiboard/shared/overview/types';

// What the handlers of the widgets' actions share (actions.ts runs them).

/** The page the Overview is on, the project's or a window of its own, as an action needs it. */
export type OverviewPage = {
  project: Project;
  /** The tabs that can be opened from here. */
  tabs: readonly ProjectTab[];
  selectTab: (tab: ProjectTab) => void;
  openSession: (sessionId: string) => void;
  /** Whether the page has the project's sessions: a window of its own leaves them to the main one. */
  hasSessions: boolean;
  /** Whether the Overview is on screen at that moment. What had to ask the computer first opens nothing over another screen: the user went elsewhere meanwhile. */
  isInView: () => boolean;
  /** Opens the sheet that starts a session on a part of the plan; `id` is that of the item. */
  start: (request: StartRequest, id: string) => void;
  /** Asks which one, in a sheet. */
  choose: (title: string, options: SheetOption[]) => void;
};

/** Where an action comes from: the button it is on, the question to ask before it, and what its widget reads. */
export type ActionOrigin = {
  label?: string | undefined;
  confirm?: string | undefined;
  sources: readonly SourceName[];
};

/** An action on its way. */
export type Run = { page: OverviewPage; sources: readonly SourceName[] };

/** A handler throws what the user must read when it could not do it. */
export type Handlers = { readonly [O in Action['op']]: (action: Extract<Action, { op: O }>, run: Run) => unknown };

/** What the action is about is not there any more: the row is old, so its sources are read again. */
export class Gone extends Error {}

/** Opens a tab of the project; `prepare` says to it what to show, before it is drawn. */
export function showTab({ page }: Run, tab: ProjectTab, prepare?: () => void): void {
  if (!page.tabs.includes(tab)) {
    throw new Error(tab === 'session' ? 'No session of this project is open here.' : `This project has no ${PROJECT_TABS.find(({ key }) => key === tab)?.label ?? tab} tab.`);
  }
  prepare?.();
  page.selectTab(tab);
}

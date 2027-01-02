// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The modules the project page's calls go to (shell-calls.ts, tabs-calls.ts) and the views its shell draws or asks
// (shell-page.ts): they import those three, so they are given here by app/wire/project-page.ts.
import { seam } from '../../state/seam';
import type * as Knowledge from '../knowledge/state';
import type * as MergeQueue from '../merge-queue/merge-queue-island';
import type * as Plans from '../plans/controller';
import type * as EnvIsland from '../project-env/env-island';
import type * as SessionsTab from '../sessions-tab/sessions-tab';
import type * as TaskRunner from '../task-runner/task-runner';
import type * as Workboard from '../workboard/workboard-island';
import type * as Worktrees from '../worktrees/worktrees-tab';
import type * as FolderGit from './folder-git';
import type * as Inline from './InlineEdit';
import type * as MovePopover from './move-popover';
import type * as Overview from './overview-page';
import type * as PlanModel from './plan-model';
import type * as PlanTab from './plan-tab';
import type * as Files from './project-files';
import type * as ProjectWindow from './project-window';
import type * as Reveal from './reveal';
import type * as Routing from './routing';
import type * as Settings from './settings';
import type * as StartMenu from './start-menu';
import type * as TrackCard from './TrackCard';

export interface ShellCallModules {
  folderGit: typeof FolderGit;
  overview: typeof Overview;
  projectWindow: typeof ProjectWindow;
  reveal: typeof Reveal;
  routing: typeof Routing;
  trackCard: typeof TrackCard;
}
export const [shellCallModules, setShellCallModules] = seam<ShellCallModules>('the project page shell');

export interface TabsCallModules {
  files: typeof Files;
  planModel: typeof PlanModel;
  planTab: typeof PlanTab;
  inline: typeof Inline;
  startMenu: typeof StartMenu;
  settings: typeof Settings;
  movePopover: typeof MovePopover;
}
export const [tabsCallModules, setTabsCallModules] = seam<TabsCallModules>('the project page tabs');

export interface ShellPageViews {
  env: typeof EnvIsland;
  knowledge: typeof Knowledge;
  mergeQueue: typeof MergeQueue;
  planTab: typeof PlanTab;
  plans: typeof Plans;
  sessionsTab: typeof SessionsTab;
  settings: typeof Settings;
  taskRunner: typeof TaskRunner;
  workboard: typeof Workboard;
  worktrees: typeof Worktrees;
}
export const [shellPageViews, setShellPageViews] = seam<ShellPageViews>('the views of the project page shell');

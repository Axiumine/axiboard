// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the project page and the Files tab are given of the modules that import them: the shell's and the tabs' calls,
// the views the shell draws, and the page the Files tab reads (files-tab-env.ts).
import { setProjectChrome } from '../../views/files/project-chrome';
import * as knowledge from '../../views/knowledge/state';
import * as mergeQueue from '../../views/merge-queue/merge-queue-island';
import * as plans from '../../views/plans/controller';
import * as env from '../../views/project-env/env-island';
import { bindFilesTabEnv } from '../../views/project-files/files-tab-env';
import * as folderGit from '../../views/project-page/folder-git';
import * as inline from '../../views/project-page/InlineEdit';
import * as movePopover from '../../views/project-page/move-popover';
import * as overview from '../../views/project-page/overview-page';
import { setShellCallModules, setShellPageViews, setTabsCallModules } from '../../views/project-page/page-seams';
import * as planModel from '../../views/project-page/plan-model';
import * as planTab from '../../views/project-page/plan-tab';
import * as files from '../../views/project-page/project-files';
import * as projectWindow from '../../views/project-page/project-window';
import * as reveal from '../../views/project-page/reveal';
import * as routing from '../../views/project-page/routing';
import * as settings from '../../views/project-page/settings';
import * as startMenu from '../../views/project-page/start-menu';
import * as trackCard from '../../views/project-page/TrackCard';
import * as sessionsTab from '../../views/sessions-tab/sessions-tab';
import * as taskRunner from '../../views/task-runner/task-runner';
import * as workboard from '../../views/workboard/workboard-island';
import * as worktrees from '../../views/worktrees/worktrees-tab';

export function wireProjectPage(): void {
  setShellCallModules({ folderGit, overview, projectWindow, reveal, routing, trackCard });
  setTabsCallModules({ files, planModel, planTab, inline, startMenu, settings, movePopover });
  setShellPageViews({ env, knowledge, mergeQueue, planTab, plans, sessionsTab, settings, taskRunner, workboard, worktrees });
  setProjectChrome(routing);
  bindFilesTabEnv();
}

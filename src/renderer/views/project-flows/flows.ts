// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The project flows of the former projects-view.js (promptNewTrack ... removeProjectFlow),
// typed: tracks, rename, attach and detach a folder, delete a track, the running-work
// helpers, stop all, mark done, snooze and remove a project. Same window.api calls,
// alerts and confirms, same order. What they read from the other classic scripts comes
// through a FlowsEnv (flows-env.ts), and the dialogs through FlowDialogs
// (flows-dialogs.tsx). The functions call each other through the returned object,
// as the legacy ones did through the page's globals, so a test can replace one.
// They are in flows-edit.ts, flows-work.ts, flows-done.ts and flows-snooze.ts.
import { dialogListHtml } from '../worktrees/worktrees-dialogs';
import { flowDialogs } from './flows-dialogs';
import type { FlowDialogs } from './flows-dialogs';
import type { FlowsEnv } from './flows-env';
import { doneFlows } from './flows-done';
import { editFlows } from './flows-edit';
import { snoozeFlows } from './flows-snooze';
import type { FlowContext, ProjectFlows } from './flows-types';
import { workFlows } from './flows-work';

export type { ProjectFlows };

export function createProjectFlows(env: FlowsEnv, dialogs: FlowDialogs = flowDialogs): ProjectFlows {
  const context: FlowContext = { env, dialogs, flows: () => f };
  const f: ProjectFlows = {
    ...editFlows(context),
    ...workFlows(context),
    ...doneFlows(context),
    ...snoozeFlows(context),
    dialogListHtml: (lines, max = 8) => dialogListHtml(lines, max),
  };
  return f;
}

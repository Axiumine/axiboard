// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The project flows (legacy projects-view.js, promptNewTrack ... removeProjectFlow), backed by flows.ts and
// flows-dialogs.tsx. The lists, menus and pages call them through projectFlows() (confirmStopWork, stopRunningWork,
// runningWorkInProject, isProjectSnoozed...). One flows object serves them all, so the wake timer is one. (Their names
// on a test page are testing/page-names/views/project-flows/island.ts.)
import { createProjectFlows } from './flows';
import type { ProjectFlows } from './flows';
import type { FlowsEnv } from './flows-env';

let pageEnv: FlowsEnv | null = null;

/**
 * The page's environment (flows-env.ts, from the modules that define each name): the flows read it when
 * called, so this module does not import the page's modules. installProjectList() gives it (projects/page-envs.ts).
 */
export function setPageFlowsEnv(env: FlowsEnv): void { pageEnv = env; }

const lazyEnv: FlowsEnv = new Proxy({} as FlowsEnv, {
  get(_target, name) {
    if (!pageEnv) throw new ReferenceError('the project flows environment is not installed');
    return (pageEnv as unknown as Record<string | symbol, unknown>)[name];
  },
});

let installed: ProjectFlows | null = null;

/** The page's project flows (installProjectFlows made them): what the other modules call instead of the globals. Read when called. */
export function projectFlows(): ProjectFlows {
  if (!installed) throw new ReferenceError('projectFlows is not installed');
  return installed;
}

export function installProjectFlows(): ProjectFlows {
  const flows = createProjectFlows(lazyEnv);
  installed = flows;
  flows.installFocusRepaint();
  return flows;
}

// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Projects view helpers (legacy projects-view.js up to the sidebar's project list, and legacy session-launches.js),
// backed by helpers.ts, hover-preview.ts and session-launches.ts: the lists, menus and pages call them through
// projectHelpers() (sidebar, sessions-tab, session-overview*, the shell, project-files-view...), and the state the
// file declared with const/let through projectsUi(). (Their names on a test page, and the state tables on window, are
// testing/page-names/views/projects/helpers-island.ts.)
import { lateBound } from '../../state/late-bound';
import type { HelpersEnv } from './env';
import { createHoverPreview } from './hover-preview';
import { createProjectHelpers, sessionRowViewsOf } from './helpers';
import { setSessionRowViews } from './list-env';
import type { ProjectHelpers } from './helpers';
import { createSessionLaunches } from './session-launches';
import { createProjectsUi } from './ui-state';
import type { ProjectsUi } from './types';

/** The project helpers, the session launches and the hover preview, as one object (the globals they published). */
export type AllProjectHelpers = ProjectHelpers & ReturnType<typeof createSessionLaunches> & ReturnType<typeof createHoverPreview>;

let pageEnv: HelpersEnv | null = null;

/**
 * The page's environment (env.ts, from the modules that define each name): the helpers are built when the
 * page installs them and read it when called, so this module does not import the page's modules (the
 * ones that import it would take them all in). installProjectList() gives it (page-envs.ts).
 */
export function setPageHelpersEnv(env: HelpersEnv): void {
  pageEnv = env;
}

const lazyEnv: HelpersEnv = lateBound<HelpersEnv>(() => {
  if (!pageEnv) throw new ReferenceError('the project helpers environment is not installed');
  return pageEnv;
});

let installed: AllProjectHelpers | null = null;
let ui: ProjectsUi | null = null;
/** Who else keeps something for a session, and lets it go when the session's terminal is destroyed. */
const sessionForgetters = new Set<(sessionId: string) => void>();

/** `forget` is called with the id of each session whose terminal is destroyed (once registered, however often). */
export function onSessionForgotten(forget: (sessionId: string) => void): void {
  sessionForgetters.add(forget);
}

/** The window's Projects view state (installProjectHelpers made it; also published as window.projectsUi), read when called. */
export function projectsUi(): ProjectsUi {
  if (!ui) throw new ReferenceError('projectsUi is not installed');
  return ui;
}

/** The same, or null before the island is installed: a list drawn then has its own way. */
export const projectsUiIfAny = (): ProjectsUi | null => ui ?? null;

/**
 * The page's project helpers (installProjectHelpers made them): what the other modules call
 * (`projectHelpers().findTreeProject(id)`) instead of the globals. Read when called, never at module load.
 */
export function projectHelpers(): AllProjectHelpers {
  if (!installed) throw new ReferenceError('projectHelpers is not installed');
  return installed;
}

export function installProjectHelpers(): ProjectHelpers {
  ui = createProjectsUi();

  const launches = createSessionLaunches(lazyEnv);
  const hover = createHoverPreview(lazyEnv);
  const helpers = createProjectHelpers(lazyEnv, launches, hover);
  installed = {
    ...helpers,
    ...launches,
    ...hover,
    // What the page remembered of a destroyed session goes, in the Projects view and wherever else a part asked.
    forgetProjectSessionState(sessionId: string): void {
      helpers.forgetProjectSessionState(sessionId);
      for (const forget of sessionForgetters) forget(sessionId);
    },
  };
  // The project list renders its session rows with the same components (React, session-row.tsx).
  setSessionRowViews(sessionRowViewsOf(helpers));
  return helpers;
}

// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a new session was started with, kept on its pending row (state.ts, PendingSession.launch) for as long as the
// row has no transcript: a session that never got going is started again as that launch (open-session.ts), and the
// Resume with config form opens with what the launch chose. The window that starts a session keeps it; a session
// window, which asks the main window to start the sessions it shows, keeps it for the ones it asked for. A window that
// was handed a session another way (a pop-out), or has no row for it, asks main for the launch it kept (open-session.ts, launchOf).
import * as SessionConfig from '../../../../shared/src/session-config';
import { encodeProjectPath } from '../../ui/utils';
import type { AppSession, PendingLaunch } from './state';
import { pendingSessions, sessionMap } from './state';

type Rec = Record<string, unknown>;

/** The project a session is launched from (the fields read here). */
export interface LaunchProject {
  projectPath: string;
  projectId?: unknown;
  trackId?: unknown;
}

/** What main is asked to start a new session with: the options given, and the project and track it is filed in. */
export function launchOptionsOf(project: LaunchProject, sessionOptions?: Rec | null): Rec {
  const options: Rec = { ...(sessionOptions || {}) };
  if (project.projectId) {
    options.projectId = project.projectId;
    if (project.trackId) options.trackId = project.trackId;
  }
  return options;
}

/**
 * The launch of a session that main has spawned, for a start that is asked again: what main records once, when it
 * starts a session (its plan item, its schedule), is already recorded, so it is not asked a second time.
 */
export function startedLaunch(options: Rec | null): PendingLaunch {
  if (!options) return { options, started: true };
  const again = { ...options };
  delete again.planItem;
  delete again.scheduleId;
  return { options: Object.keys(again).length ? again : null, started: true };
}

/**
 * A session that the main window started for this window (`id`, once adopted): its row here has the launch the main
 * window kept on its own, so that Resume here, when the CLI ended before a transcript, starts it as it was started.
 */
export function recordRelayedLaunch(id: string, project: LaunchProject, sessionOptions?: Rec | null): void {
  const session = sessionMap().get(id) as (AppSession & { projectPath: string }) | undefined;
  if (!session) return;
  const options = launchOptionsOf(project, sessionOptions);
  pendingSessions.set(id, {
    session,
    projectPath: session.projectPath,
    folder: encodeProjectPath(session.projectPath),
    launch: startedLaunch(Object.keys(options).length ? options : null),
  });
}

/**
 * The settings of `runtime`'s form that `launch` (what a session was started with) chose: what its Resume with config
 * form opens with, so that what the user does not change stays as launched. Undefined for a session with no launch; a
 * value the form does not take is left out.
 */
export function launchSettingsOf(launch: PendingLaunch | undefined, runtime: string): Rec | undefined {
  const options = launch?.options;
  if (!options) return undefined;
  const settings: Rec = {};
  for (const { key } of SessionConfig.fieldsFor(runtime)) {
    if (!SessionConfig.own(options, key)) continue;
    try { Object.assign(settings, SessionConfig.normalizeOverrides(runtime, { [key]: options[key] })); } catch { /* not a value of the form */ }
  }
  return settings;
}

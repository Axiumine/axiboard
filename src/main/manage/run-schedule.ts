// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// update_schedules' "run": a task started now, as the window's Run now starts
// it, and as a session the caller started: it counts in the limits, joins the
// squad and has Claude's commands held back as any other.

import * as sessionConfig from '../../../shared/src/session-config';
import type { LaunchLimits, LimitSettings } from '../launch-limits';
import type { Caller } from '../session-control-read';
import type { SessionMeta } from '../session-control-types';
import { startingPrompt } from '../session-control-worktree';
import type { ScheduleInfo } from './manage-types';
import type { Placed } from './schedule-rules';
import type { createSquadLinks, LaunchLink } from './squad-link';

export interface LinkedStartDeps {
  launcher: { launch(request: Record<string, unknown>, extra: { launch: LaunchLink; renewTrust: boolean }): Promise<{ error?: string; sessionId: string }> };
  db: { getMeta(id: string): SessionMeta | null | undefined };
  live: { noteStarted(id: string): string };
  limits: Pick<LaunchLimits, 'refusalFor' | 'quotaRefusal'>;
  squadLinks: ReturnType<typeof createSquadLinks>;
  newId: () => string;
  /** Runs it when no other start of the app is running. */
  inTurn: <T>(work: () => Promise<T>) => Promise<T>;
  refuse: (message: string) => never;
}

export interface RunScheduleDeps extends LinkedStartDeps {
  runningSession: (id: string) => { projectPath: string } | null;
  settingsFor: (folder: string) => LimitSettings;
}

/** A new session's place in the squad of the session that starts it. */
function placeInSquad({ db, squadLinks, newId }: RunScheduleDeps, callerId: string, cli: string): { link: LaunchLink; hadSquad: boolean } {
  const squadId = db.getMeta(callerId)?.squadId || null;
  const name = squadLinks.chooseName(undefined, cli, squadId);
  return { link: { launchedBy: callerId, squadId: squadId || newId(), squadName: name }, hadSquad: !!squadId };
}

/** Call it inside inTurn: what is checked here must still be so at the launch. */
export function createRunSchedule(deps: RunScheduleDeps) {
  /** The options of the session, once there is room for one more. */
  async function optionsFor(callerId: string, schedule: ScheduleInfo, { project, folder, cli }: Placed): Promise<Record<string, unknown>> {
    const callerFolder = deps.runningSession(callerId)?.projectPath ?? folder;
    const settings = deps.settingsFor(callerFolder);
    const refusal = deps.limits.refusalFor(callerId, settings) ?? (await deps.limits.quotaRefusal(cli, project?.id ?? null, settings));
    if (refusal) deps.refuse(refusal);
    return sessionConfig.resolveOptions(cli, { ...deps.settingsFor(folder) }, schedule.sessionConfig[cli] ?? {});
  }

  return async (caller: Caller, schedule: ScheduleInfo, place: Placed) => {
    const { project, folder, cli } = place;
    const options = await optionsFor(caller.id, schedule, place);
    const callerWas = caller.id;
    const { link, hadSquad } = placeInSquad(deps, callerWas, cli);
    const launched = await deps.launcher.launch(
      {
        mode: 'new',
        projectPath: folder,
        projectId: project?.id ?? null,
        trackId: schedule.trackId,
        runtime: cli,
        initialPrompt: startingPrompt(schedule.prompt),
        scheduleId: schedule.id,
        options,
      },
      { launch: link, renewTrust: true },
    );
    if (launched.error) deps.refuse(launched.error);
    const sessionId = deps.live.noteStarted(launched.sessionId);
    deps.squadLinks.join(caller.id, { sessionId, link, callerWas, hadSquad });
    return { sessionId, name: link.squadName, folder, cli };
  };
}

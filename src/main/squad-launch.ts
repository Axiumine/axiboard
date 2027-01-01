// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sessions of a ready-made squad (design 12; src/common/squad-presets.ts has
// the presets), for "New squad…" in a project's menu. They start one after
// the other through the app's launcher (remote-launch.js), as a phone starts
// sessions: where the project's or the track's sessions start, each with its
// folder's settings. The lead starts first and the others are recorded as
// started by it, so its squad is theirs, as for sessions an agent starts.

// common/squad-presets.js is still plain JS: the part used here.
import { messageOf } from '../common/unknown-values';
import { present } from '../common/present';
// eslint-disable-next-line @typescript-eslint/no-require-imports -- a page script that sets module.exports: it has no export an import could name
const { squadLaunchPlan } = require('../common/squad-presets') as {
  squadLaunchPlan: (presetId: unknown, goal: unknown, clis?: unknown) => SquadMember[];
};

/** One session of a squad plan (squadLaunchPlan). */
export interface SquadMember {
  name: string;
  role: string;
  runtime: string;
  initialPrompt: string;
}

export interface SquadSession {
  name: string;
  sessionId: string;
}

/** Where a squad starts: the project's or the track's sessions. */
export interface SquadPlace {
  projectPath: string;
  projectId: string;
  trackId: string | null;
}

export interface SquadLauncher {
  launch(
    request: {
      mode: string;
      projectPath: string;
      projectId: string;
      trackId: string | null;
      runtime: string;
      initialPrompt: string;
    },
    options: { launch: { squadId: string; squadName: string; launchedBy: string | null } },
  ): Promise<{ error?: string; sessionId: string }>;
}

/** db.js: the part that follows the lead's new id. */
export interface SquadDb {
  squadMembers(squadId: string): { squadName: string; sessionId: string }[];
  rekeySessionLaunch(oldId: string, newId: string): void;
}

export type SquadResult = { error: string } | { squadId: string; sessions: SquadSession[]; error?: string };

export interface SquadRequest {
  projectId?: unknown;
  trackId?: unknown;
  presetId?: unknown;
  goal?: unknown;
  clis?: unknown;
}

export interface StartSquadDeps {
  launcher: SquadLauncher;
  resolvePlace: (place: { projectId: string; trackId: string | null }) => { target: SquadPlace; error?: string };
  settingsFor: (projectPath: string) => { agentSessions?: boolean };
  newId: () => string;
  db: SquadDb | null;
  /** The sessions of a squad of agents (agents/squads/launch.ts), or null when the request names a preset. */
  agentSquad?: (request: SquadRequest) => SquadMember[] | null;
}

const TOOLS_OFF = "Axiboard's tools are turned off for this folder.";

/**
 * A lead whose CLI gives its session a real id later (Codex, OpenCode) runs
 * under its launch id until then. If that came while the others started, those
 * recorded under the old id follow it now; a later one is resolvePendingLaunches's.
 */
function followLead(db: SquadDb, squadId: string, lead: SquadSession): void {
  const now = db.squadMembers(squadId).find((member) => member.squadName === lead.name)?.sessionId;
  if (!now || now === lead.sessionId) return;
  db.rekeySessionLaunch(lead.sessionId, now);
  lead.sessionId = now;
}

/**
 * Start `plan` (squadLaunchPlan) at `place`, { projectPath, projectId, trackId }.
 * Resolves { squadId, sessions: [{ name, sessionId }] }. When one cannot start,
 * the ones after it do not either: { error } if it was the lead, otherwise the
 * started ones, which keep running, and the error with the member's name.
 * `db` (db.js: squadMembers, rekeySessionLaunch) follows the lead's new id.
 */
export async function launchSquad({ launcher, plan, place, newId, db = null }: { launcher: SquadLauncher; plan: SquadMember[]; place: SquadPlace; newId: () => string; db?: SquadDb | null }): Promise<SquadResult> {
  const squadId = newId();
  const sessions: SquadSession[] = [];
  let error: string | null = null;
  for (const member of plan) {
    const launched = await launcher.launch(
      {
        mode: 'new',
        projectPath: place.projectPath,
        projectId: place.projectId,
        trackId: place.trackId,
        runtime: member.runtime,
        initialPrompt: member.initialPrompt,
      },
      { launch: { squadId, squadName: member.name, launchedBy: sessions[0]?.sessionId ?? null } },
    );
    if (launched.error) {
      if (!sessions.length) return { error: launched.error };
      error = `${member.name} could not start: ${launched.error}`;
      break;
    }
    sessions.push({ name: member.name, sessionId: launched.sessionId });
  }
  if (db) followLead(db, squadId, present(sessions[0], 'lead of the squad'));
  return error ? { squadId, sessions, error } : { squadId, sessions };
}

/** The sessions to start: of a squad of agents, or of a preset. Throws a sentence for the user when there are none. */
const planOf = (asked: SquadRequest, agentSquad: StartSquadDeps['agentSquad']): SquadMember[] => agentSquad?.(asked) ?? squadLaunchPlan(asked.presetId, asked.goal, asked.clis);

/**
 * main.js's start-squad: the window's request { projectId, trackId, presetId,
 * goal, clis } checked, then launchSquad where that project's or track's
 * sessions start (resolvePlace, projects.js resolveScheduleContext). Without
 * Axiboard's tools there, its sessions could not message each other.
 */
export async function startSquad(request: SquadRequest | null | undefined, { launcher, resolvePlace, settingsFor, newId, db, agentSquad }: StartSquadDeps): Promise<SquadResult> {
  const asked: SquadRequest = request && typeof request === 'object' ? request : {};
  const { projectId, trackId } = asked;
  if (typeof projectId !== 'string' || !projectId) return { error: 'Project not found' };
  let plan: SquadMember[];
  try {
    plan = planOf(asked, agentSquad);
  } catch (err) {
    return { error: messageOf(err) };
  }
  const { target, error } = resolvePlace({ projectId, trackId: typeof trackId === 'string' && trackId ? trackId : null });
  if (error) return { error };
  if (!settingsFor(target.projectPath).agentSessions) return { error: TOOLS_OFF };
  return launchSquad({ launcher, plan, place: target, newId, db });
}

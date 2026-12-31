// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Hand over tonight, as the app does it: what can be handed over in a project, the queue a window reads, and the start
// of one item in a worktree of its own (night-shift.ts keeps the queue).

import type { AgentProfile } from '../../../shared/src/agent-profile';
import type { HandOverChoice, NightItemView } from '../../common/ipc/agents-unattended-api';
import type { PlanSnapshot } from '../plan-store-view';
import { newWorktree, startingPrompt, type CreateWorktree } from '../session-control-worktree';
import type { LaunchSpec, TrustedLaunch } from '../remote-launch';
import { handOverChoices, nightBranch, nightItems, nightPrompt, readHandOver } from './night-choices';
import type { NightShift, Started } from './night-shift';
import type { NightItem } from './night-store';

export interface NightAppDeps {
  projects: () => { id: string; name: string; root: string }[];
  plan: (projectId: string) => { ok: true; phases: PlanSnapshot['plan']['phases']; todos: PlanSnapshot['todos'] } | { ok?: false; error: string };
  /** The keys of the entries the software factory has marked or has a job on. */
  factoryKeys: (projectId: string) => ReadonlySet<string>;
  profile: (id: string) => AgentProfile | null;
  createWorktree: CreateWorktree;
  launcher: {
    launch: (spec: LaunchSpec, trusted?: TrustedLaunch) => Promise<{ sessionId?: string; error?: string }>;
    defaultOptions: (projectPath: string) => Record<string, unknown>;
  };
  now: () => number;
  newId: () => string;
}

const unusable = (profile: AgentProfile | null): string | null => {
  if (!profile) return 'The agent was deleted.';
  return profile.approved && profile.status !== 'archived' ? null : `The agent ${profile.name} is archived or waits for your approval.`;
};

export function choicesOf(deps: NightAppDeps, night: NightShift, projectId: string): { choices: HandOverChoice[] } | { error: string } {
  const read = deps.plan(projectId);
  if ('error' in read) return { error: read.error };
  const queued = new Set(
    night
      .list()
      .filter((item) => item.status === 'queued' || item.status === 'running')
      .map((item) => item.entryId),
  );
  return { choices: handOverChoices(read, { factory: deps.factoryKeys(projectId), queued }) };
}

export function handOver(deps: NightAppDeps, night: NightShift, value: unknown): { ok: true; queued: number } | { error: string } {
  const request = readHandOver(value, deps.now());
  if (!request) return { error: 'Choose what to hand over, an agent, and a time to come.' };
  const why = unusable(deps.profile(request.profileId));
  if (why) return { error: why };
  const found = choicesOf(deps, night, request.projectId);
  if ('error' in found) return found;
  const items = nightItems(request, found.choices, deps.newId);
  if (!items.length) return { error: 'Nothing of what you chose can be handed over now.' };
  night.add(items);
  return { ok: true, queued: items.length };
}

export function nightViews(deps: NightAppDeps, items: readonly NightItem[]): NightItemView[] {
  const names = new Map(deps.projects().map((project) => [project.id, project.name]));
  return items.map(({ id, projectId, text, profileId, startAt, until, parallel, status, sessionId, branch, detail }) => ({
    ...{ id, projectId, text, profileId, startAt, until, parallel, status, sessionId, branch, detail },
    project: names.get(projectId) ?? 'A project that is gone',
    agent: deps.profile(profileId)?.name ?? 'A deleted agent',
  }));
}

class Refused extends Error {}

const refuse = (message: string): never => {
  throw new Refused(message);
};

/** The worktree and the session of one item. */
export async function startNightItem(deps: NightAppDeps, item: NightItem): Promise<Started | { error: string }> {
  const profile = deps.profile(item.profileId);
  const project = deps.projects().find((one) => one.id === item.projectId);
  const why = unusable(profile);
  if (why || !profile) return { error: why ?? 'The agent was deleted.' };
  if (!project) return { error: 'The project is gone.' };
  const branch = nightBranch(item);
  try {
    const place = await newWorktree(deps.createWorktree, project, { folder: project.root, branch, cli: profile.cli }, refuse);
    const launched = await deps.launcher.launch(
      {
        mode: 'new',
        projectPath: place.path,
        projectId: project.id,
        runtime: profile.cli,
        initialPrompt: startingPrompt(nightPrompt(item), place.setup),
        options: { ...deps.launcher.defaultOptions(project.root), runtime: profile.cli, agentProfileId: profile.id, agentHow: 'started' },
      },
      place.setup ? { setup: place.setup } : {},
    );
    return launched.sessionId ? { sessionId: launched.sessionId, branch } : { error: launched.error ?? 'The session did not start.' };
  } catch (err) {
    if (err instanceof Refused) return { error: err.message };
    throw err;
  }
}

// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Hand over tonight, as the app does it: what can be handed over in a project, the queue a window reads, and the start
// of one item in a worktree of its own (night-shift.ts keeps the queue).

import type { AgentProfile } from '../../../shared/src/agent-profile';
import type { HandOverChoices, NightItemView } from '../../common/ipc/agents-unattended-api';
import { messageOf } from '../../common/unknown-values';
import type { PlanSnapshot } from '../plan-store-view';
import { newWorktree, startingPrompt, type CreateWorktree, type NewWorktree } from '../session-control-worktree';
import type { LaunchSpec, TrustedLaunch } from '../remote-launch';
import { handOverChoices, nightBranch, nightItems, nightPrompt, readHandOver } from './night-choices';
import type { NightShift, Started } from './night-shift';
import type { NightItem } from './night-store';

export interface NightAppDeps {
  projects: () => { id: string; name: string; root: string }[];
  /** The repositories of a project: its folder when it is one, and those attached to it. */
  repositories: (projectId: string) => { path: string; name: string }[];
  /** Takes away a worktree no session started in, with its branch: why it could not, or null. */
  removeWorktree: (projectId: string, worktreePath: string) => Promise<string | null>;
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

/** The agent when it may start, or why it cannot. */
const usable = (profile: AgentProfile | null): { profile: AgentProfile } | { error: string } => {
  if (!profile) return { error: 'The agent was deleted.' };
  return profile.approved && profile.status !== 'archived' ? { profile } : { error: `The agent ${profile.name} is archived or waits for your approval.` };
};

const NO_REPOSITORY = 'This project has no repository: attach one to it, then hand over.';

function entriesOf(deps: NightAppDeps, projectId: string, queued: ReadonlySet<string>): { entries: HandOverChoices['entries'] } | { error: string } {
  const read = deps.plan(projectId);
  if ('error' in read) return { error: read.error };
  return { entries: handOverChoices(read, { factory: deps.factoryKeys(projectId), queued }) };
}

export function choicesOf(deps: NightAppDeps, night: NightShift, projectId: string): HandOverChoices | { error: string } {
  const repositories = deps.repositories(projectId);
  if (!repositories.length) return { error: NO_REPOSITORY };
  const queued = new Set(
    night
      .list()
      .filter((item) => item.status === 'queued' || item.status === 'running')
      .map((item) => item.entryId),
  );
  const found = entriesOf(deps, projectId, queued);
  return 'error' in found ? found : { entries: found.entries, repositories };
}

/** Why what was handed over is not to be worked on any more, or null; null too when the plan cannot be read. */
export function entryGone(deps: NightAppDeps, { projectId, entryId }: Pick<NightItem, 'projectId' | 'entryId'>): string | null {
  const found = entriesOf(deps, projectId, new Set());
  if ('error' in found) return null;
  const entry = found.entries.find((one) => one.id === entryId);
  return entry ? entry.taken || null : 'Done or deleted since it was handed over.';
}

export function handOver(deps: NightAppDeps, night: NightShift, value: unknown): { ok: true; queued: number } | { error: string } {
  const request = readHandOver(value, deps.now());
  if (!request) return { error: 'Choose what to hand over, an agent, and a time to come.' };
  const agent = usable(deps.profile(request.profileId));
  if ('error' in agent) return agent;
  const found = choicesOf(deps, night, request.projectId);
  if ('error' in found) return found;
  const repository = found.repositories.find((one) => one.path === (request.repository ?? found.repositories[0]?.path))?.path;
  if (!repository) return { error: 'That repository is not one of the project.' };
  const items = nightItems({ ...request, repository }, found.entries, deps.newId);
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

type Project = ReturnType<NightAppDeps['projects']>[number];

async function launchIn(deps: NightAppDeps, { item, profile, project }: { item: NightItem; profile: AgentProfile; project: Project }, place: NewWorktree): Promise<{ sessionId?: string; error?: string }> {
  return deps.launcher.launch(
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
}

/** A start that failed leaves neither a worktree nor a branch behind; what could not be removed is said. */
async function undone(deps: NightAppDeps, project: Project, place: NewWorktree, why: string): Promise<{ error: string; isKept: boolean }> {
  const kept = await deps.removeWorktree(project.id, place.path);
  return kept ? { error: `${why} Its worktree ${place.path} was kept: ${kept}`, isKept: true } : { error: why, isKept: false };
}

/** The agent and the project an item starts with, or why it cannot. */
function startersOf(deps: NightAppDeps, item: NightItem): { profile: AgentProfile; project: Project } | { error: string } {
  const agent = usable(deps.profile(item.profileId));
  if ('error' in agent) return agent;
  const project = deps.projects().find((one) => one.id === item.projectId);
  if (!project) return { error: 'The project is gone.' };
  if (!deps.repositories(project.id).some((one) => one.path === item.repository)) return { error: 'The repository is not one of the project any more.' };
  return { profile: agent.profile, project };
}

/** The worktree and the session of one item. */
export async function startNightItem(deps: NightAppDeps, item: NightItem, made: (place: { path: string; branch: string }) => void = () => {}): Promise<Started | { error: string }> {
  const starters = startersOf(deps, item);
  if ('error' in starters) return starters;
  const { profile, project } = starters;
  const branch = nightBranch(item);
  let place: NewWorktree;
  try {
    place = await newWorktree(deps.createWorktree, project, { folder: item.repository, branch, cli: profile.cli }, refuse);
  } catch (err) {
    if (err instanceof Refused) return { error: err.message };
    throw err;
  }
  made({ path: place.path, branch });
  let launched: Awaited<ReturnType<typeof launchIn>>;
  try {
    launched = await launchIn(deps, { item, profile, project }, place);
  } catch (err) {
    const left = await undone(deps, project, place, messageOf(err));
    // With a worktree left behind the user is told where; else the shift logs what was thrown.
    if (left.isKept) return { error: left.error };
    throw err;
  }
  if (launched.sessionId) return { sessionId: launched.sessionId, branch };
  const { error } = await undone(deps, project, place, launched.error ?? 'The session did not start.');
  return { error };
}

// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What can be done with an agent from its page and its row. A session with it starts here; the buttons that need
// something more (Ask, Schedule) register themselves, so that none is on screen before what it does exists.
import type { AgentProfile, AgentProfileRow } from '../../../../shared/src/agent-profile';
import { launchNewSession } from '../../app/shell/open-session';
import { app } from '../../app/shell/state';
import { ObservableValue } from '../../state/observable';
import { showContextMenu } from '../../ui/context-menu';
import { alertOnTarget } from '../../ui/overlay-target';
import { resolveDefaultSessionOptions } from '../dialogs/session-launch';
import type { PProject } from '../projects/types';
import { claudeAccountIn, startWithChecks } from './start-checks';

export interface AgentHeaderAction {
  id: string;
  label: string;
  /** The SVG of its icon (ui/icons.ts). */
  icon: string;
  /** Left to right before New session, smallest first. */
  order: number;
  run: (agent: AgentProfile, anchor: Element) => void;
}

export const agentActions = new ObservableValue<readonly AgentHeaderAction[]>([]);

/** Adds a button to the header of every agent's page (Ask, Schedule register here). Returns what takes it away. */
export function registerAgentAction(action: AgentHeaderAction): () => void {
  agentActions.set([...agentActions.get().filter((other) => other.id !== action.id), action].sort((a, b) => a.order - b.order));
  return () => {
    agentActions.set(agentActions.get().filter((other) => other !== action));
  };
}

type Startable = Pick<AgentProfileRow, 'id' | 'cli' | 'status' | 'approved'>;

/** Why a session cannot start with it, or '' when it can. */
export function whyNotStartable(agent: Startable): string {
  if (agent.status === 'archived') return 'This agent is archived.';
  return agent.approved ? '' : 'Approve this agent before its first session.';
}

type LaunchTarget = Parameters<typeof launchNewSession>[0] & { projectPath: string; projectId?: string | null };

/** The starts being checked or made, one for each agent, folder and prompt. */
export const startingSessions = new ObservableValue<ReadonlySet<string>>(new Set());

export const isStarting = (starting: ReadonlySet<string>, agentId: string): boolean => [...starting].some((key) => key.startsWith(`${agentId}\n`));

/** Runs `start` unless the same one is under way: a double click starts one session. */
async function startOnce(key: string, start: () => Promise<unknown>): Promise<void> {
  if (startingSessions.get().has(key)) return;
  startingSessions.set(new Set([...startingSessions.get(), key]));
  try {
    await start();
  } finally {
    startingSessions.set(new Set([...startingSessions.get()].filter((other) => other !== key)));
  }
}

/**
 * A new session of `agent` at `target`, once checked: the folder's options with `extra` over them. Only the agent is
 * named: main decides what it brings.
 */
export async function startAgentSession(agent: Pick<AgentProfile, 'id' | 'cli'>, target: LaunchTarget, extra: Record<string, unknown> = {}): Promise<void> {
  const { projectPath, projectId = null } = target;
  await startOnce(`${agent.id}\n${projectPath}\n${JSON.stringify(extra)}`, async () => {
    const options = await resolveDefaultSessionOptions({ projectPath });
    const request = { profileId: agent.id, projectId, projectPath, cli: agent.cli, ...claudeAccountIn(options) };
    await startWithChecks(request, () => launchNewSession(target, { ...options, ...extra, runtime: agent.cli, agentProfileId: agent.id }));
  });
}

export const targetOf = (project: PProject): LaunchTarget => ({ projectPath: project.defaultCwd || project.root, projectId: project.id });

/** A start the user asked for with a click: why it failed is told. */
export function startOrTell(agent: Pick<AgentProfile, 'id' | 'cli'>, target: LaunchTarget, extra: Record<string, unknown> = {}): void {
  startAgentSession(agent, target, extra).catch((error: unknown) => alertOnTarget(error instanceof Error ? error.message : String(error)));
}

/** The projects a session can start in, by name. */
export function startProjects(): PProject[] {
  return app.cachedProjectTree.projects.filter((project) => project.status !== 'done' && project.status !== 'archived').sort((a, b) => a.name.localeCompare(b.name));
}

/** New session with an agent: at once with one project, else in the one picked from a menu under `anchor`. */
export function newSessionWithAgent(agent: Startable, anchor: Element): void {
  const reason = whyNotStartable(agent);
  if (reason) {
    alertOnTarget(reason);
    return;
  }
  const projects = startProjects();
  const [only] = projects;
  if (!only) alertOnTarget('Add a project first: a session starts in a project.');
  else if (projects.length === 1) startOrTell(agent, targetOf(only));
  else showContextMenu([{ head: 'New session in' }, ...projects.map((project) => ({ label: project.name, onClick: () => startOrTell(agent, targetOf(project)) }))], { anchor });
}

// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a paired device sees of the agents first (remote-api.ts): the ones it can start a session with, each one's page,
// the check before a start and the default agent of a project; these four read only, and keep the fields they had for the
// devices that have nothing else. What a device does beside them, as the Agents section of the computer does it, is in
// the remote-agents-*.ts files, each method the window's own handler behind the checks of remote-agents-checks.ts. A
// session starts with 'launch-session', whose options name the agent.

import { AGENT_CLIS, type AgentProfile } from '../../shared/src/agent-profile';
import type { RemoteAgent, RemoteAgentCheck, RemoteAgentDefaults, RemoteAgentPage, RemoteAgentSessions, RemoteSavedAgent } from '../../shared/src/remote/dto-agents';
import { offeredAgents, startableAgent, startableAgents, type OfferedAgents } from './external/offered-agents';
import { allow, allowEvent } from './remote-api';
import { fields, isBool, isInt, isString, isText, oneOf, optional } from './remote-checks';

const GONE = 'This agent cannot be used. Read the list of the agents again.';

/** A problem whose words name an account of the computer, or one of its folders: a device is told without it. */
const UNNAMED: Readonly<Record<string, string>> = {
  'account-gone': 'The Claude account of this start no longer exists. Choose another one.',
  'chosen-account-gone': 'The Claude account of this start no longer exists. Choose another one.',
  'project-account-gone': 'The Claude account of the project no longer exists. Choose another one.',
  'login-not-seen': 'No login is seen on the computer. If you have not signed in there, do it in a terminal.',
  'quota-full': 'A usage limit is used up. Wait for it, or run the agent on another CLI.',
};

const runningOf = (): ReadonlyMap<string, number> =>
  new Map(
    offeredAgents()
      ?.agents.rows()
      .map(({ id, figures }) => [id, figures.running]),
  );

function remoteAgent({ id, name, slug, role, cli, icon, color }: AgentProfile, running: ReadonlyMap<string, number>): RemoteAgent {
  // Every agent has its row, so its count.
  return { id, name, slug, role, cli, icon, color, running: Number(running.get(id)) };
}

function list(): { agents: RemoteAgent[] } {
  const running = runningOf();
  return { agents: startableAgents().map((profile) => remoteAgent(profile, running)) };
}

function page(_client: unknown, id: string, offset?: number | null): { agent: RemoteAgentPage; sessions: RemoteAgentSessions; total: number } | { error: string } {
  const offered = offeredAgents();
  const profile = startableAgent(id);
  if (!offered || !profile) return { error: GONE };
  const { rows, total } = offered.agents.sessions(id, offset ?? 0);
  return {
    agent: { ...remoteAgent(profile, runningOf()), model: profile.model, effort: profile.effort },
    sessions: rows.map(({ sessionId, title, projectId, how, startedAt, running, attention, cli }) => ({ sessionId, title, projectId, how, startedAt, running, attention, cli })),
    total,
  };
}

interface CheckRequest {
  profileId: string;
  projectId: string | null;
  projectPath: string;
  cli?: (typeof AGENT_CLIS)[number] | null;
  readOnly?: boolean | null;
  claudeConfigDir?: string | null;
}

/**
 * With no project and no folder nothing is about to start: the computer's Settings tab asks so for how an agent is
 * paid, one that cannot start yet too. In a folder, only one that can start is checked.
 */
function mayBeChecked(offered: OfferedAgents, { profileId, projectId, projectPath }: CheckRequest): boolean {
  if (startableAgent(profileId)) return true;
  return projectId === null && projectPath === '' && offered.agents.store.list().some(({ id }) => id === profileId);
}

async function check(_client: unknown, request: CheckRequest): Promise<RemoteAgentCheck | { error: string }> {
  const { profileId, projectId, projectPath, cli, readOnly, claudeConfigDir } = request;
  const offered = offeredAgents();
  if (!offered || !mayBeChecked(offered, request)) return { error: GONE };
  try {
    const answer = await offered.preflight.check({ profileId, projectId, projectPath, ...(cli && { cli }), ...(readOnly === true && { readOnly }), ...(claudeConfigDir && { claudeConfigDir }) });
    const problems = answer.problems.map(({ level, code, text }) => ({ level, code, text: UNNAMED[code] ?? text }));
    return { ok: answer.ok, cli: answer.cli, account: answer.account, billing: answer.billing, problems, notes: answer.notes };
  } catch (err) {
    // The message may name a folder of the computer: it stays here.
    console.error('[remote] the start of an agent could not be checked:', err);
    return { error: 'The computer could not check this start.' };
  }
}

/** The saved defaults by their names, one that cannot start too; one that was deleted is left out. */
function savedDefaults({ agents }: OfferedAgents, project: string | null, tracks: Readonly<Record<string, string>>): NonNullable<RemoteAgentDefaults['saved']> {
  const names = new Map(agents.store.list().map(({ id, name }) => [id, name]));
  const named = (id: string | null): RemoteSavedAgent | null => {
    const name = id === null ? undefined : names.get(id);
    return id === null || name === undefined ? null : { id, name };
  };
  const byTrack = Object.entries(tracks).flatMap(([track, id]) => {
    const agent = named(id);
    return agent ? [[track, agent] as const] : [];
  });
  return { project: named(project), tracks: Object.fromEntries(byTrack) };
}

function defaults(_client: unknown, projectId: string): RemoteAgentDefaults {
  const offered = offeredAgents();
  const saved = offered?.agents.defaults(projectId);
  const known = new Set(startableAgents().map(({ id }) => id));
  const project = saved?.project ?? null;
  const tracks = saved?.tracks ?? {};
  return {
    project: project !== null && known.has(project) ? project : null,
    tracks: Object.fromEntries(Object.entries(tracks).filter(([, id]) => known.has(id))),
    ...(offered && { saved: savedDefaults(offered, project, tracks) }),
  };
}

const isId = isString(200);
const isCheck = fields(
  {
    profileId: isId,
    projectId: (value) => value === null || isId(value),
    projectPath: isText(4096),
    cli: optional(oneOf(...AGENT_CLIS)),
    readOnly: optional(isBool),
    claudeConfigDir: optional(isString(4096)),
  },
  ['profileId', 'projectId', 'projectPath'],
);

allow('get-agents', [], { run: list });
allow('get-agent-page', [isId, optional(isInt(0, Number.MAX_SAFE_INTEGER))], { run: page });
allow('check-agent-start', [isCheck], { run: check });
allow('get-agent-defaults', [isId], { run: defaults });
allowEvent('agent-profiles-changed');

// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a paired device sees of the agents (remote-api.ts): the ones it can start a session with, each one's page, the
// check before a start and the default agent of a project. All of it is read only. A device never gets instructions,
// memory, permissions or accounts, and makes, changes and approves nothing. A session starts with 'launch-session',
// whose options name the agent.

import { AGENT_CLIS, type AgentProfile } from '../../shared/src/agent-profile';
import type { RemoteAgent, RemoteAgentCheck, RemoteAgentDefaults, RemoteAgentPage, RemoteAgentSessions } from '../../shared/src/remote/dto-agents';
import { offeredAgents, startableAgent, startableAgents } from './external/offered-agents';
import { allow, allowEvent } from './remote-api';
import { fields, isBool, isInt, isString, oneOf, optional } from './remote-checks';

const GONE = 'This agent cannot be used. Read the list of the agents again.';

/** A problem whose words name an account of the computer, or one of its folders: a device is told without it. */
const UNNAMED: Readonly<Record<string, string>> = {
  'account-gone': 'The Claude account of this start no longer exists. Choose another one on the computer.',
  'chosen-account-gone': 'The Claude account of this start no longer exists. Choose another one on the computer.',
  'project-account-gone': 'The Claude account of the project no longer exists. Choose another one on the computer.',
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
}

async function check(_client: unknown, { profileId, projectId, projectPath, cli, readOnly }: CheckRequest): Promise<RemoteAgentCheck | { error: string }> {
  const offered = offeredAgents();
  if (!offered || !startableAgent(profileId)) return { error: GONE };
  try {
    const answer = await offered.preflight.check({ profileId, projectId, projectPath, ...(cli && { cli }), ...(readOnly === true && { readOnly }) });
    const problems = answer.problems.map(({ level, code, text }) => ({ level, code, text: UNNAMED[code] ?? text }));
    return { ok: answer.ok, cli: answer.cli, billing: answer.billing, problems, notes: answer.notes };
  } catch (err) {
    // The message may name a folder of the computer: it stays here.
    console.error('[remote] the start of an agent could not be checked:', err);
    return { error: 'The computer could not check this start.' };
  }
}

function defaults(_client: unknown, projectId: string): RemoteAgentDefaults {
  const saved = offeredAgents()?.agents.defaults(projectId);
  const known = new Set(startableAgents().map(({ id }) => id));
  const project = saved?.project ?? null;
  return {
    project: project !== null && known.has(project) ? project : null,
    tracks: Object.fromEntries(Object.entries(saved?.tracks ?? {}).filter(([, id]) => known.has(id))),
  };
}

const isId = isString(200);
const isCheck = fields(
  {
    profileId: isId,
    projectId: (value) => value === null || isId(value),
    projectPath: isString(4096),
    cli: optional(oneOf(...AGENT_CLIS)),
    readOnly: optional(isBool),
  },
  ['profileId', 'projectId', 'projectPath'],
);

allow('get-agents', [], { run: list });
allow('get-agent-page', [isId, optional(isInt(0, Number.MAX_SAFE_INTEGER))], { run: page });
allow('check-agent-start', [isCheck], { run: check });
allow('get-agent-defaults', [isId], { run: defaults });
allowEvent('agent-profiles-changed');

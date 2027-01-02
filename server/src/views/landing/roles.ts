// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which agent has a role in a project: the merge queue's fixer, or one added to a reviewer of the software factory.
// Saved as it is picked, and shown where it is picked, as on the desktop.
import type { AgentProfileRow } from '@axiboard/shared/agent-profile';
import { startableAgents } from '@axiboard/shared/agents-actions-start';
import { AWAY_WORDS } from '@axiboard/shared/agents-away-unattended';
import type { Link } from '../../link/link';
import { accepted, attempt } from '../../ui/attempt';
import type { Dialogs } from '../../ui/contract';
import { useLoaded, useShell } from '../../ui/hooks';
import { ask, CHANGES, request } from '../agents/data';
import { agentChoices, agentName } from './names';

interface Asking {
  readonly link: Link;
  readonly dialogs: Dialogs;
}

interface Role {
  readonly projectId: string;
  /** 'fixer', or 'factory:<reviewer>'. */
  readonly role: string;
  readonly title: string;
  /** What the choice of no agent reads. */
  readonly none: string;
}

interface Held {
  readonly agents: readonly AgentProfileRow[];
  /** The agent of each role that has one. */
  readonly roles: Readonly<Record<string, string>>;
}

/** The agents and who has each role of the project; null while no agent can start a session. */
async function rolesOf(link: Link, projectId: string): Promise<Held | null> {
  const agents = await ask(link, 'get-agent-profiles');
  if (!startableAgents(agents).length) return null;
  const { roles } = await request(link, 'get-agent-landing-settings', projectId);
  return { agents, roles };
}

/** Who has the role, in words. */
function holder({ agents, roles }: Held, role: string, none: string): string {
  const saved = roles[role];
  return saved ? agentName(agents, saved) : none;
}

/** Runs `work` with the agents and who has each role of the project; says so while no agent can start a session. */
async function withRoles({ link, dialogs }: Asking, projectId: string, work: (held: Held) => Promise<void>): Promise<void> {
  await attempt(dialogs, async () => {
    const held = await rolesOf(link, projectId);
    if (held) await work(held);
    else dialogs.notice(AWAY_WORDS.noAgent, 'error');
  });
}

export async function pickRole({ link, dialogs }: Asking, { projectId, role, title, none }: Role): Promise<void> {
  await withRoles({ link, dialogs }, projectId, async (held) => {
    const saved = held.roles[role] ?? '';
    const picked = await dialogs.pick({ title, choices: agentChoices(held.agents, saved, none), initial: saved });
    if (picked === null) return;
    accepted(await link.request('set-agent-project-role', projectId, role, picked || null));
    dialogs.notice(picked ? `${title}: ${agentName(held.agents, picked)}` : `${title}: ${none}`);
  });
}

/** The field of a role on its page: who has it, '' while no agent can start a session, and how it is picked. */
export function useRoleLine(asked: Role): { readonly text: string; readonly pick: () => void } {
  const { link, dialogs } = useShell();
  const { projectId, role, title, none } = asked;
  const held = useLoaded(`role:${projectId}:${role}`, async (engine) => (engine.has('set-agent-project-role') ? await rolesOf(engine, projectId) : null), CHANGES);
  const pick = async (): Promise<void> => {
    await pickRole({ link, dialogs }, asked);
    held.reload();
  };
  return { text: held.data ? `${title}: ${holder(held.data, role, none)}` : '', pick: () => void pick() };
}

const REVIEWERS = [
  ['code', 'Code review'],
  ['security', 'Security review'],
  ['ux', 'UX review'],
  ['ui', 'UI review'],
] as const;

/** The agents added to the reviewers of the factory: the instructions and the memory of one go into that review. */
export async function pickReviewer({ link, dialogs }: Asking, projectId: string): Promise<void> {
  await withRoles({ link, dialogs }, projectId, async (held) => {
    // Each says who was added to it, as the desktop's fields do.
    const choices = REVIEWERS.map(([id, label]) => ({ id, title: `${label}: add agent`, detail: holder(held, `factory:${id}`, 'No agent') }));
    const role = await dialogs.pick({ title: 'Which reviewer?', choices });
    const chosen = choices.find((one) => one.id === role);
    if (chosen) await pickRole({ link, dialogs }, { projectId, role: `factory:${chosen.id}`, title: chosen.title, none: 'No agent' });
  });
}

// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A squad as a session gets it (list_agents with "squad"): that session leads it, so it is told who the members are,
// the part of each, how they work together and how to start them. A squad that is a member gets a session of its own to
// lead it, which knows what to do from how its prompt starts.

import { withAgentRequests } from '../../../../shared/src/agent-mentions';
import { isSquadMember, type SquadMemberRow, type SquadRow } from '../../../../shared/src/agent-squads';
import { refuse } from '../../session-control-messages';
import { searchedAgents } from '../agent-search';

const LEAD = [
  'You lead this squad: do not start a session for the lead. Start each member when its part is due, in a session of its own: start_session with "agent" for an agent; for a member that is a squad, start_session without "agent" and with a prompt that begins with its "promptStart", then its task.',
  'Each session knows only its prompt: put in it the goal, its part, the files, and what the others have written. Wait for a member (wait_for_sessions) and read what it did before you start one that depends on it. For a short part that needs no session, agent_brief gives you the agent for a subagent of yours.',
  'Leave out who has nothing to do. One with a "problem" cannot work: tell the user, and go on without it only if the rest still makes sense. At the end tell the user what each one did and what is left.',
].join('\n');
const NO_HOW = 'The user left this to you: decide who works first, who can work at the same time and who checks the result.';

/** The prompt of a session that leads a squad. */
export const squadPrompt = (id: string, goal = ''): string => withAgentRequests(`@${id} ${goal}`.trim(), [{ slug: id, isSquad: true }]);

/** The squads in a list, or those of them a search finds. */
export function squadList(squads: readonly SquadRow[], search?: string) {
  const all = squads.map(({ id, name, purpose, sessions }) => ({ id, name, role: purpose, area: '', sessions }));
  const found = search === undefined ? all : searchedAgents({ areas: [], agents: all }, search);
  return found.map(({ id, name, role, sessions }) => ({ squad: id, name, purpose: role, mostSessions: sessions }));
}

function memberOf(member: SquadMemberRow) {
  const { slug, name, role, part, problem } = member;
  const said = { name, role, part, ...(problem && { problem }) };
  return isSquadMember(member) ? { squad: slug, ...said, ...(slug && { promptStart: squadPrompt(slug) }) } : { agent: slug, ...said };
}

/** What the session that leads the squad `id` is told, or the call ends. */
export function squadToLead(squads: readonly SquadRow[], id: string) {
  const squad = squads.find((one) => one.id === id) ?? refuse(`There is no squad "${id}". list_agents lists them.`);
  const { name, purpose, how, members, sessions } = squad;
  return { squad: id, name, purpose, how: how || NO_HOW, members: members.map(memberOf), mostSessions: sessions, note: LEAD };
}

// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The agents by their names, and what the user asks of one: "chiedi al revisore di guardare le modifiche", "ask the Test
// writer to cover the parser". A name is recognised as a project's is (names.ts). What is asked starts a session of the
// agent in a project, after the yes that any session with a task waits for (immediate.ts).

import type { AgentProfile } from '../../../shared/src/agent-profile';
import { startableAgents } from '../external/offered-agents';
import { shortName } from '../manage/confirm-text';
import type { Finder, Found, Thing } from './find';
import { messageToSession, type Told } from './message-words';
import type { Doable } from './meaning';
import { likeness, type Likeness } from './names';

/** The agents called so, by how near. */
export function agentsCalled(names: readonly string[]): Record<Likeness, AgentProfile[]> {
  const found: Record<Likeness, AgentProfile[]> = { same: [], part: [], near: [] };
  for (const agent of startableAgents()) {
    const likes = names.map((name) => likeness(name, agent.name));
    const best = (['same', 'part', 'near'] as const).find((like) => likes.includes(like));
    if (best) found[best].push(agent);
  }
  return found;
}

const thingOf = ({ id, name, role }: AgentProfile): Thing => ({ kind: 'session', id, name, where: role, opens: { kind: 'session', sessionId: id } });

/** The agents as the reader of messages looks for whom a sentence is for (message-words.ts). */
const findAgents: Pick<Finder, 'find'> = {
  find({ names }) {
    const { same, part, near } = agentsCalled(names);
    const found: Found = { same: same.map(thingOf), part: part.map(thingOf), near: near.map(thingOf) };
    return Promise.resolve(found);
  },
};

interface Asked {
  agentId: string;
  text: string;
}

/** An agent that is meant and something to ask it; a name with several agents is no answer. */
function askedOf(told: Told): Asked[] {
  if (told.is === 'message') return told.message.id === undefined ? [] : [{ agentId: told.message.id, text: told.message.text }];
  return told.is === 'several' ? told.choices.flatMap(({ message }) => askedOf({ is: 'message', message })) : [];
}

export interface AgentAsks {
  asks: readonly Doable[];
  /** One agent in the project the user is in: it needs no list. */
  isClear: boolean;
  /** An agent was named, with nothing to ask it. */
  silent: Told | null;
}

export const NO_ASKS: AgentAsks = { asks: [], isClear: false, silent: null };

/** In the project the user is in; with none there, each project is a choice. */
function projectsFor(finder: Pick<Finder, 'projects'>, here: string | null): { projects: Thing[]; isHere: boolean } {
  const all = finder.projects();
  const front = all.find(({ id }) => id === here);
  return front ? { projects: [front], isHere: true } : { projects: all, isHere: false };
}

export async function asksOfAgents(sentence: string, { finder, projectInFront }: { finder: Pick<Finder, 'projects'>; projectInFront: () => Promise<string | null> }): Promise<AgentAsks> {
  const told = startableAgents().length ? await messageToSession(sentence, findAgents) : null;
  if (!told) return NO_ASKS;
  const asked = askedOf(told);
  if (!asked.length) return { ...NO_ASKS, silent: told.is === 'no-text' ? told : null };
  const { projects, isHere } = projectsFor(finder, await projectInFront());
  // One archived while the project was looked up is no choice any more.
  const asks = asked.flatMap(({ agentId, text }) =>
    startableAgents()
      .filter((agent) => agent.id === agentId)
      .flatMap((agent) => projects.map(({ id, name }): Doable => ({ action: `Ask “${shortName(agent.name)}” in`, name, where: '', starts: { project: id, agent: agentId, prompt: text } }))),
  );
  return { asks, isClear: isHere && asks.length === 1, silent: null };
}

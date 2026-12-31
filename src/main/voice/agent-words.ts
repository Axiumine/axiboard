// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Where the name of an agent is in a new session that is asked for: "una sessione con il Test writer in Girasole",
// "a session in Girasole with the reviewer". The words only: what they are called is in grammar.ts.

import { past, phrases, type Words } from './words';

const WITH = phrases('con', 'with', 'using');

export interface AgentCut {
  agent: Words;
  /** The words of the project, and whether a word says that it is where. Null when none are said. */
  project: { words: Words; isSaid: boolean } | null;
}

/** The project after the agent: "con il revisore in Girasole". The agent alone comes first. */
function after(tail: Words, where: readonly Words[]): AgentCut[] {
  const cuts = tail.flatMap((_, at): AgentCut[] => {
    const words = at > 0 ? past(tail.slice(at), where) : null;
    return words?.length ? [{ agent: tail.slice(0, at), project: { words, isSaid: true } }] : [];
  });
  return [{ agent: tail, project: null }, ...cuts];
}

/** Every way to cut what follows "a new session" into an agent and where it goes; none without a "with". */
export function agentCuts(left: Words, where: readonly Words[]): AgentCut[] {
  return left.flatMap((_, at): AgentCut[] => {
    const tail = past(left.slice(at), WITH);
    if (!tail?.length) return [];
    const head = left.slice(0, at);
    if (!head.length) return after(tail, where);
    const inside = past(head, where);
    return [{ agent: tail, project: { words: inside ?? head, isSaid: inside !== null } }];
  });
}

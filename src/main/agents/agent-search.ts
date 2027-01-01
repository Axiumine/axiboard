// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The search of the ready agents for a session. It asks in the words of the user's request, so one that matches is
// enough: the agents with more of them come first, and a word of the name counts more than one of the role or the area.
// Pure.

import type { CatalogAgentRow, CatalogArea } from '../../../shared/src/agent-catalog';

/** What is looked at in an agent, or in a squad. */
type Searched = Pick<CatalogAgentRow, 'id' | 'name' | 'role' | 'area'>;

/** How many a search of the catalog gives a session. */
const MOST_FOUND = 20;
/** A shorter word is found only whole: "ui" is not in "builds". */
const SHORTEST_BEGINNING = 3;
/** Words of a request that say nothing of the agent it needs. */
const SAY_NOTHING: ReadonlySet<string> = new Set('a an and are agent agents can do does find for from get help i in is it look make me my need needs of on or our please some that the their them there these this to us use want we who with you your'.split(' '));

const wordsIn = (text: string): string[] =>
  text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

/** Without the "s" of many: "bugs" finds "bug", and the other way round. */
const singular = (word: string): string => (word.length > SHORTEST_BEGINNING ? word.replace(/s$/, '') : word);

const isIn = (word: string, words: readonly string[]): boolean => words.some((one) => (word.length < SHORTEST_BEGINNING ? one === word : one.startsWith(word)));

/** How well an agent answers: each word it has counts first, then where it has it. 0 for not at all. */
function scoreOf({ id, name, role }: Searched, area: string, words: readonly string[]): number {
  const places = [wordsIn(area), wordsIn(role), wordsIn(`${id} ${name}`)];
  const best = words.map((word) => places.findLastIndex((place) => isIn(word, place)) + 1);
  const matched = best.filter((place) => place > 0).length;
  return matched * (places.length * words.length + 1) + best.reduce((sum, place) => sum + place, 0);
}

/** The agents that have some word of `query`, the best first, in the order of the catalog when they are even. */
export function searchedAgents<Agent extends Searched>({ areas, agents }: { areas: readonly CatalogArea[]; agents: readonly Agent[] }, query: string): Agent[] {
  const words = [...new Set(wordsIn(query).filter((word) => !SAY_NOTHING.has(word)))].map(singular);
  if (!words.length) return agents.slice(0, MOST_FOUND);
  const nameOf = new Map(areas.map(({ id, name }) => [id, name]));
  return agents
    .map((agent) => ({ agent, score: scoreOf(agent, nameOf.get(agent.area) ?? '', words) }))
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, MOST_FOUND)
    .map(({ agent }) => agent);
}

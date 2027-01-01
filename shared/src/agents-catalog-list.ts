// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The lists of the agents: Catalog, with the ready ones by area and the user's own that never worked, and Used,
// where an agent comes the first time it works and stays with what it learns. Beside them are the Squads
// (agents-squads-text.ts). And the words said of them.
//
// Shared with the phone app: no DOM, no Node.

import type { AgentCatalogList, CatalogAgentRow } from './agent-catalog';
import type { AgentProfileRow } from './agent-profile';
import { AGENT_LIST_WORDS } from './agents-roster-list';
import { SQUADS_WORDS } from './agents-squads-text';

type AgentsListId = 'catalog' | 'used' | 'squads';

/** A place in the catalog: a ready agent, or the profile that was made of it and never worked. */
type CatalogEntry<Row> = { agent: CatalogAgentRow; row: null } | { agent: null; row: Row };

interface CatalogSection<Row> {
  id: string;
  name: string;
  entries: CatalogEntry<Row>[];
}

type Known = Pick<AgentProfileRow, 'name' | 'role' | 'status' | 'catalogId' | 'firstUsedAt'>;

/** The section of the user's own agents that never worked. */
const OWN_SECTION = 'own';

const isUsedAgent = ({ firstUsedAt }: Pick<AgentProfileRow, 'firstUsedAt'>): boolean => !!firstUsedAt;

/** The list an agent is in. One that is put away is with the used ones, whatever it did. */
const listOfAgent = (row: Pick<AgentProfileRow, 'status' | 'firstUsedAt'>): AgentsListId => (isUsedAgent(row) || row.status === 'archived' ? 'used' : 'catalog');

const usedAgents = <Row extends Known>(rows: readonly Row[]): Row[] => rows.filter((row) => listOfAgent(row) === 'used');

/** The list that opens before the user picks one: the used ones, once there are some. */
const firstList = (rows: readonly Known[]): AgentsListId => (rows.some(isUsedAgent) ? 'used' : 'catalog');

const wordsOf = (query: string): string[] => query.toLowerCase().split(/\s+/).filter(Boolean);

/** The ready agents that work already, each by the profile made of it. */
const usedIds = (rows: readonly Known[]): Set<string | null> => new Set(rows.filter(isUsedAgent).map(({ catalogId }) => catalogId));

/** The places of an area: each ready agent, or in its place the profiles of it that never worked; none once it is used. */
function entriesOf<Row extends Known>(agents: readonly CatalogAgentRow[], rows: readonly Row[]): CatalogEntry<Row>[] {
  const used = usedIds(rows);
  return agents.flatMap((agent): CatalogEntry<Row>[] => {
    if (used.has(agent.id)) return [];
    const made = rows.filter((row) => row.catalogId === agent.id);
    if (!made.length) return [{ agent, row: null }];
    return made.filter((row) => listOfAgent(row) === 'catalog').map((row) => ({ agent: null, row }));
  });
}

/** The Catalog list, with what has every word of `query` in its name, its role or its area. */
function catalogSections<Row extends Known>({ areas, agents }: AgentCatalogList, rows: readonly Row[], query: string): CatalogSection<Row>[] {
  const words = wordsOf(query);
  // With the user's own, one whose place in its area is gone: another profile of the same agent works already.
  const used = usedIds(rows);
  const placed = new Set(agents.map(({ id }) => id).filter((id) => !used.has(id)));
  const own = rows.filter((row) => listOfAgent(row) === 'catalog' && !placed.has(row.catalogId ?? ''));
  const sections: CatalogSection<Row>[] = [
    { id: OWN_SECTION, name: CATALOG_WORDS.own, entries: own.map((row) => ({ agent: null, row })) },
    ...areas.map(({ id, name }) => ({
      ...{ id, name },
      entries: entriesOf(
        agents.filter(({ area }) => area === id),
        rows,
      ),
    })),
  ];
  const isFound = (entry: CatalogEntry<Row>, area: string): boolean => {
    const { name, role } = entry.agent ?? entry.row;
    const text = `${name}\n${role}\n${area}`.toLowerCase();
    return words.every((word) => text.includes(word));
  };
  // The heading of the user's own is no area: a search does not find them by it.
  const areaOf = ({ id, name }: CatalogSection<Row>): string => (id === OWN_SECTION ? '' : name);
  return sections.map((section) => ({ ...section, entries: section.entries.filter((entry) => isFound(entry, areaOf(section))) })).filter(({ entries }) => entries.length > 0);
}

const countEntries = (sections: readonly { entries: readonly unknown[] }[]): number => sections.reduce((sum, { entries }) => sum + entries.length, 0);

/** Where the texts of an agent or a skill come from, in a line. */
const originText = ({ source, license }: { source: string; license: string }): string => (source ? `${source.replace('https://', '')} · ${license}` : 'Written for Axiboard');

const CATALOG_WORDS = {
  catalog: 'Catalog',
  used: 'Used',
  squads: 'Squads',
  own: 'Yours, not used yet',
  noneUsed: 'No agent has worked yet. Pick one in Catalog: the first time it works it comes here, with a memory of its own.',
  allUsed: 'Every ready agent has worked: they are all in Used.',
  noMatch: 'No agent of this list matches your search.',
  browse: 'Browse the catalog',
  fromCatalog: 'From the catalog…',
  chip: 'Ready to use',
  about: 'It has no memory yet. From its first session, or the first question it answers, it is with your used agents and learns on its own.',
  skills: 'Skills it comes with',
  noSkills: 'It comes with no skill: none was found that would help it.',
  instructions: 'Instructions',
  origin: 'Where it comes from',
  customize: 'Customize',
  customizeHint: 'Makes it yours, to change its instructions, skills and settings before it works',
} as const;

/** What there is to say when the list on screen has nothing to show. */
function nothingText(list: AgentsListId, isSearching: boolean, catalog: AgentCatalogList): string {
  if (list === 'squads') return isSearching ? SQUADS_WORDS.none : SQUADS_WORDS.about;
  if (isSearching) return CATALOG_WORDS.noMatch;
  if (list === 'used') return CATALOG_WORDS.noneUsed;
  return catalog.agents.length ? CATALOG_WORDS.allUsed : AGENT_LIST_WORDS.none;
}

/** An area is closed until it is opened; the user's own are few and start open. `toggled` are those switched. */
const isAreaOpen = (toggled: ReadonlySet<string>, id: string): boolean => toggled.has(id) !== (id === OWN_SECTION);

export type { AgentsListId, CatalogEntry, CatalogSection };
export { nothingText, isAreaOpen, OWN_SECTION, CATALOG_WORDS, isUsedAgent, listOfAgent, usedAgents, firstList, catalogSections, countEntries, originText };

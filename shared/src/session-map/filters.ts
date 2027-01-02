// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The filters of the session map. What a filter leaves out is dimmed or hidden, as chosen for each; a hidden card with others in
// sight under it leaves a mark, so a chain is never broken.
import { PLAIN_SEARCH, textMatcher, textSearchOf } from '../list-search';
import type { TextMatcher, TextSearch } from '../list-search';
import { ROW_STATE_WORDS } from '../session-state-word';
import { isList, isRecord } from '../is-record';
import { allOf, isAlone } from './tree';
import type { MapRoot } from './tree';
import type { MapNode } from './types';

const FILTER_KEYS = ['project', 'state', 'agent', 'cli', 'kind'] as const;
type FilterKey = (typeof FILTER_KEYS)[number];
type Leaves = FilterKey | 'query';

interface MapFilters {
  /** The values chosen in each filter; none for everything. */
  chosen: Readonly<Record<FilterKey, readonly string[]>>;
  /** The filters whose others are hidden; of the rest they are dimmed. */
  hides: readonly Leaves[];
  query: string;
  options: TextSearch;
  /** Whether the sessions with no link are in the map. */
  showsAlone: boolean;
}

const FILTER_WORDS: Readonly<Record<FilterKey, string>> = { project: 'Project', state: 'State', agent: 'Agent', cli: 'CLI', kind: 'Kind' };
const KINDS: readonly (readonly [string, string])[] = [
  ['session', 'Sessions'],
  ['question', 'Questions to agents'],
  ['file', 'Files'],
  ['document', 'Documents'],
  ['page', 'Pages'],
];

const NO_FILTERS: MapFilters = { chosen: { project: [], state: [], agent: [], cli: [], kind: [] }, hides: [], query: '', options: textSearchOf(PLAIN_SEARCH), showsAlone: false };

const isText = (value: unknown): value is string => typeof value === 'string';
const textsOf = (value: unknown): string[] => (isList(value) ? value.filter(isText) : []);
const isLeaves = (value: string): value is Leaves => value === 'query' || FILTER_KEYS.some((key) => key === value);

/** The choices kept from another time. What was searched is not among them. */
function savedFilters(saved: unknown): MapFilters {
  if (!isRecord(saved)) return NO_FILTERS;
  const chosen = isRecord(saved.chosen) ? saved.chosen : {};
  return {
    ...NO_FILTERS,
    chosen: { project: textsOf(chosen.project), state: textsOf(chosen.state), agent: textsOf(chosen.agent), cli: textsOf(chosen.cli), kind: textsOf(chosen.kind) },
    hides: textsOf(saved.hides).filter(isLeaves),
    showsAlone: saved.showsAlone === true,
  };
}

const agentOf = (node: MapNode) => (node.kind === 'question' ? node.question.agent : node.owner.agent);
/** An agent is known by its id, or by its name when it was deleted; '' for none. */
const agentKey = (agent: { id: string | null; name: string } | null): string => (agent ? (agent.id ?? agent.name) : '');

/** The card of the files left out is one of the files. */
function kindOf(node: MapNode): string {
  if (node.kind !== 'thing') return node.kind;
  return node.thing.kind === 'more' ? 'file' : node.thing.kind;
}

const VALUES: Readonly<Record<FilterKey, (node: MapNode) => string>> = {
  project: ({ owner }) => owner.project.id ?? '',
  state: ({ owner }) => owner.state,
  agent: (node) => agentKey(agentOf(node)),
  cli: (node) => (node.kind === 'question' ? node.question.cli : node.owner.cli),
  kind: kindOf,
};

interface FilterChoice {
  value: string;
  name: string;
}

const named = (key: FilterKey, node: MapNode): string => {
  if (key === 'project') return node.owner.project.name;
  if (key === 'agent') return agentOf(node)?.name ?? 'No agent';
  return VALUES[key](node);
};

/** What each filter can choose among what is in the map. Of the CLIs the value is the name: who draws them has their words. */
function filterChoices(roots: readonly MapRoot[]): Readonly<Record<FilterKey, readonly FilterChoice[]>> {
  const nodes = roots.flatMap(({ node }) => allOf(node));
  const found = (key: FilterKey): FilterChoice[] => {
    const names = new Map(nodes.map((node) => [VALUES[key](node), named(key, node)]));
    return [...names].map(([value, name]) => ({ value, name })).sort((a, b) => Number(a.value === '') - Number(b.value === '') || a.name.localeCompare(b.name));
  };
  const those = (list: readonly (readonly [string, string])[]): FilterChoice[] => list.map(([value, name]) => ({ value, name }));
  return { project: found('project'), state: those(Object.entries(ROW_STATE_WORDS)), agent: found('agent'), cli: found('cli'), kind: those(KINDS) };
}

const wordsOf = (node: MapNode): string[] => {
  if (node.kind === 'thing') return [node.thing.name, node.thing.place];
  if (node.kind === 'question') return [node.question.text, node.question.agent.name];
  const { title, project, track, agent, squad } = node.owner;
  return [title, project.name, track ?? '', agent?.name ?? '', squad ?? ''];
};

/** A card as it is in sight: dimmed, or the mark of a hidden one. */
interface SeenNode {
  node: MapNode;
  isVeiled: boolean;
  isDimmed: boolean;
  children: SeenNode[];
}
interface SeenRoot {
  seen: SeenNode;
  isLost: boolean;
}
interface SeenMap {
  roots: SeenRoot[];
  dimmed: number;
  hidden: number;
  /** Why the text is not searched: no regular expression. */
  error: string | null;
}

function leftOutBy(node: MapNode, { chosen }: MapFilters, matches: TextMatcher | null): Leaves[] {
  const keys: Leaves[] = FILTER_KEYS.filter((key) => chosen[key].length > 0 && !chosen[key].includes(VALUES[key](node)));
  return matches && !wordsOf(node).some(matches) ? [...keys, 'query'] : keys;
}

/** The map with its filters. */
function seenMap(roots: readonly MapRoot[], filters: MapFilters): SeenMap {
  const { matches, error } = filters.query.trim() ? textMatcher(filters.query.trim(), filters.options) : { matches: null, error: null };
  const told = { dimmed: 0, hidden: 0 };
  const look = (node: MapNode): SeenNode | null => {
    const children = node.children.map(look).filter((child) => child !== null);
    const out = leftOutBy(node, filters, matches);
    const isVeiled = out.some((key) => filters.hides.includes(key));
    const isDimmed = !isVeiled && out.length > 0;
    told.hidden += Number(isVeiled);
    told.dimmed += Number(isDimmed);
    return isVeiled && !children.length ? null : { node, isVeiled, isDimmed, children };
  };
  const seen: SeenRoot[] = [];
  for (const root of roots) {
    if (!filters.showsAlone && isAlone(root)) continue;
    const top = look(root.node);
    if (top) seen.push({ seen: top, isLost: root.isLost });
  }
  return { roots: seen, ...told, error };
}

/** Whether anything is left out by choice. */
const isFiltering = ({ chosen, query }: MapFilters): boolean => query.trim() !== '' || FILTER_KEYS.some((key) => chosen[key].length > 0);

export { FILTER_KEYS, FILTER_WORDS, NO_FILTERS, filterChoices, isFiltering, savedFilters, seenMap };
export type { FilterChoice, FilterKey, Leaves, MapFilters, SeenMap, SeenNode, SeenRoot };

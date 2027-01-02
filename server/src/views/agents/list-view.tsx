// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The agents, laid out as the desktop's tab: Catalog, Used (with those on a schedule apart and the archived ones
// closed) and Squads, each with how many the search finds.
import type { AgentCatalogList } from '@axiboard/shared/agent-catalog';
import type { AgentProfileRow } from '@axiboard/shared/agent-profile';
import { catalogSections, CATALOG_WORDS, countEntries, firstList, nothingText, usedAgents, type AgentsListId, type CatalogSection } from '@axiboard/shared/agents-catalog-list';
import { matchingAgents, orderedAgents } from '@axiboard/shared/agents-roster-list';
import { matchingSquads } from '@axiboard/shared/agents-squads-text';
import { useState, type ReactNode } from 'react';
import { useOrder } from '../../ui/orders';
import type { KeyBinding, ViewProps } from '../../ui/contract';
import { useKeys, useShell } from '../../ui/hooks';
import { Message, State, Tabs } from '../../ui/kit';
import { useLiveSessions } from '../../ui/live-sessions';
import { preference, usePreference } from '../../ui/preferences';
import { useAgents } from './data';
import { FindLine, findKeys, useFind, type Find } from './find-line';
import { newAgentMenu } from './new-menu';
import { catalogRows, isPassed, usedRows, type Folding, type RosterRow } from './roster';
import { NO_CATALOG, useCatalog, useDrawers, useSquads } from './roster-data';
import { openRow, rowKeys, type RowDeps } from './roster-keys';
import { agentsDoing } from './agents-doing';
import { RosterList } from './roster-list';
import { SquadsList } from './squads-list';

const LISTS: readonly AgentsListId[] = ['catalog', 'used', 'squads'];
const ORDERS = ['recent', 'name', 'yours'] as const;
type Order = (typeof ORDERS)[number];
const ORDER_WORDS: Readonly<Record<Order, string>> = { recent: 'Recent first', name: 'By name', yours: 'Your order' };
const NEXT_ORDER: Readonly<Record<Order, Order>> = { recent: 'name', name: 'yours', yours: 'recent' };
const NEXT_LIST: Readonly<Record<AgentsListId, AgentsListId>> = { catalog: 'used', used: 'squads', squads: 'catalog' };
const LIST_BEFORE: Readonly<Record<AgentsListId, AgentsListId>> = { catalog: 'squads', used: 'catalog', squads: 'used' };

const PICKED = preference<AgentsListId | null>('agentsList', null, (stored) => LISTS.find((one) => one === stored));
const ORDER = preference<Order>('agentsOrder', 'recent', (stored) => ORDERS.find((one) => one === stored));

interface PaneProps {
  readonly rows: readonly RosterRow[];
  readonly deps: Omit<RowDeps, 'toggleDrawer' | 'toggleFold' | 'projects'>;
  readonly drawers: { readonly toggle: (id: string) => void };
  readonly toggleFold: (id: string) => void;
  readonly focused: boolean;
  readonly empty: string;
}

/** The Used list, or the Catalog one. */
function Pane({ rows, deps, drawers, toggleFold, focused, empty }: PaneProps): ReactNode {
  const store = useLiveSessions();
  const { projects } = store;
  const [selected, setSelected] = useState<string | null>(null);
  const all: RowDeps = { ...deps, projects, toggleDrawer: drawers.toggle, toggleFold };
  const current = rows.find((row) => row.key === selected) ?? rows.find((row) => !isPassed(row));
  useKeys(focused, rowKeys(all, current));
  const names = new Map(projects.map((project) => [project.id, project.name]));
  return <RosterList rows={rows} focused={focused} projects={names} doing={agentsDoing(store)} empty={empty} onSelect={(row) => setSelected(row.key)} onOpen={(row) => openRow(all, row)} />;
}

/** What the lists hold for the search that is on. */
function listsOf(agents: readonly AgentProfileRow[], catalog: AgentCatalogList, query: string): { used: AgentProfileRow[]; sections: CatalogSection<AgentProfileRow>[] } {
  return { used: usedAgents(matchingAgents(agents, query)), sections: catalogSections(catalog, agents, query) };
}

function useViewKeys(focused: boolean, { find, picked, create }: { find: Find; picked: PickedList; create: (() => void) | null }): void {
  const { navigation } = useShell();
  const [order, setOrder] = usePreference(ORDER);
  const made = create ? [{ key: 'n', label: 'new', run: create }] : [];
  const keys: KeyBinding[] = [
    ...made,
    ...findKeys(find),
    { key: '[', label: 'list', run: () => picked.show(LIST_BEFORE[picked.list]) },
    { key: ']', label: 'list', run: () => picked.show(NEXT_LIST[picked.list]) },
    { key: 'o', label: 'order', run: () => setOrder(NEXT_ORDER[order]) },
    { key: 'm', label: 'agents & squads', run: () => navigation.open('agents.settings', {}) },
  ];
  useKeys(focused, keys);
}

interface PickedList {
  readonly list: AgentsListId;
  readonly show: (list: AgentsListId) => void;
}

/** The list on screen: the one the user picked, or the one that has something. */
function usePickedList(agents: readonly AgentProfileRow[]): PickedList {
  const [picked, show] = usePreference(PICKED);
  return { list: picked ?? firstList(agents), show };
}

function ListTabs({ picked, counts }: Readonly<{ picked: PickedList; counts: Readonly<Record<AgentsListId, number>> }>): ReactNode {
  const show = (id: string): void => {
    for (const list of LISTS.filter((one) => one === id)) picked.show(list);
  };
  return <Tabs tabs={LISTS.map((id) => ({ id, title: `${CATALOG_WORDS[id]} ${counts[id]}` }))} active={picked.list} onChange={show} />;
}

function useFolds(): { toggled: ReadonlySet<string>; toggle: (id: string) => void } {
  const [toggled, setToggled] = useState<ReadonlySet<string>>(new Set());
  const toggle = (id: string): void =>
    setToggled((was) => {
      const next = new Set(was);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  return { toggled, toggle };
}

function Body({ agents, focused, reload, focusOn }: Readonly<{ agents: readonly AgentProfileRow[]; focused: boolean; reload: () => void; focusOn: ViewProps['target']['focusOn'] }>): ReactNode {
  const { link, dialogs, navigation } = useShell();
  const [order] = usePreference(ORDER);
  const picked = usePickedList(agents);
  const { list, show } = picked;
  const find = useFind();
  const catalog = useCatalog().data ?? NO_CATALOG;
  const squads = useSquads();
  const drawers = useDrawers();
  const folds = useFolds();
  const ordered = order === 'yours' ? agents : orderedAgents(agents, order);
  const { used, sections } = listsOf(ordered, catalog, find.query);
  const counts = { catalog: countEntries(sections), used: used.length, squads: matchingSquads(squads.data?.squads ?? [], find.query).length };
  const deps = { link, dialogs, navigation, reload, agents, movable: order === 'yours' };
  const create = list === 'squads' ? null : () => void newAgentMenu(deps, () => show('catalog'));
  // "New agent" of the palette.
  useOrder(focusOn, 'new', true, () => void newAgentMenu(deps, () => show('catalog')));
  const live = focused && !find.typing;
  useViewKeys(live, { find, picked, create });
  const folding: Folding = { toggled: folds.toggled, drawers: drawers.drawers, searching: find.query.trim() !== '' };
  const rows = list === 'used' ? usedRows(used, folding) : catalogRows(sections, folding);
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <ListTabs picked={picked} counts={counts} />
      <Message text={ORDER_WORDS[order]} />
      <FindLine find={find} focused={focused} />
      {list === 'squads' ? <SquadsList squads={squads} query={find.query} focused={live} /> : <Pane key={list} rows={rows} deps={deps} drawers={drawers} toggleFold={folds.toggle} focused={live} empty={nothingText(list, folding.searching, catalog)} />}
    </box>
  );
}

export function AgentsView({ target, focused }: ViewProps): ReactNode {
  const loaded = useAgents();
  return <State of={loaded}>{(agents) => <Body agents={agents} focused={focused} reload={loaded.reload} focusOn={target.focusOn} />}</State>;
}

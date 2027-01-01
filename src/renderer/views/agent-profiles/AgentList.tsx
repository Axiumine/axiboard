// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The lists of the Agents tab: New agent, then Catalog (CatalogList.tsx), Used, with those on a schedule apart and the
// archived ones closed, or Squads (SquadsList.tsx). It is also what keeps the list read (agents-store) and the number on the tab's icon.
import { useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import { catalogIdOf, catalogRef, type AgentCatalogList } from '../../../../shared/src/agent-catalog';
import type { AgentProfileRow } from '../../../../shared/src/agent-profile';
import { CATALOG_WORDS, catalogSections, countEntries, listOfAgent, usedAgents, type AgentsListId, type CatalogSection } from '../../../../shared/src/agents-catalog-list';
import { AGENT_LIST_WORDS, matchingAgents, orderedAgents } from '../../../../shared/src/agents-roster-list';
import { matchingSquads } from '../../../../shared/src/agents-squads-text';
import { useValue } from '../../state/useStore';
import { Icon } from '../../ui/Icon';
import { PICONS } from '../../ui/icons';
import { setTabFigure } from '../sidebar/tab-figures';
import { showNewAgentMenu } from './agent-changes';
import { AgentEntry } from './AgentRow';
import { loadAgents, useAgentsSync } from './agents-store';
import { CatalogList } from './CatalogList';
import { agentCatalog, agentsList, isPicked, listShown, loadCatalog, showList } from './catalog-state';
import { useDrawers, type Drawers } from './drawers';
import { SquadsList } from './SquadsList';
import { squadsData, useSquadsSync } from './squads-store';
import { agentsData, agentsOrder, agentsQuery, selectedAgentId, type AgentsOrder } from './agents-view-state';

/** The first one the sections show: the active ones, those on a schedule after the others. */
function firstShown(rows: readonly AgentProfileRow[]): string | null {
  const active = rows.filter((row) => row.status === 'active');
  return (active.find((row) => !row.scheduled) ?? active[0])?.id ?? null;
}

/** The list what is picked is in; null for one that is in none. */
function listOfPicked(picked: string | null, row: AgentProfileRow | undefined): AgentsListId | null {
  if (row) return listOfAgent(row);
  return picked !== null && catalogIdOf(picked) !== null ? 'catalog' : null;
}

/**
 * The list goes where the agent on screen is: another one was picked somewhere else, or this one worked for the first
 * time, and from then on its page is its own and no longer the catalog's.
 */
function useFollowPicked(rows: readonly AgentProfileRow[]): void {
  const selected = useValue(selectedAgentId);
  const row = rows.find((one) => isPicked(selected, one));
  const list = listOfPicked(selected, row);
  const id = row?.id;
  useEffect(() => {
    if (list === null) return;
    showList(list);
    if (list === 'used' && id !== undefined) selectedAgentId.set(id);
  }, [selected, list, id]);
}

/** The agent on screen: the first of the used ones until one is picked, or when the one picked is gone. */
function useSelection(rows: readonly AgentProfileRow[], order: AgentsOrder, catalog: AgentCatalogList): string | null {
  const selected = useValue(selectedAgentId);
  const list = listShown(useValue(agentsList), rows);
  useFollowPicked(rows);
  useEffect(() => {
    const isThere = rows.some((row) => isPicked(selected, row)) || catalog.agents.some(({ id }) => catalogRef(id) === selected);
    // Read again here: following what is picked may have changed the list a moment ago ("From the catalog…").
    if (!isThere) selectedAgentId.set(listShown(agentsList.get(), rows) === 'used' ? firstShown(orderedAgents(usedAgents(rows), order)) : null);
  }, [rows, order, selected, catalog, list]);
  return selected;
}

interface SectionProps {
  rows: readonly AgentProfileRow[];
  selected: string | null;
  drawers: Drawers;
}

function Entries({ rows, selected, drawers }: Readonly<SectionProps>): ReactElement {
  return (
    <>
      {rows.map((agent) => (
        <AgentEntry key={agent.id} agent={agent} isSelected={agent.id === selected} isOpen={drawers.isOpen(agent.id)} onToggle={() => drawers.toggle(agent.id)} />
      ))}
    </>
  );
}

function Section({ title, ...props }: Readonly<SectionProps & { title: string }>): ReactElement | null {
  if (!props.rows.length) return null;
  return (
    <>
      <div className="proj-section">{title}</div>
      <Entries {...props} />
    </>
  );
}

/** Closed until it is opened, or a search finds something in it. */
function Archived({ isSearching, ...props }: Readonly<SectionProps & { isSearching: boolean }>): ReactElement | null {
  const [isOpen, setOpen] = useState(false);
  if (!props.rows.length) return null;
  const shows = isOpen || isSearching;
  return (
    <>
      <button type="button" className={`proj-section proj-section--toggle agp-archived${shows ? ' open' : ''}`} aria-expanded={shows} onClick={() => setOpen(!isOpen)}>
        <Icon svg={PICONS.chevronRight(10)} />
        {AGENT_LIST_WORDS.archived} <span className="pane-sec-count">{props.rows.length}</span>
      </button>
      {shows ? <Entries {...props} /> : null}
    </>
  );
}

function UsedSections({ rows, selected, drawers, isSearching }: Readonly<SectionProps & { isSearching: boolean }>): ReactElement {
  const active = rows.filter((row) => row.status === 'active');
  const shared = { selected, drawers };
  return (
    <>
      <Section title={AGENT_LIST_WORDS.yours} rows={active.filter((row) => !row.scheduled)} {...shared} />
      <Section title={AGENT_LIST_WORDS.scheduled} rows={active.filter((row) => row.scheduled)} {...shared} />
      <Archived rows={rows.filter((row) => row.status === 'archived')} isSearching={isSearching} {...shared} />
    </>
  );
}

function ListTab({ id, list, count }: Readonly<{ id: AgentsListId; list: AgentsListId; count: number }>): ReactElement {
  return (
    <button type="button" role="tab" id={`agents-list-tab-${id}`} aria-controls="agents-list-panel" className={`agp-list-tab${id === list ? ' active' : ''}`} aria-selected={id === list} data-agents-list={id} onClick={() => showList(id)}>
      {CATALOG_WORDS[id]} <span className="pane-sec-count">{count}</span>
    </button>
  );
}

/** What there is to say when the list on screen has nothing to show. */
function nothingText(list: AgentsListId, isSearching: boolean, catalog: AgentCatalogList): string {
  if (isSearching) return CATALOG_WORDS.noMatch;
  if (list === 'used') return CATALOG_WORDS.noneUsed;
  return catalog.agents.length ? CATALOG_WORDS.allUsed : AGENT_LIST_WORDS.none;
}

interface AgentsOfProps extends Omit<SectionProps, 'rows'> {
  list: AgentsListId;
  used: readonly AgentProfileRow[];
  sections: readonly CatalogSection<AgentProfileRow>[];
  catalog: AgentCatalogList;
  isSearching: boolean;
}

/** The Used list, or the Catalog one. */
function AgentsOf({ list, used, sections, catalog, ...shared }: Readonly<AgentsOfProps>): ReactElement {
  const isEmpty = list === 'used' ? !used.length : !sections.length;
  if (isEmpty) return <div className="plans-empty">{nothingText(list, shared.isSearching, catalog)}</div>;
  return list === 'used' ? <UsedSections rows={used} {...shared} /> : <CatalogList sections={sections} {...shared} />;
}

/** The lists, each with how many of it the search finds, and the one that is picked. */
function Lists({ rows, catalog }: Readonly<{ rows: readonly AgentProfileRow[]; catalog: AgentCatalogList }>): ReactElement {
  const query = useValue(agentsQuery);
  const order = useValue(agentsOrder);
  const list = listShown(useValue(agentsList), rows);
  const drawers = useDrawers();
  const selected = useSelection(rows, order, catalog);
  const ordered = orderedAgents(rows, order);
  const used = usedAgents(matchingAgents(ordered, query));
  const sections = catalogSections(catalog, ordered, query);
  const shared = { selected, drawers, isSearching: !!query.trim() };
  const squads = matchingSquads(useValue(squadsData).state?.squads ?? [], query);
  return (
    <>
      <div className="agp-lists">
        <div className="list-seg" role="tablist" aria-label="Agents">
          <ListTab id="catalog" list={list} count={countEntries(sections)} />
          <ListTab id="used" list={list} count={used.length} />
          <ListTab id="squads" list={list} count={squads.length} />
        </div>
      </div>
      <div className="agp-list" id="agents-list-panel" role="tabpanel" aria-labelledby={`agents-list-tab-${list}`}>
        {list === 'squads' ? <SquadsList squads={squads} {...shared} /> : <AgentsOf list={list} used={used} sections={sections} catalog={catalog} {...shared} />}
      </div>
    </>
  );
}

/** Reading, or not read; else the lists. */
function ListBody(): ReactElement {
  const { status, rows, error } = useValue(agentsData);
  const catalog = useValue(agentCatalog);
  if (status === 'error') {
    return (
      <div className="plans-empty" role="alert">
        {AGENT_LIST_WORDS.unread} {error}
        <button type="button" className="ws-btn ws-btn--sm agp-retry" onClick={() => void loadAgents()}>
          Retry
        </button>
      </div>
    );
  }
  if (status === 'loading' || catalog === null) return <div className="plans-empty">{AGENT_LIST_WORDS.loading}</div>;
  return <Lists rows={rows} catalog={catalog} />;
}

export function AgentList(): ReactElement {
  useAgentsSync();
  useSquadsSync();
  useEffect(() => {
    void loadCatalog();
  }, []);
  const { rows } = useValue(agentsData);
  const active = rows.filter((row) => row.status === 'active').length;
  useEffect(() => setTabFigure('agents', active || ''), [active]);
  return (
    <>
      <div className="proj-toolbar">
        <button type="button" className="proj-new-btn agp-new-agent" aria-haspopup="menu" onClick={(event) => void showNewAgentMenu(event.currentTarget)}>
          <Icon svg={PICONS.plus(12)} /> New agent
        </button>
      </div>
      <ListBody />
    </>
  );
}

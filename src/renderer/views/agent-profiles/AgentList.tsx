// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The list of the Agents tab: New agent, then the agents, those on a schedule apart and the archived ones closed. It
// is also what keeps the list read (agents-store) and the number on the tab's icon.
import { useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import type { AgentProfileRow } from '../../../../shared/src/agent-profile';
import { useValue } from '../../state/useStore';
import { Icon } from '../../ui/Icon';
import { PICONS } from '../../ui/icons';
import { setTabFigure } from '../sidebar/tab-figures';
import { showNewAgentMenu } from './agent-changes';
import { AgentEntry } from './AgentRow';
import { loadAgents, useAgentsSync } from './agents-store';
import { agentsData, agentsOrder, agentsQuery, selectedAgentId, type AgentsOrder } from './agents-view-state';

/** The agents the search keeps: by name or by what they are for. */
function matching(rows: readonly AgentProfileRow[], query: string): readonly AgentProfileRow[] {
  const wanted = query.trim().toLowerCase();
  return wanted ? rows.filter((row) => `${row.name}\n${row.role}`.toLowerCase().includes(wanted)) : rows;
}

/** Recent: the working ones first, then the last changed. */
function ordered(rows: readonly AgentProfileRow[], order: AgentsOrder): AgentProfileRow[] {
  const byName = (a: AgentProfileRow, b: AgentProfileRow): number => a.name.localeCompare(b.name);
  if (order === 'name') return [...rows].sort(byName);
  const open = (row: AgentProfileRow): number => Number(row.figures.running + row.figures.attention > 0);
  return [...rows].sort((a, b) => open(b) - open(a) || b.updatedAt.localeCompare(a.updatedAt) || byName(a, b));
}

/** The first one the sections show: the active ones, those on a schedule after the others. */
function firstShown(rows: readonly AgentProfileRow[]): string | null {
  const active = rows.filter((row) => row.status === 'active');
  return (active.find((row) => !row.scheduled) ?? active[0])?.id ?? null;
}

/** The agent on screen: the first of the list until one is picked, or when the one picked is gone. */
function useSelection(rows: readonly AgentProfileRow[], order: AgentsOrder, isReady: boolean): string | null {
  const selected = useValue(selectedAgentId);
  useEffect(() => {
    if (!isReady || rows.some((row) => row.id === selected)) return;
    selectedAgentId.set(firstShown(ordered(rows, order)));
  }, [rows, order, isReady, selected]);
  return selected;
}

interface Drawers {
  isOpen: (id: string) => boolean;
  toggle: (id: string) => void;
}

function useDrawers(): Drawers {
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const toggle = (id: string): void => {
    setOpen((now) => {
      const next = new Set(now);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  };
  return { isOpen: (id) => open.has(id), toggle };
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
        Archived <span className="pane-sec-count">{props.rows.length}</span>
      </button>
      {shows ? <Entries {...props} /> : null}
    </>
  );
}

function Sections({ rows, selected, isSearching }: Readonly<{ rows: readonly AgentProfileRow[]; selected: string | null; isSearching: boolean }>): ReactElement {
  const drawers = useDrawers();
  const active = rows.filter((row) => row.status === 'active');
  const shared = { selected, drawers };
  return (
    <>
      <Section title="Your agents" rows={active.filter((row) => !row.scheduled)} {...shared} />
      <Section title="On a schedule" rows={active.filter((row) => row.scheduled)} {...shared} />
      <Archived rows={rows.filter((row) => row.status === 'archived')} isSearching={isSearching} {...shared} />
    </>
  );
}

/** Reading, not read, none yet, or none that the search finds; else the sections. */
function ListBody(): ReactElement {
  const { status, rows, error } = useValue(agentsData);
  const query = useValue(agentsQuery);
  const order = useValue(agentsOrder);
  const selected = useSelection(rows, order, status === 'ready');
  if (status === 'loading') return <div className="plans-empty">Loading agents…</div>;
  if (status === 'error') {
    return (
      <div className="plans-empty" role="alert">
        The agents could not be read. {error}
        <button type="button" className="ws-btn ws-btn--sm agp-retry" onClick={() => void loadAgents()}>
          Retry
        </button>
      </div>
    );
  }
  if (!rows.length) return <div className="plans-empty">No agent yet. An agent is a role you give Claude Code, Codex or OpenCode: its instructions, model and permissions.</div>;
  const found = ordered(matching(rows, query), order);
  if (!found.length) return <div className="plans-empty">No agent matches your search.</div>;
  return <Sections rows={found} selected={selected} isSearching={!!query.trim()} />;
}

export function AgentList(): ReactElement {
  useAgentsSync();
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
      <div className="agp-list">
        <ListBody />
      </div>
    </>
  );
}

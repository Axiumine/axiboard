// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Used and Catalog lists of the agents as rows, as the desktop lays them out: headings, areas that fold, and under
// an agent's row its last sessions.
import { catalogRef, type CatalogAgentRow } from '@axiboard/shared/agent-catalog';
import type { AgentProfileRow, AgentSessionRow } from '@axiboard/shared/agent-profile';
import { isAreaOpen, type CatalogSection } from '@axiboard/shared/agents-catalog-list';
import { AGENT_LIST_WORDS } from '@axiboard/shared/agents-roster-list';

/** What is under an agent whose sessions were asked for. */
export type Drawer = { readonly rows: readonly AgentSessionRow[]; readonly total: number } | { readonly error: string } | 'reading';

export type RosterRow =
  | { readonly kind: 'heading'; readonly key: string; readonly title: string }
  | { readonly kind: 'note'; readonly key: string; readonly text: string }
  | { readonly kind: 'fold'; readonly key: string; readonly id: string; readonly title: string; readonly count: number; readonly open: boolean }
  | { readonly kind: 'agent'; readonly key: string; readonly agent: AgentProfileRow; readonly open: boolean }
  | { readonly kind: 'ready'; readonly key: string; readonly agent: CatalogAgentRow }
  | { readonly kind: 'session'; readonly key: string; readonly session: AgentSessionRow }
  | { readonly kind: 'more'; readonly key: string; readonly agentId: string; readonly total: number };

export interface Folding {
  /** The areas and the archive that were switched from how they start. */
  readonly toggled: ReadonlySet<string>;
  readonly drawers: ReadonlyMap<string, Drawer>;
  /** A search is on: everything it finds shows. */
  readonly searching: boolean;
}

/** How many of its last sessions show under an agent, as the desktop's drawer. */
const IN_DRAWER = 3;
const ARCHIVE = ':archived';

const note = (key: string, text: string): RosterRow => ({ kind: 'note', key: `note:${key}`, text });

function drawerRows(agentId: string, drawer: Drawer): RosterRow[] {
  if (drawer === 'reading') return [note(agentId, 'Reading…')];
  if ('error' in drawer) return [note(agentId, drawer.error)];
  if (!drawer.total) return [note(agentId, 'No session yet.')];
  const rows = drawer.rows.slice(0, IN_DRAWER).map((session): RosterRow => ({ kind: 'session', key: `session:${agentId}:${session.sessionId}`, session }));
  return drawer.total > IN_DRAWER ? [...rows, { kind: 'more', key: `more:${agentId}`, agentId, total: drawer.total }] : rows;
}

function entry(agent: AgentProfileRow, { drawers }: Folding): RosterRow[] {
  const drawer = drawers.get(agent.id);
  const row: RosterRow = { kind: 'agent', key: agent.id, agent, open: drawer !== undefined };
  return drawer === undefined ? [row] : [row, ...drawerRows(agent.id, drawer)];
}

function headed(title: string, agents: readonly AgentProfileRow[], folding: Folding): RosterRow[] {
  return agents.length ? [{ kind: 'heading', key: `heading:${title}`, title }, ...agents.flatMap((agent) => entry(agent, folding))] : [];
}

/** Those on a schedule apart from the others, and the archived ones closed. */
export function usedRows(used: readonly AgentProfileRow[], folding: Folding): RosterRow[] {
  const active = used.filter((agent) => agent.status === 'active');
  const archived = used.filter((agent) => agent.status === 'archived');
  const open = folding.searching || folding.toggled.has(ARCHIVE);
  const fold: RosterRow = { kind: 'fold', key: ARCHIVE, id: ARCHIVE, title: AGENT_LIST_WORDS.archived, count: archived.length, open };
  return [
    ...headed(
      AGENT_LIST_WORDS.yours,
      active.filter((agent) => !agent.scheduled),
      folding,
    ),
    ...headed(
      AGENT_LIST_WORDS.scheduled,
      active.filter((agent) => agent.scheduled),
      folding,
    ),
    ...(archived.length ? [fold, ...(open ? archived.flatMap((agent) => entry(agent, folding)) : [])] : []),
  ];
}

export function catalogRows(sections: readonly CatalogSection<AgentProfileRow>[], folding: Folding): RosterRow[] {
  return sections.flatMap(({ id, name, entries }): RosterRow[] => {
    const open = folding.searching || isAreaOpen(folding.toggled, id);
    const fold: RosterRow = { kind: 'fold', key: `area:${id}`, id, title: name, count: entries.length, open };
    if (!open) return [fold];
    return [fold, ...entries.flatMap((one): RosterRow[] => (one.row ? entry(one.row, folding) : [{ kind: 'ready', key: catalogRef(one.agent.id), agent: one.agent }]))];
  });
}

/** Whether the cursor stops on it: a heading and a note are only read. */
export const isPassed = ({ kind }: RosterRow): boolean => kind === 'heading' || kind === 'note';

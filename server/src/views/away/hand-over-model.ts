// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Hand over tonight" as the rows of one list: to whom, where, from when to when and how many at once, then the open
// todos and plan items, each ticked or not.
import type { AgentProfileRow } from '@axiboard/shared/agent-profile';
import { AWAY_WORDS } from '@axiboard/shared/agents-away-unattended';
import type { Project } from '@axiboard/shared/remote/dto';
import type { HandOverChoice, HandOverChoices, UnattendedSettings } from '@axiboard/shared/remote/dto-agents-unattended';
import type { ListRow } from '../../ui/kit';
import { line } from './model';

/** The most tasks of one hand over, as the computer takes them (src/main/agents/night-choices.ts). */
export const MOST_ITEMS = 20;
export const MOST_PARALLEL = 6;

/** What there is to choose among, once read. */
export interface Offered {
  readonly projects: readonly Project[];
  readonly agents: readonly AgentProfileRow[];
  readonly settings: UnattendedSettings;
}

export interface Draft {
  /** '' for the first. */
  readonly projectId: string;
  /** '' for the first of the project. */
  readonly repository: string;
  /** '' for the first. */
  readonly profileId: string;
  readonly from: string;
  readonly to: string;
  readonly parallel: number;
  /** null until a row is ticked: then the entry the view was opened from is the one chosen. */
  readonly picked: ReadonlySet<string> | null;
}

export type FieldId = 'project' | 'repository' | 'agent' | 'from' | 'to' | 'parallel';

export type HandOverRow =
  | { readonly kind: 'field'; readonly id: FieldId; readonly title: string; readonly value: string }
  | { readonly kind: 'go'; readonly id: 'go'; readonly count: number }
  | { readonly kind: 'heading'; readonly id: 'heading' | 'none'; readonly title: string }
  | { readonly kind: 'entry'; readonly id: string; readonly entry: HandOverChoice; readonly chosen: boolean };

/** The ticked entries that can still be chosen. */
export function chosenOf(picked: Draft['picked'], entries: readonly HandOverChoice[], opened: string): HandOverChoice[] {
  const open = entries.filter((entry) => !entry.taken);
  if (picked) return open.filter((entry) => picked.has(entry.id));
  return open.filter((entry) => entry.text === opened).slice(0, 1);
}

export function toggled(chosen: readonly HandOverChoice[], id: string): ReadonlySet<string> {
  const next = new Set(chosen.map((entry) => entry.id));
  if (!next.delete(id)) next.add(id);
  return next;
}

export interface Shown {
  readonly draft: Draft;
  readonly project: Project;
  readonly agent: AgentProfileRow;
  readonly repositories: HandOverChoices['repositories'];
  readonly entries: readonly HandOverChoice[];
  readonly chosen: readonly HandOverChoice[];
  /** Why there is nothing to choose, or ''. */
  readonly why: string;
}

function fieldRows({ draft, project, agent, repositories }: Shown): HandOverRow[] {
  const field = (id: FieldId, title: string, value: string): HandOverRow => ({ kind: 'field', id, title, value });
  const repository = repositories.filter((one) => !draft.repository || one.path === draft.repository).slice(0, 1);
  return [
    field('project', 'Project', project.name),
    ...(repositories.length > 1 ? repository.map((one) => field('repository', 'Repository', one.name)) : []),
    field('agent', 'Agent', agent.name),
    field('from', AWAY_WORDS.startAt, draft.from),
    field('to', AWAY_WORDS.notAfter, draft.to),
    field('parallel', AWAY_WORDS.atOnce, String(draft.parallel)),
  ];
}

export function handOverRows(shown: Shown): HandOverRow[] {
  const { entries, chosen, why } = shown;
  const ticked = new Set(chosen.map((entry) => entry.id));
  const list = entries.map((entry): HandOverRow => ({ kind: 'entry', id: `entry:${entry.id}`, entry, chosen: ticked.has(entry.id) }));
  const none: HandOverRow = { kind: 'heading', id: 'none', title: why || AWAY_WORDS.noChoice };
  return [...fieldRows(shown), { kind: 'go', id: 'go', count: chosen.length }, { kind: 'heading', id: 'heading', title: 'Todos and plan items' }, ...(list.length ? list : [none])];
}

function entryRow(entry: HandOverChoice, chosen: boolean): ListRow {
  const detail = [entry.phase ?? 'Todo', entry.taken].filter(Boolean).join(' · ');
  const title = line(entry.text);
  if (entry.taken) return { title, detail: line(detail), mark: '[-]', tone: 'muted' };
  return { title, detail: line(detail), mark: chosen ? '[x]' : '[ ]', tone: chosen ? 'accent' : 'muted' };
}

export function handOverRow(row: HandOverRow): ListRow {
  if (row.kind === 'field') return { title: `${row.title}: ${line(row.value)}` };
  if (row.kind === 'go') return { title: `${AWAY_WORDS.handOverButton} (${row.count} chosen), ctrl+s`, mark: '▶', tone: 'accent' };
  if (row.kind === 'heading') return { title: line(row.title), tone: 'muted' };
  return entryRow(row.entry, row.chosen);
}

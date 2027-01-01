// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Projects list: grouped as the desktop's sidebar, each with its state, its picture as text and its numbers.
import { moveId } from '@axiboard/shared/pinned-order';
import { groupProjects, projectRowStats, projectSessions, rollupState } from '@axiboard/shared/project-groups';
import type { LiveState, Project, ProjectPlan } from '@axiboard/shared/remote/dto';
import type { Notices } from '@axiboard/shared/session-rows';
import { snoozeWakeDescription } from '@axiboard/shared/snooze';
import type { ListRow } from '../../ui/kit';
import { markOf } from './list-rows';

export type ProjectRowItem = { readonly kind: 'group'; readonly key: string; readonly label: string } | { readonly kind: 'project'; readonly key: string; readonly project: Project };

export interface ProjectFacts {
  readonly live: Readonly<Record<string, LiveState>>;
  readonly notices: Notices;
  /** By project id: undefined while it has not come, null when it could not be read. */
  readonly plans: Readonly<Partial<Record<string, Pick<ProjectPlan, 'plan' | 'todos'> | null>>>;
  /** The tasks and servers that run in each project, by its id. */
  readonly tasks: ReadonlyMap<string, number>;
  readonly now: number;
}

const GROUPS = [
  ['starred', 'Starred'],
  ['active', 'Active'],
  ['snoozed', 'Snoozed'],
  ['done', 'Done'],
] as const;

export function projectRows(projects: readonly Project[], { live, notices, now }: ProjectFacts): ProjectRowItem[] {
  const groups = groupProjects(projects, { now, live: { ...live }, notices });
  return GROUPS.flatMap(([key, label]): ProjectRowItem[] => {
    const members = groups[key];
    if (!members.length) return [];
    return [{ kind: 'group', key: `g:${key}`, label: `${label} (${members.length})` }, ...members.map((project): ProjectRowItem => ({ kind: 'project', key: project.id, project }))];
  });
}

/** The rows of the Starred section: it comes first, up to the next heading. Only it has an order of its own. */
function starredSection(rows: readonly ProjectRowItem[]): readonly ProjectRowItem[] {
  if (rows[0]?.key !== 'g:starred') return [];
  const next = rows.findIndex((row, at) => at > 0 && row.kind === 'group');
  return rows.slice(1, next < 0 ? rows.length : next);
}

/** The starred projects of the list, in order, with the one of `id` a step up or down; null at an end. */
export function movedStarred(rows: readonly ProjectRowItem[], id: string, step: 1 | -1): string[] | null {
  // A project's row has its id for a key.
  const ids = starredSection(rows).map((row) => row.key);
  const to = ids.indexOf(id) + step;
  if (!ids.includes(id) || to < 0 || to >= ids.length) return null;
  return [...moveId(ids, id, to)];
}

/** A project's picture as text: that it has one, else its initials. */
export function iconText({ icon, name }: Pick<Project, 'icon' | 'name'>): string {
  if (icon) return '▣';
  const words = name.split(/[\s_-]+/).filter(Boolean);
  const initials = words.length > 1 ? words.slice(0, 2).map((word) => word.charAt(0)) : [name.slice(0, 2)];
  return initials.join('').toUpperCase();
}

function runningText(count: number): string {
  if (!count) return '';
  const plural = count === 1 ? '' : 's';
  return `⚙ ${count} task${plural} running`;
}

export function projectListRow(row: ProjectRowItem, { live, notices, plans, tasks, now }: ProjectFacts): ListRow {
  if (row.kind === 'group') return { title: row.label, tone: 'accent' };
  const { project } = row;
  const { mark, tone, words } = markOf(rollupState(projectSessions(project), { ...live }, notices));
  const stats = projectRowStats(project, plans[project.id]).map((stat) => `${stat.label} ${stat.value}`);
  const snoozed = project.snoozedUntil && Date.parse(project.snoozedUntil) > now ? `wakes ${snoozeWakeDescription(project.snoozedUntil, new Date(now))}` : '';
  return { title: `[${iconText(project)}] ${project.name}`, detail: [words, runningText(tasks.get(project.id) ?? 0), snoozed, ...stats].filter(Boolean).join(' · '), mark, tone };
}

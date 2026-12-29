// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Projects list: grouped as the desktop's sidebar, each with its state, its picture as text and its numbers.
import { groupProjects, projectRowStats, projectSessions, rollupState } from '@axiboard/shared/project-groups';
import type { LiveState, Project, ProjectPlan } from '@axiboard/shared/remote/dto';
import type { Notices } from '@axiboard/shared/session-rows';
import { snoozeWakeDescription } from '@axiboard/shared/snooze';
import type { ListRow } from '../../ui/kit';
import { markOf } from './list-model';

export type ProjectRowItem = { readonly kind: 'group'; readonly key: string; readonly label: string } | { readonly kind: 'project'; readonly key: string; readonly project: Project };

export interface ProjectFacts {
  readonly live: Readonly<Record<string, LiveState>>;
  readonly notices: Notices;
  /** By project id: undefined while it has not come, null when it could not be read. */
  readonly plans: Readonly<Partial<Record<string, Pick<ProjectPlan, 'plan' | 'todos'> | null>>>;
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

/** A project's picture as text: that it has one, else its initials. */
export function iconText({ icon, name }: Pick<Project, 'icon' | 'name'>): string {
  if (icon) return '▣';
  const words = name.split(/[\s_-]+/).filter(Boolean);
  const initials = words.length > 1 ? words.slice(0, 2).map((word) => word.charAt(0)) : [name.slice(0, 2)];
  return initials.join('').toUpperCase();
}

export function projectListRow(row: ProjectRowItem, { live, notices, plans, now }: ProjectFacts): ListRow {
  if (row.kind === 'group') return { title: row.label, tone: 'accent' };
  const { project } = row;
  const { mark, tone, words } = markOf(rollupState(projectSessions(project), { ...live }, notices));
  const stats = projectRowStats(project, plans[project.id]).map((stat) => `${stat.label} ${stat.value}`);
  const snoozed = project.snoozedUntil && Date.parse(project.snoozedUntil) > now ? `wakes ${snoozeWakeDescription(project.snoozedUntil, new Date(now))}` : '';
  return { title: `[${iconText(project)}] ${project.name}`, detail: [words, snoozed, ...stats].filter(Boolean).join(' · '), mark, tone };
}

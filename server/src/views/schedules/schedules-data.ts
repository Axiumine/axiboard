// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The scheduled tasks of one project, or all of them with those of no project by folder, and what can be done to one.
import type { Project, Schedule } from '@axiboard/shared/remote/dto';
import { WAITS_FOR_YES } from '@axiboard/shared/schedule-bypass';
import { dateText, scheduleSummary } from '@axiboard/shared/schedule-form';
import { shortProjectPath } from '@axiboard/shared/session-rows';
import { onceStatus } from '../../../../src/common/schedule-timing';
import type { Link } from '../../link/link';
import { act } from '../../ui/act';
import type { Dialogs, ViewTarget } from '../../ui/contract';
import { messageOf } from '../../ui/hooks';
import type { ListRow } from '../../ui/list';
import { isRecord } from '../../ui/record';
import { ask } from '../agents/data';
import { agentText } from './agent';

export interface Schedules {
  readonly schedules: readonly Schedule[];
  readonly projects: readonly Project[];
}

export type ScheduleItem = { readonly key: string; readonly title: string } | { readonly key: string; readonly schedule: Schedule };

const isSchedule = (value: unknown): value is Schedule => isRecord(value) && typeof value.id === 'string' && typeof value.name === 'string';

export async function readSchedules(link: Link): Promise<Schedules> {
  const [answer, tree] = await Promise.all([act(link, 'list-schedules'), act(link, 'get-project-tree', false)]);
  return { schedules: [answer].flat().filter(isSchedule), projects: tree.projects };
}

function titleOf(schedule: Schedule, projects: readonly Project[]): string {
  if (!schedule.projectId) return shortProjectPath(schedule.cwd ?? '');
  return projects.find((project) => project.id === schedule.projectId)?.name ?? 'Project';
}

/** Each group's name, then its tasks; only the group of `projectId` when it is given. */
export function scheduleItems({ schedules, projects }: Schedules, projectId?: string): ScheduleItem[] {
  const groups = new Map<string, ScheduleItem[]>();
  for (const schedule of schedules) {
    if (projectId && schedule.projectId !== projectId) continue;
    const key = schedule.projectId ?? schedule.cwd ?? '';
    const group = groups.get(key) ?? [{ key, title: titleOf(schedule, projects) }];
    groups.set(key, [...group, { key: schedule.id, schedule }]);
  }
  return [...groups.values()].flat();
}

/**
 * What became of a one-time task whose minute is over: it ran ('done') or nothing ran it ('missed'), in the desktop's
 * words. null for a task that is still to run, and for one that repeats.
 */
export function onceOutcome(schedule: Schedule, now = Date.now()): 'done' | 'missed' | null {
  if (schedule.every !== 'once' || !schedule.runAt) return null;
  // A minute late: in its own minute the task may not have started yet.
  const status = onceStatus(schedule, now - 60_000);
  return status === 'planned' ? null : status;
}

/** The same in a sentence, with when it ran. */
export function onceNote(schedule: Schedule): string | null {
  const outcome = onceOutcome(schedule);
  if (outcome === 'done') return `Done: this one-time task ran on ${dateText(schedule.lastRunAt)}.`;
  return outcome === 'missed' ? 'Missed: the time of this one-time task went by and it did not run.' : null;
}

/** A dot while it can still start something; what became of it, for a one-time task that is over. */
function markOf(schedule: Schedule, outcome: 'done' | 'missed' | null): Pick<ListRow, 'mark' | 'tone'> {
  if (outcome === 'done') return { mark: '✓', tone: 'muted' };
  return schedule.enabled && !outcome ? { mark: '●', tone: 'ok' } : { mark: '○', tone: 'muted' };
}

/** Its last start was held because it would be in Bypass, from what others write, and the user has not said yes. */
const waitsForYes = ({ skips, bypassAllowed }: Schedule): boolean => !bypassAllowed && skips?.[0]?.text === WAITS_FOR_YES;

export function scheduleRow(item: ScheduleItem): ListRow {
  if (!('schedule' in item)) return { title: item.title, tone: 'accent' };
  const { schedule } = item;
  const outcome = onceOutcome(schedule);
  const detail = [scheduleSummary(schedule), agentText(schedule), outcome, waitsForYes(schedule) ? 'waits for your yes to Bypass' : schedule.lastCheck?.text].filter(Boolean).join(' · ');
  return { title: schedule.name, detail, indent: 2, ...markOf(schedule, outcome) };
}

export type ScheduleAction = 'run' | 'edit' | 'pause' | 'delete' | 'allow';

const ACTIONS: readonly ScheduleAction[] = ['run', 'edit', 'pause', 'delete', 'allow'];

/** What the phone's sheet offers for one task, and the yes to Bypass, which only the computer gives. */
export async function chooseAction(dialogs: Dialogs, schedule: Schedule): Promise<ScheduleAction | null> {
  // A second Enter must not start a session: the choice it starts on is Edit.
  const choice = await dialogs.pick({
    title: schedule.name,
    initial: 'edit',
    choices: [{ id: 'run', title: 'Run now' }, { id: 'edit', title: 'Edit…' }, ...(waitsForYes(schedule) ? [{ id: 'allow', title: 'Let it start by itself in Bypass…' }] : []), { id: 'pause', title: schedule.enabled ? 'Pause' : 'Resume' }, { id: 'delete', title: 'Delete…' }],
  });
  return ACTIONS.find((action) => action === choice) ?? null;
}

/** What the user reads before the yes to Bypass. */
function bypassText({ condition }: Schedule): string {
  const command = condition?.command ? `\n\nIt starts when what this command prints changes:\n${condition.command}` : '';
  return `It runs everything without asking for permission, and others can write what it starts from: a ticket, a pull request. Nothing checks what such a text makes the session do.${command}`;
}

/** Runs, pauses, deletes or lets it start in Bypass; answers whether the list is to be read again. */
export async function doAction(host: { link: Link; dialogs: Dialogs }, action: Exclude<ScheduleAction, 'edit'>, schedule: Schedule): Promise<boolean> {
  const { link, dialogs } = host;
  if (action === 'delete' && !(await dialogs.confirm({ title: `Delete “${schedule.name}”?`, text: 'Sessions it already started are kept.', yes: 'Delete', danger: true }))) return false;
  if (action === 'allow' && !(await dialogs.confirm({ title: `Let “${schedule.name}” start by itself in Bypass?`, text: bypassText(schedule), yes: 'Allow', danger: true }))) return false;
  try {
    if (action === 'run') {
      await act(link, 'run-schedule', schedule.id);
      dialogs.notice(`Started “${schedule.name}”`);
    } else if (action === 'pause') await act(link, 'update-schedule', schedule.id, { enabled: !schedule.enabled });
    else if (action === 'allow') await ask(link, 'allow-schedule-bypass', schedule.id, schedule.condition, true);
    else await act(link, 'delete-schedule', schedule.id);
  } catch (error) {
    dialogs.notice(messageOf(error), 'error');
  }
  return true;
}

/** Where a new task goes, asked when the view is of no project. */
export async function pickPlace(dialogs: Dialogs, projects: readonly Project[]): Promise<ViewTarget | null> {
  const choice = await dialogs.pick({
    title: 'New scheduled task in',
    choices: [...projects.filter((project) => project.status !== 'done').map((project) => ({ id: project.id, title: project.name })), { id: '', title: 'In a folder, outside a project…' }],
  });
  if (choice === null) return null;
  if (choice) return { projectId: choice };
  const cwd = await dialogs.prompt({ title: 'Folder of the task', label: 'A full path on this computer' });
  return cwd?.trim() ? { focusOn: { cwd: cwd.trim() } } : null;
}

// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The scheduled tasks of one project, or all of them with those of no project by folder, and what can be done to one:
// the words, order and questions of the desktop's menus.
import type { Project, Schedule } from '@axiboard/shared/remote/dto';
import { WAITS_FOR_YES } from '@axiboard/shared/schedule-bypass';
import { dateText, scheduleSummary } from '@axiboard/shared/schedule-form';
import { shortProjectPath } from '@axiboard/shared/session-rows';
import { onceStatus } from '../../../../src/common/schedule-timing';
import type { Link } from '../../link/link';
import { act } from '../../ui/act';
import type { Dialogs, ViewTarget } from '../../ui/contract';
import { messageOf } from '../../ui/hooks';
import { plainText } from '../../ui/kit';
import type { ListRow } from '../../ui/list';
import { isRecord } from '../../ui/record';
import { ask } from '../agents/data';
import { agentText } from './agent';
import { askBypass } from './bypass';
import { lastCheckLabel, nextRunLabel, pausedText, skipLines } from './runs';

export interface Schedules {
  readonly schedules: readonly Schedule[];
  readonly projects: readonly Project[];
}

/** A heading (a project, a folder or a track), or a task under it. */
export type ScheduleItem = { readonly key: string; readonly title: string; readonly indent: number } | { readonly key: string; readonly schedule: Schedule; readonly project: Project | undefined; readonly indent: number };

const isSchedule = (value: unknown): value is Schedule => isRecord(value) && typeof value.id === 'string' && typeof value.name === 'string';

export async function readSchedules(link: Link): Promise<Schedules> {
  const [answer, tree] = await Promise.all([act(link, 'list-schedules'), act(link, 'get-project-tree', false)]);
  return { schedules: [answer].flat().filter(isSchedule), projects: tree.projects };
}

interface Group {
  readonly title: string;
  readonly project: Project | undefined;
  readonly tasks: Schedule[];
}

function titleOf(schedule: Schedule, project: Project | undefined): string {
  if (!schedule.projectId) return plainText(shortProjectPath(schedule.cwd ?? ''));
  return plainText(project?.name ?? 'Project');
}

/** A group's name and its tasks; with tasks on tracks, those of the project first, then each track's, as its menu. */
function groupRows(key: string, { title, project, tasks }: Group): ScheduleItem[] {
  const row = (schedule: Schedule, indent: number): ScheduleItem => ({ key: schedule.id, schedule, project, indent });
  const head = { key, title, indent: 0 };
  const tracks = (project?.tracks ?? []).filter((track) => tasks.some((task) => task.trackId === track.id));
  if (!tracks.length) return [head, ...tasks.map((task) => row(task, 2))];
  const general = tasks.filter((task) => !tracks.some((track) => track.id === task.trackId));
  const own = general.length ? [{ key: `general:${key}`, title: 'General', indent: 1 }, ...general.map((task) => row(task, 3))] : [];
  const tracked = tracks.flatMap((track) => [{ key: `track:${track.id}`, title: plainText(track.name), indent: 1 }, ...tasks.filter((task) => task.trackId === track.id).map((task) => row(task, 3))]);
  return [head, ...own, ...tracked];
}

/** Each group's name, then its tasks; only the group of `projectId` when it is given. */
export function scheduleItems({ schedules, projects }: Schedules, projectId?: string): ScheduleItem[] {
  const groups = new Map<string, Group>();
  for (const schedule of schedules) {
    if (projectId && schedule.projectId !== projectId) continue;
    const key = schedule.projectId ?? schedule.cwd ?? '';
    const project = projects.find((one) => one.id === schedule.projectId);
    const group = groups.get(key) ?? { title: titleOf(schedule, project), project, tasks: [] };
    group.tasks.push(schedule);
    groups.set(key, group);
  }
  return [...groups].flatMap(([key, group]) => groupRows(key, group));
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

/** Why it does not start, what became of a one-time task, or when it runs next. */
function nextText(schedule: Schedule, project: Project | undefined, now: number): string {
  const said = pausedText(schedule, project) || (onceOutcome(schedule, now) ?? '');
  if (said) return said;
  const next = nextRunLabel(schedule, now);
  // In its own minute a one-time task may not have started yet: nothing is said of it.
  return next === 'missed' ? '' : `next run: ${next}`;
}

/** Its last start was held because it would be in Bypass, from what others write, and the user has not said yes. */
const waitsForYes = ({ skips, bypassAllowed }: Schedule): boolean => !bypassAllowed && skips?.[0]?.text === WAITS_FOR_YES;

export function scheduleRow(item: ScheduleItem, now = Date.now()): ListRow {
  if (!('schedule' in item)) return { title: item.title, tone: 'accent', indent: item.indent };
  const { schedule, project, indent } = item;
  // That it is off is said after, in the desktop's word.
  const checked = waitsForYes(schedule) ? 'waits for your yes to Bypass' : lastCheckLabel(schedule, now);
  const detail = [scheduleSummary({ ...schedule, enabled: true }), nextText(schedule, project, now), agentText(schedule), checked].filter(Boolean).join(' · ');
  return { title: plainText(schedule.name), detail, indent, ...markOf(schedule, onceOutcome(schedule, now)) };
}

const ACTIONS = ['skips', 'edit', 'run', 'allow', 'pause', 'delete'] as const;

export type ScheduleAction = (typeof ACTIONS)[number];

/** What the desktop's menu of a task offers, in its order, and the yes to Bypass, which only the computer gives. */
export async function chooseAction(dialogs: Dialogs, schedule: Schedule): Promise<ScheduleAction | null> {
  // A second Enter must not start a session: the choice it starts on is Edit.
  const choice = await dialogs.pick({
    title: plainText(schedule.name),
    initial: 'edit',
    choices: [
      ...(schedule.skips ? [{ id: 'skips', title: 'Skipped starts…' }] : []),
      { id: 'edit', title: 'Edit…' },
      { id: 'run', title: 'Run now' },
      ...(waitsForYes(schedule) ? [{ id: 'allow', title: 'Let it start by itself in Bypass…' }] : []),
      { id: 'pause', title: schedule.enabled ? 'Turn off' : 'Turn on' },
      { id: 'delete', title: 'Delete…' },
    ],
  });
  return ACTIONS.find((action) => action === choice) ?? null;
}

export const askDelete = (dialogs: Dialogs, { name }: Schedule): Promise<boolean> => dialogs.confirm({ title: `Delete the scheduled task “${plainText(name)}”?`, text: 'Sessions it already started are kept.', yes: 'Delete', danger: true });

/** Why it did not start, check by check. */
async function showSkips(dialogs: Dialogs, { name, skips = [] }: Schedule): Promise<void> {
  await dialogs.confirm({ title: `“${plainText(name)}” did not start`, text: skipLines(skips, Date.now()).join('\n'), yes: 'Close' });
}

type Acted = Exclude<ScheduleAction, 'edit' | 'skips'>;

/** Deleting and the yes to Bypass are asked first; a task that waits for nothing has no yes to give. */
function confirmed(dialogs: Dialogs, action: Acted, schedule: Schedule): Promise<boolean> {
  if (action === 'delete') return askDelete(dialogs, schedule);
  if (action !== 'allow') return Promise.resolve(true);
  const { name, prompt, condition } = schedule;
  return condition ? askBypass(dialogs, { name, prompt, condition }) : Promise.resolve(false);
}

/** What the yes was read of: a task changed meanwhile, as by a session, is read again before it is allowed. */
const readOf = (task: Schedule | undefined): string => JSON.stringify([task?.prompt, task?.condition]);

async function allow(link: Link, shown: Schedule): Promise<void> {
  const now = [await act(link, 'list-schedules')].flat().filter(isSchedule);
  if (readOf(now.find(({ id }) => id === shown.id)) !== readOf(shown)) throw new Error('This task has changed meanwhile. Open it again to allow Bypass.');
  await ask(link, 'allow-schedule-bypass', shown.id, shown.condition, true);
}

async function perform({ link, dialogs }: { link: Link; dialogs: Dialogs }, action: Acted, schedule: Schedule): Promise<void> {
  if (action === 'run') {
    await act(link, 'run-schedule', schedule.id);
    dialogs.notice(`Started “${plainText(schedule.name)}”`);
  } else if (action === 'pause') await act(link, 'update-schedule', schedule.id, { enabled: !schedule.enabled });
  else if (action === 'allow') await allow(link, schedule);
  else await act(link, 'delete-schedule', schedule.id);
}

/** Runs, turns off or on, deletes, says the skipped starts or lets it start in Bypass; answers whether the list is to be read again. */
export async function doAction(host: { link: Link; dialogs: Dialogs }, action: Exclude<ScheduleAction, 'edit'>, schedule: Schedule): Promise<boolean> {
  if (action === 'skips') {
    await showSkips(host.dialogs, schedule);
    return false;
  }
  if (!(await confirmed(host.dialogs, action, schedule))) return false;
  try {
    await perform(host, action, schedule);
  } catch (error) {
    host.dialogs.notice(messageOf(error), 'error');
  }
  return true;
}

/** Where a new task goes, asked when the view is of no project. */
export async function pickPlace(dialogs: Dialogs, projects: readonly Project[]): Promise<ViewTarget | null> {
  const choice = await dialogs.pick({
    title: 'New scheduled task in',
    choices: [...projects.filter((project) => project.status !== 'done').map((project) => ({ id: project.id, title: plainText(project.name) })), { id: '', title: 'In a folder, outside a project…' }],
  });
  if (choice === null) return null;
  if (choice) return { projectId: choice };
  const cwd = await dialogs.prompt({ title: 'Folder of the task', label: 'A full path on this computer, such as /path/to/folder', verb: 'set' });
  return cwd?.trim() ? { focusOn: { cwd: cwd.trim() } } : null;
}

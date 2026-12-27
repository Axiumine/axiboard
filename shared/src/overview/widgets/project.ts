// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// project.ts — the widgets on the project itself: the quick actions, its note, its tasks and schedules, what is left of the
// plan and what its sessions take of the computer. Its key numbers are in kpi.ts.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import { cliLabel } from '../../activity-text';
import { formatBytes } from '../../usage-chart';
import { CATALOG } from '../catalog';
import { baseName } from '../paths';
import type { NoteSource, ProcessesSource, QuotaPart, QuotaSource, QuotaWindow, ScheduleItem, SchedulesSource, TaskItem, TasksSource } from '../sources-project';
import type { Action, Bar, IconName, Row, RowButton, Tone, Trouble, WidgetView } from '../types';
import { fromSources } from '../view-state';
import { agoText, dueText, pastText, resetText } from '../when';
import type { WidgetDef } from '../widget';

// --- Quick actions ---

const actions: WidgetDef = { ...CATALOG.actions, sources: [], shape: 'own', view: () => ({ state: 'ready', body: { kind: 'own' } }) };

// --- Note ---

const WRITE_NOTE: Action = { op: 'write-file', name: 'note.md' };
const HEADING = /^#{1,6}\s/;

function noteView({ text }: NoteSource): WidgetView {
  if (!text) return { state: 'empty', text: 'No note yet', act: { label: 'Write one', action: WRITE_NOTE } };
  return { state: 'ready', body: { kind: 'text', lines: text.split('\n').map((line) => ({ text: line, ...(HEADING.test(line) && { strong: true }) })) } };
}

const note: WidgetDef = {
  ...CATALOG.note,
  sources: ['note'],
  shape: 'text',
  opens: WRITE_NOTE,
  view: (input) => fromSources(input, ['note'], (sources) => noteView(sources.note)),
};

// --- Tasks ---

const isRunning = ({ state }: TaskItem): boolean => state === 'running';

interface Sign {
  icon: IconName;
  tone: Tone;
  text: string;
}

/** How the last run of a task ended; nothing of one that never ran since the app started. */
function endOf({ state, exitCode }: TaskItem): Sign {
  if (state === 'exited' && !exitCode) return { icon: 'check', tone: 'neutral', text: 'finished' };
  if (state === 'exited' || state === 'failed') return { icon: 'cross', tone: 'bad', text: exitCode === null ? 'failed' : `exited ${exitCode}` };
  return { icon: 'play', tone: 'neutral', text: state === 'stopped' ? 'stopped' : '' };
}

function signOf(task: TaskItem): Sign {
  if (isRunning(task)) return task.isStopping ? { icon: 'play', tone: 'neutral', text: 'stopping' } : { icon: 'play', tone: 'good', text: 'running' };
  return task.cannotRun ? { icon: 'cross', tone: 'neutral', text: 'cannot run' } : endOf(task);
}

function taskButtons({ folder, name, state, startedAt, isStopping, cannotRun }: TaskItem): RowButton[] {
  const what = { op: 'task' as const, folder, name };
  if (state !== 'running') return cannotRun ? [] : [{ label: 'Run', action: { ...what, do: 'start' } }];
  if (startedAt === null || isStopping) return [];
  return [
    { label: 'Restart', action: { ...what, do: 'restart', startedAt } },
    { label: 'Stop', action: { ...what, do: 'stop', startedAt } },
  ];
}

function taskTime({ state, startedAt, endedAt }: TaskItem, now: number): string {
  if (state !== 'running') return pastText(endedAt, now);
  const ago = agoText(startedAt, now);
  return ago === 'just now' || !ago ? ago : `for ${ago}`;
}

/** `hasFolder`: more than one folder of the project has tasks, and the name alone does not say which one it is. */
function taskRow(task: TaskItem, hasFolder: boolean, now: number): Row {
  const { folder, name, state, cannotRun } = task;
  const { icon, tone, text } = signOf(task);
  const meta = taskTime(task, now);
  const buttons = taskButtons(task);
  return {
    key: `${folder}\0${name}`,
    icon,
    tone,
    text: hasFolder ? `${name} · ${baseName(folder)}` : name,
    ...(cannotRun && { detail: cannotRun }),
    ...(text && { state: text }),
    ...(meta && { meta }),
    ...(buttons.length > 0 && { buttons }),
    // Before its first run there is no log to read.
    ...(state !== 'idle' && { open: { op: 'task', do: 'log', folder, name } }),
  };
}

/** The ones that run, the last started first; then by when they ended, the last one first; then the ones never run, as they are in the file. */
const taskOrder = (task: TaskItem): number => (isRunning(task) ? Number.MAX_SAFE_INTEGER / 2 : 0) + ((isRunning(task) ? task.startedAt : task.endedAt) ?? 0);

function tasksTrouble({ unread }: TasksSource): Trouble | undefined {
  if (!unread.length) return undefined;
  const isOne = unread.length === 1;
  const which = isOne ? unread.map(({ folder }) => baseName(folder)).join('') : `${unread.length} folders`;
  return {
    text: `Could not read the tasks of ${which}`,
    why: unread.map(({ folder, message }) => (isOne ? message : `${baseName(folder)}: ${message}`)).join('\n'),
    act: { label: 'Retry', action: { op: 'read-again', sources: ['tasks'] } },
  };
}

function tasksView(source: TasksSource, now: number): WidgetView {
  const { tasks: all } = source;
  const trouble = tasksTrouble(source);
  if (!all.length) return trouble ? { state: 'error', ...trouble } : { state: 'empty', text: 'No tasks in this project' };
  const hasFolder = new Set(all.map(({ folder }) => folder)).size > 1;
  const running = all.filter(isRunning).length;
  return {
    state: 'ready',
    body: { kind: 'rows', rows: [...all].sort((a, b) => taskOrder(b) - taskOrder(a)).map((task) => taskRow(task, hasFolder, now)) },
    ...(running > 0 && { count: `${running} running` }),
    total: all.length,
    ...(trouble && { trouble }),
  };
}

const tasks: WidgetDef = {
  ...CATALOG.tasks,
  sources: ['tasks'],
  shape: 'rows',
  opens: { op: 'pick-task' },
  view: (input) => fromSources(input, ['tasks'], (sources) => tasksView(sources.tasks, input.now)),
};

// --- Schedules ---

/** What became of it the last time: never whether it went well, which nobody knows. */
function lastText({ skipped, lastRunAt }: ScheduleItem, now: number): string {
  if (skipped) return `skipped: ${skipped}`;
  const when = pastText(lastRunAt, now);
  return when ? `ran ${when}` : 'never ran';
}

/** When it runs next, or why it does not. One that was skipped says it here: a narrow or a low card has no room for the rest. */
function stateOf({ nextAt, paused, skipped }: ScheduleItem, now: number): string {
  const next = nextAt === null ? 'no next run' : dueText(nextAt, now);
  const state = paused === 'over' ? 'done' : (paused ?? next);
  if (!skipped) return state;
  return paused === 'missed' ? 'skipped' : `skipped · ${state}`;
}

function scheduleRow(schedule: ScheduleItem, now: number): Row {
  const { id, name, paused, skipped, lastSessionId } = schedule;
  return {
    key: id,
    icon: paused ? 'pause' : 'clock',
    ...(!paused && { tone: 'info' }),
    ...(skipped && { tone: 'warn' }),
    text: name,
    state: stateOf(schedule, now),
    detail: lastText(schedule, now),
    lines: 1,
    open: lastSessionId ? { op: 'open-session', id: lastSessionId } : { op: 'open-schedule', id },
  };
}

/** The next to run first; the ones that do not run by themselves at the bottom. */
const scheduleOrder = ({ paused, nextAt }: ScheduleItem): number => (paused ? Number.MAX_SAFE_INTEGER : (nextAt ?? Number.MAX_SAFE_INTEGER - 1));

function schedulesView({ schedules: all }: SchedulesSource, now: number): WidgetView {
  if (!all.length) return { state: 'empty', text: 'Nothing scheduled' };
  return {
    state: 'ready',
    body: { kind: 'rows', rows: [...all].sort((a, b) => scheduleOrder(a) - scheduleOrder(b)).map((schedule) => scheduleRow(schedule, now)) },
    count: `${all.filter(({ paused }) => !paused).length} on`,
    total: all.length,
  };
}

const schedules: WidgetDef = {
  ...CATALOG.schedules,
  sources: ['schedules'],
  shape: 'rows',
  opens: { op: 'open-page', page: 'schedules' },
  view: (input) => fromSources(input, ['schedules'], (sources) => schedulesView(sources.schedules, input.now)),
};

// --- Plan usage ---

const STATS: Action = { op: 'open-page', page: 'stats' };
const CLI_NAMES = { claude: 'Claude', codex: 'Codex' };
const HIGH = 80;
const FULL = 95;

function windowBar(cli: QuotaPart['cli'], { key, label, used, resetsAt }: QuotaWindow, now: number): Bar {
  const bar = { key: `${cli}:${key}`, label: `${CLI_NAMES[cli]} ${label}`, open: STATS };
  // What was used of it is of before, and what is used by now was not read yet.
  if (resetsAt !== null && resetsAt <= now) return { ...bar, share: 0, text: 'has reset' };
  const percent = Math.min(100, Math.max(0, Math.floor(used)));
  return {
    ...bar,
    share: percent / 100,
    text: [`${percent}%`, resetsAt === null ? '' : `resets ${resetText(resetsAt, now)}`].filter(Boolean).join(' · '),
    ...(percent > HIGH && { tone: percent > FULL ? 'bad' : 'warn' }),
  };
}

function quotaTrouble(parts: readonly QuotaPart[]): Trouble | undefined {
  const failed = parts.filter((part) => part.failed !== undefined);
  if (!failed.length) return undefined;
  return {
    text: `Could not read the plan of ${failed.map(({ cli }) => cliLabel(cli)).join(' and ')}`,
    why: failed.map(({ failed: why }) => why).join('\n'),
    act: { label: 'Retry', action: { op: 'read-again', sources: ['quota'] } },
  };
}

function quotaView({ account, parts }: QuotaSource, now: number): WidgetView {
  const bars = parts.flatMap(({ cli, windows }) => windows.map((window) => windowBar(cli, window, now)));
  const trouble = quotaTrouble(parts);
  if (!bars.length) return trouble ? { state: 'error', ...trouble } : { state: 'empty', text: 'No plan to read' };
  return { state: 'ready', body: { kind: 'bars', bars, as: 'list' }, ...(account && { count: account }), ...(trouble && { trouble }) };
}

const quota: WidgetDef = {
  ...CATALOG.quota,
  sources: ['quota'],
  shape: 'bars',
  opens: STATS,
  view: (input) => fromSources(input, ['quota'], (sources) => quotaView(sources.quota, input.now)),
};

// --- Memory and CPU ---

function memoryView({ sessions }: ProcessesSource): WidgetView {
  if (!sessions.length) return { state: 'empty', text: 'No session is running' };
  const sorted = [...sessions].sort((a, b) => b.bytes - a.bytes);
  const most = sorted[0]?.bytes || 1;
  return {
    state: 'ready',
    body: {
      kind: 'bars',
      as: 'list',
      bars: sorted.map(({ sessionId, session, bytes, cpu }) => ({
        key: sessionId,
        label: session || 'New session',
        share: bytes / most,
        text: [formatBytes(bytes), cpu === null ? '' : `${Math.round(cpu)}%`].filter(Boolean).join(' · '),
        open: { op: 'open-session', id: sessionId },
      })),
    },
    count: `${formatBytes(sessions.reduce((sum, { bytes }) => sum + bytes, 0))} in all`,
  };
}

const memory: WidgetDef = {
  ...CATALOG.memory,
  sources: ['processes'],
  shape: 'bars',
  opens: { op: 'open-page', page: 'task-manager' },
  view: (input) => fromSources(input, ['processes'], (sources) => memoryView(sources.processes)),
};

export { actions, memory, note, quota, schedules, tasks };

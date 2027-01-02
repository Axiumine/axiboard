// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The values of the schedule form, the fields they give, and what a template puts in them.
import type { Schedule } from '@axiboard/shared/remote/dto';
import { dateText, scheduleFields, scheduleSummary, type ScheduleFields, type ScheduleForm } from '@axiboard/shared/schedule-form';
import { describeTiming, type Timing } from '../../../../src/common/schedule-timing';
import type { TemplateFill } from '@axiboard/shared/schedule-templates';
import type { Choice } from '../../ui/contract';
import type { Field, FormValues } from '../../ui/kit';
import { conditionFields, initialCondition } from './condition';

const EVERY = [
  { id: '15m', title: '15 min' },
  { id: '30m', title: '30 min' },
  { id: 'hour', title: 'Hourly' },
  { id: 'day', title: 'Daily' },
  { id: 'weekdays', title: 'Weekdays' },
  { id: 'week', title: 'Weekly' },
  { id: 'once', title: 'Once' },
] as const;

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((title, day) => ({ id: String(day), title }));

/** The fields that say when a task runs: touching one replaces the timing it had. */
export const TIMING = new Set(['every', 'time', 'minute', 'weekday', 'date']);

const pad = (n: number): string => String(n).padStart(2, '0');

/** What the form starts on for a task that is not there yet. */
const UNSET = { every: 'day', atHour: null, atMinute: null, weekday: null, runAt: null, name: '', prompt: '', trackId: null, cli: null, catchUp: false, enabled: true, condition: null } as const;

function initialTiming(task: Schedule | typeof UNSET): FormValues {
  const minute = task.atMinute ?? 0;
  return {
    every: task.every,
    date: dateText(task.runAt),
    time: `${task.atHour ?? 9}:${pad(minute)}`,
    minute: String(minute),
    weekday: String(task.weekday ?? 1),
  };
}

export function initialValues(existing: Schedule | undefined): FormValues {
  const task = existing ?? UNSET;
  return {
    ...initialTiming(task),
    ...initialCondition(task.condition),
    name: task.name,
    prompt: task.prompt,
    trackId: task.trackId ?? '',
    cli: task.cli ?? '',
    catchUp: !!task.catchUp,
    enabled: task.enabled,
  };
}

/** What a template's condition puts in the fields. */
const waitOf = ({ changed, condition }: TemplateFill): Record<string, string | boolean> => ({
  conditional: changed ? 'changed' : 'always',
  commits: condition.commits,
  checks: condition.checks,
  pulls: condition.pulls,
  command: condition.command ?? '',
});

/** "9:00" and "09:00" are the same time. */
const sameTime = (written: string | boolean | undefined, filled: string): boolean => String(written).padStart(5, '0') === filled;

/** The time fields go together: one of them changed by hand keeps them all. */
function timingOfFill(values: FormValues, next: TemplateFill, before: TemplateFill): Record<string, string> {
  const untouched = values.every === before.every && sameTime(values.time, before.time) && values.minute === before.minute;
  return untouched ? { every: next.every, time: next.time, minute: next.minute } : {};
}

/**
 * What a template fills: only what is empty or still as the fill before left it, never over what the user wrote, as on
 * the desktop.
 */
export function templateValues(values: FormValues, next: TemplateFill, before: TemplateFill): FormValues {
  const kept = (id: 'name' | 'prompt'): string => {
    const written = String(values[id]);
    return !written.trim() || written === before[id] ? next[id] : written;
  };
  const untouched = Object.entries(waitOf(before)).every(([key, value]) => values[key] === value);
  return { ...values, name: kept('name'), prompt: kept('prompt'), ...timingOfFill(values, next, before), ...(untouched ? waitOf(next) : {}) };
}

export interface FieldContext {
  readonly existing: Schedule | undefined;
  readonly canTest: boolean;
  /** The tracks of the project; none for a task outside one. */
  readonly places: readonly Choice[];
  readonly clis: readonly Choice[];
  /** The agent's field; none without agents. */
  readonly agent?: readonly Field[];
  /** The session settings' fields. */
  readonly session: readonly Field[];
  /** The switch of the yes to Bypass, where the task needs it. */
  readonly bypass?: readonly Field[];
  /** Conditions are switched off in Settings › Features: none is offered. */
  readonly conditionsOff: boolean;
}

const text = (values: FormValues, id: string): string => String(values[id]);

function timeFields(values: FormValues): Field[] {
  const every = text(values, 'every');
  if (every === 'once') return [{ kind: 'text', id: 'date', label: 'Date and time', value: text(values, 'date'), placeholder: '2026-12-24 09:30' }];
  if (every === 'hour') return [{ kind: 'text', id: 'minute', label: 'Minute', value: text(values, 'minute') }];
  if (every !== 'day' && every !== 'weekdays' && every !== 'week') return [];
  const time: Field = { kind: 'text', id: 'time', label: 'Time', value: text(values, 'time'), placeholder: '9:30' };
  return every === 'week' ? [time, { kind: 'choice', id: 'weekday', label: 'Day', value: text(values, 'weekday'), choices: DAYS }] : [time];
}

/** The timing the fields say now, or null while they say none. A cron set on the computer is the task's own. */
export function timingOf(existing: Schedule | undefined, values: FormValues): Timing | null {
  if (values.every === 'cron') return existing ?? null;
  // The timing alone is asked for: a name and a prompt stand in for those not written yet.
  const { fields } = scheduleInput(undefined, { ...values, name: 'x', prompt: 'x' }, true);
  return fields ?? null;
}

/** The choice of when, with the timing in words under it. */
function runsField(values: FormValues, existing: Schedule | undefined): Field {
  const choices = existing?.every === 'cron' ? [...EVERY, { id: 'cron', title: 'Cron' }] : EVERY;
  const help = text(values, 'every') === 'cron' && existing ? `${scheduleSummary(existing)}, set on the computer. Pick another timing to replace it.` : describeTiming(timingOf(existing, values));
  return { kind: 'choice', id: 'every', label: 'Runs', value: text(values, 'every'), choices, help };
}

function placeFields(values: FormValues, { places, clis }: FieldContext): Field[] {
  const help = "Sessions it starts land here and run where the track's sessions start";
  const where: Field[] = places.length ? [{ kind: 'choice', id: 'trackId', label: 'Track', value: text(values, 'trackId'), choices: places, help }] : [];
  return [...where, { kind: 'choice', id: 'cli', label: 'CLI', value: text(values, 'cli'), choices: clis }];
}

const PROMPT_HELP = 'Sent as the first message of each session it starts. It runs without any history, so say everything.';
const FILE_HELP = 'Imported from a schedule file. The file stays the source of truth; this prompt only points at it.';

export function draftFields(values: FormValues, context: FieldContext): Field[] {
  const { existing, canTest, session, conditionsOff } = context;
  const waits = canTest && !conditionsOff && values.every !== 'once' ? conditionFields(values) : [];
  const help = existing?.sourceFile ? FILE_HELP : PROMPT_HELP;
  return [
    { kind: 'text', id: 'name', label: 'Name', value: text(values, 'name'), placeholder: 'e.g. Morning digest' },
    { kind: 'text', id: 'prompt', label: 'Prompt', value: text(values, 'prompt'), multiline: true, placeholder: 'What the session should do', help },
    runsField(values, existing),
    ...timeFields(values),
    ...waits,
    ...(context.agent ?? []),
    ...placeFields(values, context),
    ...session,
    ...(context.bypass ?? []),
    { kind: 'switch', id: 'enabled', label: 'On', value: values.enabled === true, help: 'Off keeps it here without firing' },
    { kind: 'switch', id: 'catchUp', label: 'Catch up on missed runs', value: values.catchUp === true, help: 'If it was due while Axiboard was closed, run once at the next launch' },
  ];
}

function isEvery(value: string): value is ScheduleForm['every'] {
  return EVERY.some((one) => one.id === value);
}

/** What the form sends, or what is wrong with it. A cron set on the computer stays until another timing is picked. */
export function scheduleInput(existing: Schedule | undefined, values: FormValues, timingChanged: boolean): ScheduleFields {
  const every = text(values, 'every');
  return scheduleFields(existing, {
    name: text(values, 'name'),
    prompt: text(values, 'prompt'),
    every: isEvery(every) ? every : 'day',
    date: text(values, 'date'),
    catchUp: values.catchUp === true,
    time: text(values, 'time'),
    minute: text(values, 'minute'),
    weekday: Number(values.weekday),
    trackId: text(values, 'trackId') || null,
    cli: text(values, 'cli') || null,
    enabled: values.enabled === true,
    timingChanged: timingChanged && isEvery(every),
  });
}

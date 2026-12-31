// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The values of the schedule form, the fields they give, and what a template puts in them.
import type { Schedule } from '@axiboard/shared/remote/dto';
import { dateText, scheduleFields, scheduleSummary, type ScheduleFields, type ScheduleForm } from '@axiboard/shared/schedule-form';
import { withoutCondition, type Template } from '@axiboard/shared/schedule-templates';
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

/** Where conditions cannot be set, a template that waits for news runs once a day. */
export function templateValues(values: FormValues, template: Template, canTest: boolean): FormValues {
  const made = canTest ? template : withoutCondition(template);
  const { condition } = made;
  return {
    ...values,
    name: made.name,
    prompt: made.prompt,
    every: made.every,
    time: made.time,
    minute: made.minute,
    conditional: made.changed ? 'changed' : 'always',
    commits: condition.commits,
    checks: condition.checks,
    pulls: condition.pulls,
    command: condition.command ?? '',
  };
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

function runsField(values: FormValues, existing: Schedule | undefined): Field {
  const choices = existing?.every === 'cron' ? [...EVERY, { id: 'cron', title: 'Cron' }] : EVERY;
  const help = text(values, 'every') === 'cron' && existing ? `${scheduleSummary(existing)}, set on the computer. Pick another timing to replace it.` : undefined;
  return { kind: 'choice', id: 'every', label: 'Runs', value: text(values, 'every'), choices, help };
}

function placeFields(values: FormValues, { places, clis }: FieldContext): Field[] {
  const where: Field[] = places.length ? [{ kind: 'choice', id: 'trackId', label: 'Where', value: text(values, 'trackId'), choices: places }] : [];
  return [...where, { kind: 'choice', id: 'cli', label: 'CLI', value: text(values, 'cli'), choices: clis }];
}

export function draftFields(values: FormValues, context: FieldContext): Field[] {
  const { existing, canTest, session } = context;
  const waits = canTest && values.every !== 'once' ? conditionFields(values, existing?.conditionsOff) : [];
  return [
    { kind: 'text', id: 'name', label: 'Name', value: text(values, 'name'), placeholder: 'Nightly check' },
    { kind: 'text', id: 'prompt', label: 'Prompt', value: text(values, 'prompt'), multiline: true, placeholder: 'What the session should do' },
    runsField(values, existing),
    ...timeFields(values),
    ...waits,
    ...(context.agent ?? []),
    ...placeFields(values, context),
    ...session,
    { kind: 'switch', id: 'catchUp', label: 'Catch up on missed runs', value: values.catchUp === true },
    {
      kind: 'switch',
      id: 'enabled',
      label: 'On',
      value: values.enabled === true,
      help: 'Runs on the computer while Axiboard is open. If it was due while it was closed and catches up, it runs once at the next launch.',
    },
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

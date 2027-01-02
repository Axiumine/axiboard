// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a repeating task waits for before it starts, in the words of the desktop.
import type { ScheduleCondition } from '@axiboard/shared/remote/dto';
import { FIRST } from '@axiboard/shared/schedule-templates';
import type { Dialogs } from '../../ui/contract';
import { plainText, type Field, type FormValues } from '../../ui/kit';

export const NOTHING_TICKED = 'Tick what to wait for, or choose Every time.';

export const SIGNALS = [
  { id: 'commits', label: 'New commits', help: 'On any branch, on this computer or on the remote' },
  { id: 'checks', label: 'Failed checks', help: 'On GitHub or GitLab' },
  { id: 'pulls', label: 'Updated pull or merge requests', help: 'On GitHub or GitLab' },
] as const;

export function initialCondition(saved: ScheduleCondition | null | undefined): FormValues {
  const { commits, checks, pulls, command } = saved ?? FIRST;
  return { conditional: saved ? 'changed' : 'always', commits, checks, pulls, command: command ?? '' };
}

/** What the choice of Run does, as the desktop says it under its two buttons. */
const EVERY_TIME = 'Starts a session at each of those times.';
const ON_CHANGE = 'At each of those times it checks first, and starts only if one of these is new since its last run. Starts at most 8 times a day.';

export function conditionFields(values: FormValues): Field[] {
  const changed = values.conditional === 'changed';
  const run: Field = {
    kind: 'choice',
    id: 'conditional',
    label: 'Run',
    value: String(values.conditional),
    choices: [
      { id: 'always', title: 'Every time' },
      { id: 'changed', title: 'Only when something changed' },
    ],
    help: changed ? ON_CHANGE : EVERY_TIME,
  };
  if (!changed) return [run];
  return [
    run,
    ...SIGNALS.map(({ id, label, help }): Field => ({ kind: 'switch', id, label, help, value: values[id] === true })),
    {
      kind: 'text',
      id: 'command',
      label: 'Command',
      value: String(values.command),
      placeholder: 'e.g. curl -s https://example.com/version',
      help: 'Starts the task when what this command prints changes. It runs on this computer, in the task’s folder, without asking.',
    },
  ];
}

export type Waits = { readonly condition: ScheduleCondition | null; readonly error?: undefined } | { readonly error: string; readonly condition?: undefined };

export function conditionOf(values: FormValues): Waits {
  if (values.conditional !== 'changed') return { condition: null };
  const command = String(values.command ?? '').trim();
  const condition = { commits: values.commits === true, checks: values.checks === true, pulls: values.pulls === true, command: command || null };
  if (!condition.commits && !condition.checks && !condition.pulls && !command) return { error: NOTHING_TICKED };
  return { condition };
}

/**
 * What is read before a yes is all of what runs or is sent: a control character is shown, not obeyed, so that none hides
 * the text beside it.
 */
export const shownWhole = (text: string): string => plainText(text.replaceAll('\r\n', '\n').replaceAll(/(?![\t\n])\p{Cc}/gu, '\uFFFD'));

/** The command in full, before the computer is told to run it. */
export const confirmCommand = (dialogs: Dialogs, command: string, yes: string): Promise<boolean> => dialogs.confirm({ title: 'Run this command on the computer?', text: `${shownWhole(command)}\n\nIt runs on the computer, in the task's folder, without asking.`, yes, danger: true, allows: true });

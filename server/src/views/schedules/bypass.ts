// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The user's yes to a task that starts by itself from what others write, in a mode that asks nothing, as the desktop's
// dialog of a task has it (@axiboard/shared/schedule-bypass): when it is asked for, what is read before it is given and
// what saving sends of it. Until it is given the computer does not start the task. It is for what the task waits for: another
// command, or pull requests in its place, needs another.
import type { Schedule, ScheduleCondition } from '@axiboard/shared/remote/dto';
import { fieldsFor } from '@axiboard/shared/session-config';
import { BYPASS_ALLOW, BYPASS_WHY, asksNothing, writtenByOthers } from '@axiboard/shared/schedule-bypass';
import { startPermissions, type StartAsked } from '@axiboard/shared/start-permissions';
import type { Link } from '../../link/link';
import type { Dialogs } from '../../ui/contract';
import { messageOf } from '../../ui/hooks';
import { plainText, type Field, type FormValues } from '../../ui/kit';
import { ask } from '../agents/data';
import { agentToSave } from './agent';
import { SIGNALS, conditionOf, shownWhole } from './condition';
import type { EditorData } from './editor-data';
import type { SessionContext } from './session-settings';

type Configs = NonNullable<Schedule['sessionConfig']>;

/**
 * Only what this CLI takes, as the computer resolves the options of a start (resolveOptions): the mode kept for Claude
 * Code says nothing of a Codex task.
 */
function takenBy(cli: string, options: Readonly<Record<string, unknown>>): Record<string, unknown> {
  const taken = new Set(fieldsFor(cli).map(({ key }) => key));
  return Object.fromEntries(Object.entries(options).filter(([key]) => taken.has(key)));
}

/** How the task as the form has it would start; null until the settings of its folder are read. */
export function startAsked(data: EditorData, values: FormValues, session: SessionContext | undefined, configs: Configs): StartAsked | null {
  if (!session) return null;
  const { runtime, defaults } = session;
  const own = configs[runtime];
  const agentId = agentToSave(data, values);
  return { cli: runtime, agent: data.agents?.find(({ id }) => id === agentId), options: takenBy(runtime, { ...defaults, ...own }), own };
}

/** It asks nothing; not known while the start is not. */
const isSilent = (start: StartAsked | null): boolean => start !== null && asksNothing(start.cli, startPermissions(start));

/** What the yes is for, of the condition as it would be saved: null when others write nothing it waits for. */
export function bypassNeeded(values: FormValues): string | null {
  // A task that starts once waits for its time alone.
  return values['every'] === 'once' ? null : writtenByOthers(conditionOf(values).condition);
}

/** What the saved task has a yes for. */
const givenFor = (existing: Schedule | undefined): string | null => (existing?.bypassAllowed ? writtenByOthers(existing.condition) : null);

const fieldId = (needed: string): string => `bypass:${needed}`;

/** What the switch says: what the user set for this condition, else whether the task has the yes for it. */
function isAllowed(existing: Schedule | undefined, values: FormValues, needed: string): boolean {
  const set = values[fieldId(needed)];
  return typeof set === 'boolean' ? set : givenFor(existing) === needed;
}

/** The switch, where the task would ask nothing and others write what it starts from. */
export function bypassFields(existing: Schedule | undefined, values: FormValues, { needed, start }: { needed: string | null; start: StartAsked | null }): Field[] {
  if (needed === null || !isSilent(start)) return [];
  return [{ kind: 'switch', id: fieldId(needed), label: BYPASS_ALLOW, help: BYPASS_WHY, value: isAllowed(existing, values, needed) }];
}

export interface BypassSave {
  readonly condition: ScheduleCondition;
  readonly allowed: boolean;
  /** A new yes: the prompt and the condition are read, and asked, before anything is saved. */
  readonly isAsked: boolean;
}

/** What saving tells the computer, or null: where the yes is asked for, and where one was taken back. */
export function bypassToSave(existing: Schedule | undefined, values: FormValues, { condition, start }: { condition: ScheduleCondition | null | undefined; start: StartAsked | null }): BypassSave | null {
  const needed = writtenByOthers(condition);
  if (!condition || needed === null) return null;
  const given = givenFor(existing);
  const isTakenBack = given !== null && values[fieldId(given)] === false;
  if (!isTakenBack && !isSilent(start)) return null;
  const allowed = isAllowed(existing, values, needed);
  return { condition, allowed, isAsked: allowed && given !== needed };
}

/** When it starts, in the words of its fields; the command may be another's text. */
function waitsText(condition: ScheduleCondition): string {
  const ticked = SIGNALS.filter(({ id }) => condition[id]).map(({ label }) => label);
  const signals = ticked.length ? [`It starts when there is something new: ${ticked.join(', ')}.`] : [];
  const command = condition.command ? [`It starts when what this command prints changes:\n${shownWhole(condition.command)}`] : [];
  return [...signals, ...command].join('\n\n');
}

interface Asked {
  readonly name: string;
  readonly prompt: string;
  readonly condition: ScheduleCondition;
}

/** The yes, with the whole prompt and condition to read to the end before it. */
export function askBypass(dialogs: Dialogs, { name, prompt, condition }: Asked): Promise<boolean> {
  const why = 'It runs everything without asking for permission (Bypass), and others can write what it starts from: a ticket, a pull request. Nothing checks what such a text makes the session do.';
  const text = [why, waitsText(condition), `Prompt:\n${shownWhole(prompt)}`].join('\n\n');
  return dialogs.confirm({ title: `Let “${plainText(name)}” start by itself in Bypass?`, text, yes: 'Allow', danger: true, allows: true });
}

/** Tells the computer the yes, or its end, once the task is saved. */
export async function sendBypass({ link, dialogs }: { link: Link; dialogs: Dialogs }, id: string | undefined, { condition, allowed }: BypassSave): Promise<void> {
  if (id === undefined) return;
  try {
    await ask(link, 'allow-schedule-bypass', id, condition, allowed);
  } catch (error) {
    dialogs.notice(messageOf(error), 'error');
  }
}

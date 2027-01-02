// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Saving the form, and Test check.
import type { Params } from '@axiboard/shared/remote/contract';
import type { Schedule, ScheduleCondition } from '@axiboard/shared/remote/dto';
import type { Link } from '../../link/link';
import { act } from '../../ui/act';
import type { Dialogs } from '../../ui/contract';
import { messageOf } from '../../ui/hooks';
import type { FormValues } from '../../ui/kit';
import { ask as askComputer } from '../agents/data';
import { conditionOf, confirmCommand, NOTHING_TICKED } from './condition';
import { scheduleInput } from './draft';

export interface Host {
  readonly link: Link;
  readonly dialogs: Dialogs;
}

/** Where the task of the form runs: a project, or a folder outside one. */
export interface Place {
  readonly projectId?: string | undefined;
  readonly cwd?: string | undefined;
}

export interface Saving {
  readonly existing: Schedule | undefined;
  readonly values: FormValues;
  readonly timingChanged: boolean;
  readonly canTest: boolean;
  readonly configs: object;
  readonly place: Place;
  /** The agent of the task, null for none; undefined leaves it as it is. */
  readonly agent?: string | null | undefined;
}

type Fields = Params<'create-schedule'>[0];

/** Saves the task. */
async function send({ link }: Host, { existing, place, agent }: Saving, fields: Fields): Promise<void> {
  // A task outside a project is on no track.
  const outside = { ...fields };
  delete outside.trackId;
  const where = place.projectId ? fields : outside;
  const made = { ...where, ...(place.projectId ? { projectId: place.projectId } : { cwd: place.cwd ?? null }) };
  // The agent is set with the computer's own method, as in the window.
  if (existing) {
    if (agent === undefined) await act(link, 'update-schedule', existing.id, where);
    else await askComputer(link, 'update-schedule', existing.id, { ...where, agentProfileId: agent });
  } else if (agent === undefined) await act(link, 'create-schedule', made);
  else await askComputer(link, 'create-schedule', { ...made, agentProfileId: agent });
}

type Read = { readonly fields: Fields; readonly command: string | null; readonly error?: undefined } | { readonly error: string; readonly fields?: undefined };

/** The fields to send, or what is wrong with the form. */
function readForm({ existing, values, timingChanged, canTest, configs }: Saving): Read {
  const input = scheduleInput(existing, values, timingChanged);
  if (!input.fields) return { error: input.error };
  // A task that starts once waits for its time alone; an older computer takes no condition.
  const waits = canTest && values.every !== 'once' ? conditionOf(values) : null;
  if (waits?.error !== undefined) return { error: waits.error };
  const fields = { ...input.fields, ...(waits ? { condition: waits.condition } : {}), sessionConfig: configs };
  return { fields, command: waits?.condition?.command ?? null };
}

/** Answers whether it was saved. */
export async function saveSchedule(host: Host, saving: Saving): Promise<boolean> {
  const { dialogs } = host;
  const form = readForm(saving);
  if (!form.fields) {
    dialogs.notice(form.error, 'error');
    return false;
  }
  // A command runs on the computer by itself: a new one is read in full before it is saved.
  const isNew = form.command !== null && form.command !== saving.existing?.condition?.command;
  if (isNew && !(await confirmCommand(dialogs, form.command, 'Save'))) return false;
  try {
    await send(host, saving, form.fields);
    return true;
  } catch (error) {
    dialogs.notice(messageOf(error), 'error');
    return false;
  }
}

async function ask({ link }: Host, place: Record<string, unknown>, condition: ScheduleCondition): Promise<string> {
  try {
    const answer = await link.request('test-schedule-check', { ...place, condition });
    return answer.error ?? (answer.lines ?? []).join('\n');
  } catch (error) {
    return messageOf(error);
  }
}

/** What the check says now; null when the user does not let the command run. */
export async function testCheck(host: Host, values: FormValues, place: Record<string, unknown>): Promise<string | null> {
  const wanted = conditionOf(values);
  if (!wanted.condition) return NOTHING_TICKED;
  const { command } = wanted.condition;
  if (command && !(await confirmCommand(host.dialogs, command, 'Run'))) return null;
  return ask(host, place, wanted.condition);
}

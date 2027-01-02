// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Saving the form, and Test check.
import type { Params } from '@axiboard/shared/remote/contract';
import type { Schedule, ScheduleCondition } from '@axiboard/shared/remote/dto';
import type { StartAsked } from '@axiboard/shared/start-permissions';
import { fieldsOf } from '../../../../src/common/unknown-values';
import type { Link } from '../../link/link';
import { act } from '../../ui/act';
import type { Dialogs } from '../../ui/contract';
import { messageOf } from '../../ui/hooks';
import type { FormValues } from '../../ui/kit';
import { ask as askComputer } from '../agents/data';
import { askBypass, bypassToSave, sendBypass, type BypassSave } from './bypass';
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
  /** How the task as the form has it would start, for the yes to Bypass; null while it is not known. */
  readonly start?: StartAsked | null;
}

type Fields = Params<'create-schedule'>[0];

/** The id of the task the computer made. */
function idOfMade(answer: unknown): string | undefined {
  const { id } = fieldsOf(fieldsOf(answer)['schedule']);
  return typeof id === 'string' ? id : undefined;
}

/** Saves the task, and answers its id. */
async function send({ link }: Host, { existing, place, agent }: Saving, fields: Fields): Promise<string | undefined> {
  // A task outside a project is on no track.
  const outside = { ...fields };
  delete outside.trackId;
  const where = place.projectId ? fields : outside;
  const made = { ...where, ...(place.projectId ? { projectId: place.projectId } : { cwd: place.cwd ?? null }) };
  // The agent is set with the computer's own method, as in the window.
  if (existing) {
    if (agent === undefined) await act(link, 'update-schedule', existing.id, where);
    else await askComputer(link, 'update-schedule', existing.id, { ...where, agentProfileId: agent });
    return existing.id;
  }
  return idOfMade(agent === undefined ? await act(link, 'create-schedule', made) : await askComputer(link, 'create-schedule', { ...made, agentProfileId: agent }));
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

/** The yeses before anything is saved, to a new command and to a start by itself in Bypass; null when one is not given. */
async function consented(dialogs: Dialogs, saving: Saving, { command, fields }: Extract<Read, { readonly command: unknown }>): Promise<{ readonly bypass: BypassSave | null } | null> {
  // A command runs on the computer by itself: a new one is read in full before it is saved.
  const isNew = command !== null && command !== saving.existing?.condition?.command;
  if (isNew && !(await confirmCommand(dialogs, command, 'Save'))) return null;
  const bypass = bypassToSave(saving.existing, saving.values, { condition: fields.condition, start: saving.start ?? null });
  if (bypass?.isAsked && !(await askBypass(dialogs, { name: fields.name, prompt: fields.prompt, condition: bypass.condition }))) return null;
  return { bypass };
}

/** Answers whether it was saved. */
export async function saveSchedule(host: Host, saving: Saving): Promise<boolean> {
  const { dialogs } = host;
  const form = readForm(saving);
  if (!form.fields) {
    dialogs.notice(form.error, 'error');
    return false;
  }
  const yes = await consented(dialogs, saving, form);
  if (!yes) return false;
  try {
    const id = await send(host, saving, form.fields);
    if (yes.bypass) await sendBypass(host, id, yes.bypass);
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

// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A pipeline schedule made or changed, a question at a time.
import type { PipelineSchedule } from '@axiboard/shared/remote/dto-gitlab';
import { editPipelines, type GitlabContext } from './gitlab-data';

const QUESTIONS = [
  { key: 'description', label: 'Description' },
  { key: 'ref', label: 'Branch or tag, such as main' },
  { key: 'cron', label: 'Cron (five fields)' },
  { key: 'timezone', label: 'Time zone' },
] as const;

type Fields = Record<(typeof QUESTIONS)[number]['key'], string>;

const fieldsOf = (schedule: PipelineSchedule | null): Fields => (schedule ? { description: schedule.description, ref: schedule.ref, cron: schedule.cron, timezone: schedule.timezone } : { description: '', ref: '', cron: '0 1 * * *', timezone: 'UTC' });

/** What the schedule is to hold, each asked with what it holds now; null when left. */
async function ask(context: GitlabContext, title: string, before: Fields): Promise<Fields | null> {
  const fields = { ...before };
  for (const { key, label } of QUESTIONS) {
    const value = await context.dialogs.prompt({ title, label, verb: 'set', initial: before[key] });
    if (value === null) return null;
    fields[key] = value.trim();
  }
  return fields;
}

export async function editSchedule(context: GitlabContext, schedule: PipelineSchedule | null): Promise<void> {
  const title = schedule ? 'Edit schedule' : 'New schedule';
  const fields = await ask(context, title, fieldsOf(schedule));
  if (!fields) return;
  if (!fields.description || !fields.ref) {
    context.dialogs.notice('A schedule needs a description and a branch or tag.', 'error');
    return;
  }
  const choices = [
    { id: 'yes', title: 'Active' },
    { id: 'no', title: 'Inactive' },
  ];
  const active = await context.dialogs.pick({ title, choices, initial: schedule?.active === false ? 'no' : 'yes' });
  if (active === null) return;
  const change = schedule ? { kind: 'schedule-edit', scheduleId: schedule.id } : { kind: 'schedule-create' };
  await editPipelines(context, { ...change, ...fields, active: active === 'yes' });
}

// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A pipeline schedule made or changed, a question at a time.
import type { PipelineSchedule } from '@axiboard/shared/remote/dto-gitlab';
import { editPipelines, type GitlabContext } from './gitlab-data';

interface Question {
  readonly key: 'description' | 'ref' | 'cron' | 'timezone';
  readonly label: string;
  /** Whether the engine takes this answer, and what is said when it does not. */
  readonly fits: (value: string) => boolean;
  readonly wants: string;
}

const filled = (value: string): boolean => value !== '';

const QUESTIONS: readonly Question[] = [
  { key: 'description', label: 'Description', fits: filled, wants: 'Write a description.' },
  { key: 'ref', label: 'Branch or tag', fits: filled, wants: 'Name the branch or tag.' },
  { key: 'cron', label: 'Cron (five fields)', fits: (value) => value.split(/\s+/).length >= 5, wants: 'The cron needs five fields: minute, hour, day, month, weekday.' },
  { key: 'timezone', label: 'Time zone', fits: filled, wants: 'Write a time zone, UTC for one.' },
];

type Fields = Record<Question['key'], string>;

const fieldsOf = (schedule: PipelineSchedule | null): Fields => (schedule ? { description: schedule.description, ref: schedule.ref, cron: schedule.cron, timezone: schedule.timezone } : { description: '', ref: '', cron: '0 1 * * *', timezone: 'UTC' });

/** One answer, asked again with what was written until it fits; null when left. */
async function answered(context: GitlabContext, title: string, question: Question, initial: string): Promise<string | null> {
  const value = (await context.dialogs.prompt({ title, label: question.label, initial }))?.trim();
  if (value === undefined) return null;
  if (question.fits(value)) return value;
  context.dialogs.notice(question.wants, 'error');
  return answered(context, title, question, value);
}

/** What the schedule is to hold, each asked with what it holds now; null when left. */
async function ask(context: GitlabContext, title: string, before: Fields): Promise<Fields | null> {
  const fields = { ...before };
  for (const question of QUESTIONS) {
    const value = await answered(context, title, question, before[question.key]);
    if (value === null) return null;
    fields[question.key] = value;
  }
  return fields;
}

export async function editSchedule(context: GitlabContext, schedule: PipelineSchedule | null): Promise<void> {
  const title = schedule ? 'Edit schedule' : 'New schedule';
  const fields = await ask(context, title, fieldsOf(schedule));
  if (!fields) return;
  const choices = [
    { id: 'yes', title: 'Active' },
    { id: 'no', title: 'Inactive' },
  ];
  const active = await context.dialogs.pick({ title, choices, initial: schedule?.active === false ? 'no' : 'yes' });
  if (active === null) return;
  const change = schedule ? { kind: 'schedule-edit', scheduleId: schedule.id } : { kind: 'schedule-create' };
  await editPipelines(context, { ...change, ...fields, active: active === 'yes' });
}

// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A scheduled task in the words of a question to the user: what it will do,
// where, when and with what, all of it.

import type { ConfirmationDetail } from '../../common/ipc/confirmations-api';
import { fieldsOf } from '../../common/unknown-values';
import { quoted, visible } from './confirm-text';
import type { ScheduleInfo } from './manage-types';

/** A task as it is, or as it would be, and where it runs. */
export interface ShownSchedule {
  schedule: Pick<ScheduleInfo, 'name' | 'prompt' | 'every' | 'atHour' | 'atMinute' | 'weekday' | 'cron' | 'runAt' | 'enabled'> & Partial<Pick<ScheduleInfo, 'sessionConfig' | 'sourceFile' | 'condition' | 'agentName'>>;
  project: string | null | undefined;
  folder: string;
  cli: string;
}

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const two = (value: number | null): string => String(value ?? 0).padStart(2, '0');

const WHEN: Record<string, (task: ShownSchedule['schedule']) => string> = {
  '15min': () => 'every 15 minutes',
  '30min': () => 'every 30 minutes',
  hour: ({ atMinute }) => `every hour, at minute ${two(atMinute)}`,
  day: ({ atHour, atMinute }) => `every day at ${two(atHour)}:${two(atMinute)}`,
  weekdays: ({ atHour, atMinute }) => `Monday to Friday at ${two(atHour)}:${two(atMinute)}`,
  week: ({ atHour, atMinute, weekday }) => `every ${DAYS[weekday ?? 0]} at ${two(atHour)}:${two(atMinute)}`,
  once: ({ runAt }) => `once, at ${runAt}`,
  cron: ({ cron }) => `by the cron line ${visible(String(cron))}`,
};

/** The model and the effort, under the names each CLI's options give them. */
const MODEL_KEYS: Record<string, [model: string, effort: string]> = {
  claude: ['model', 'effort'],
  codex: ['codexModel', 'codexEffort'],
  opencode: ['opencodeModel', 'opencodeEffort'],
};
/** None for a CLI that is not known. */
export const modelKeys = (cli: string): string[] => MODEL_KEYS[cli] ?? [];
const ALLOWED = new Set(Object.values(MODEL_KEYS).flat());

/** Whether a task sets anything of its sessions but the model and the effort: permissions, arguments, commands. */
export const hasOwnOptions = (config: Record<string, unknown> | undefined): boolean => Object.values(config ?? {}).some((options) => Object.keys(fieldsOf(options)).some((key) => !ALLOWED.has(key)));

function chosen(config: Record<string, unknown> | undefined, cli: string): ConfirmationDetail[] {
  const options = fieldsOf(config?.[cli]);
  return modelKeys(cli).flatMap((key, at) => {
    const value = options[key];
    return typeof value === 'string' && value ? [{ label: at ? 'Effort' : 'Model', value: visible(value) }] : [];
  });
}

/** What it waits for before it starts; its command runs by itself at each look. */
function waits({ condition }: ShownSchedule['schedule']): ConfirmationDetail[] {
  if (!condition) return [];
  const signals = [condition.commits && 'new commits', condition.checks && 'failed checks', condition.pulls && 'updated pull requests'].filter(Boolean);
  return [...(signals.length ? [{ label: 'Waits for', value: signals.join(', ') }] : []), ...(condition.command ? [{ label: 'Checks with the command', value: visible(condition.command) }] : [])];
}

export function scheduleDetails({ schedule, project, folder, cli }: ShownSchedule): ConfirmationDetail[] {
  const when = (WHEN[schedule.every] ?? (() => schedule.every))(schedule);
  return [
    { label: 'Task', value: quoted(schedule.name) },
    ...(project ? [{ label: 'Project', value: quoted(project) }] : []),
    { label: 'Folder', value: visible(folder) },
    { label: 'When', value: when },
    { label: 'CLI', value: cli },
    ...(schedule.agentName ? [{ label: 'Agent', value: quoted(schedule.agentName) }] : []),
    ...chosen(schedule.sessionConfig, cli),
    ...waits(schedule),
    ...(hasOwnOptions(schedule.sessionConfig) ? [{ label: 'Its own options', value: visible(JSON.stringify(schedule.sessionConfig)) }] : []),
    ...(schedule.sourceFile ? [{ label: 'Reads the file', value: visible(schedule.sourceFile) }] : []),
    { label: 'On', value: schedule.enabled ? 'yes' : 'no' },
    { label: 'Prompt', value: visible(schedule.prompt) },
  ];
}

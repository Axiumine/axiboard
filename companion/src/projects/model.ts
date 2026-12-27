// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Projects as the desktop's Projects tab shows them (public/projects-view.js
// in axiboard): grouped by state, rolled up from their sessions, with the
// same prompts for starting a session on part of the plan.

import { rowState, type LiveState, type Notices, type RowState, type Session } from '@/sessions/model';
import { compareByRank } from '@axiboard/shared/pinned-order';
import { projectSnoozed } from '@axiboard/shared/snooze';
import type { Phase, PlanItem, Project, ProjectFolder, ProjectPlan, Schedule, Track } from '@axiboard/shared/remote/dto';

// The desktop's answers, in the remote contract (@axiboard/shared/remote/dto).
export type { Phase, PlanItem, Project, ProjectFolder, ProjectPlan, Schedule, Track };

export function projectSessions(project: Project): Session[] {
  return [...project.sessions, ...project.tracks.flatMap((track) => track.sessions)];
}

export type RowStat = { key: 'plan' | 'todos' | 'tracks' | 'sessions'; label: string; value: string };

/**
 * The numbers on a project row's second line, as the desktop's Projects tab
 * shows them: plan phases done of all, todos open of all, open tracks, and
 * sessions that are not archived. A long dash means none, so there is still
 * something to tap; "…" means the plan has not arrived yet (undefined), and a
 * plan that could not be read (null) counts as none.
 */
export function projectRowStats(project: Project, plan: Pick<ProjectPlan, 'plan' | 'todos'> | null | undefined): RowStat[] {
  const ratio = (part: number, whole: number) => (plan === undefined ? '…' : whole ? `${part}/${whole}` : '—');
  const phases = plan?.plan.phases.length ?? 0;
  const todos = plan?.todos ?? [];
  const tracks = project.tracks.filter((t) => t.status !== 'done').length;
  const sessions = projectSessions(project).filter((s) => !s.archived).length;
  return [
    { key: 'plan', label: 'Plan', value: ratio(plan?.plan.done ?? 0, phases) },
    { key: 'todos', label: 'Todos', value: ratio(todos.filter((t) => !t.done).length, todos.length) },
    { key: 'tracks', label: 'Tracks', value: tracks ? String(tracks) : '—' },
    { key: 'sessions', label: 'Sessions', value: sessions ? String(sessions) : '—' },
  ];
}

const URGENCY: RowState[] = ['attention', 'busy', 'subagent', 'unread', 'running', 'idle'];

/** The most urgent state among sessions, as a project's dot shows it. */
export function rollupState(sessions: Session[], live: Record<string, LiveState>, notices: Notices): RowState {
  let best = URGENCY.length - 1;
  for (const session of sessions) best = Math.min(best, URGENCY.indexOf(rowState(session.sessionId, live[session.sessionId], notices)));
  return URGENCY[best];
}

/**
 * Starred (the starred ones at work), active, snoozed (until it wakes, or a
 * session needs you) and done, as the desktop's sidebar: a snoozed or
 * finished project keeps its shelf, starred ones first there. Starred is in
 * the order it was dragged into; one starred since comes after, in the
 * desktop's order.
 */
export function groupProjects(projects: Project[], { now = Date.now(), live = {}, notices }: { now?: number; live?: Record<string, LiveState>; notices: Notices }) {
  const groups: { starred: Project[]; active: Project[]; snoozed: Project[]; done: Project[] } = { starred: [], active: [], snoozed: [], done: [] };
  for (const project of projects) {
    if (project.status === 'done') groups.done.push(project);
    else if (projectSnoozed(project, now, rollupState(projectSessions(project), live, notices) === 'attention')) groups.snoozed.push(project);
    else (project.starred ? groups.starred : groups.active).push(project);
  }
  const starFirst = (a: Project, b: Project) => Number(!!b.starred) - Number(!!a.starred);
  groups.starred.sort(
    compareByRank(
      (p: Project) => p.starRank,
      () => 0,
    ),
  );
  groups.snoozed.sort(starFirst);
  groups.done.sort(starFirst);
  return groups;
}

/** Where a session for the project (or one of its tracks) starts. */
export function launchTarget(project: Project, track: Track | null) {
  return { projectPath: track?.cwd || project.defaultCwd || project.root, projectId: project.id, trackId: track?.id || null };
}

/** " (id …)" after an entry the computer keeps in its database, so the session can name it to update_plan. */
const idNote = (entry: { id?: string }): string => (entry.id ? ` (id ${entry.id})` : '');

// Since Axiboard 1.6 the plan is in the computer's database (`store` 'db'), and
// sessions change it with the tools read_plan and update_plan: the files are gone.
// The prompts are the desktop's (its plan-model.ts).

export function phasePrompt(plan: Pick<ProjectPlan, 'trackerPath' | 'planPath' | 'hasPlan' | 'store'>, phase: Phase): string {
  if (plan.store === 'db') {
    const text = [`Work on this phase of the project's plan: "${phase.title}"${idNote(phase)}. Axiboard keeps the plan: read it with read_plan.`];
    const left = phase.items.filter((item) => !item.done);
    if (left.length) {
      text.push('', 'Open items:');
      for (const item of left) text.push(`- ${item.text}${idNote(item)}`);
    }
    text.push('', 'When an item is finished, tick it with update_plan (set_done). Tick the phase itself once the whole phase is done.');
    return text.join('\n');
  }
  const lines = [`Work on this phase of the plan. The tracker is ${plan.trackerPath}` + (plan.hasPlan ? ` and the plan itself is ${plan.planPath}.` : '.'), '', `Phase: ${phase.title}`];
  const open = phase.items.filter((item) => !item.done);
  if (open.length) {
    lines.push('', 'Open items:');
    for (const item of open) lines.push(`- ${item.text}`);
  }
  lines.push('', 'When an item is finished, tick it in the tracker. Tick the phase heading once the whole phase is done.');
  return lines.join('\n');
}

export function phaseItemPrompt(plan: Pick<ProjectPlan, 'trackerPath' | 'store'>, phase: Phase, item: PlanItem): string {
  if (plan.store === 'db') return `Work on this item from phase "${phase.title}" of the project's plan${idNote(item)}. Axiboard keeps the plan: read it with read_plan.\n\n${item.text}\n\nWhen it is done, tick it with update_plan (set_done).`;
  return `Work on this item from phase "${phase.title}" of the plan. The tracker is ${plan.trackerPath}.\n\n${item.text}\n\nWhen it is done, tick it in the tracker.`;
}

export function todoPrompt(plan: Pick<ProjectPlan, 'todosPath' | 'store'>, item: PlanItem): string {
  if (plan.store === 'db') return `Work on this todo of the project${idNote(item)}. Axiboard keeps the todos: read them with read_plan.\n\n${item.text}\n\nWhen it is done, tick it with update_plan (set_done).`;
  return `Work on this todo from ${plan.todosPath}:\n\n${item.text}\n\nWhen it is done, tick it in todos.md.`;
}

const WEEKDAYS = ['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays'];
const pad = (n: number | null | undefined) => String(n ?? 0).padStart(2, '0');

/** An instant as "2026-12-24 09:30" in the phone's time. */
function localMinute(iso: string): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return iso;
  return `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())} ${pad(at.getHours())}:${pad(at.getMinutes())}`;
}

/** "Every day at 09:30", "Mondays at 09:00"… */
export function scheduleSummary(schedule: Schedule): string {
  const at = `${pad(schedule.atHour ?? 9)}:${pad(schedule.atMinute)}`;
  const when =
    {
      '15m': 'Every 15 minutes',
      '30m': 'Every 30 minutes',
      hour: `Every hour at :${pad(schedule.atMinute)}`,
      day: `Every day at ${at}`,
      weekdays: `Weekdays at ${at}`,
      week: `${WEEKDAYS[schedule.weekday ?? 1]} at ${at}`,
      cron: `Cron ${schedule.cron || ''}`.trim(),
      once: schedule.runAt ? `Once on ${localMinute(schedule.runAt)}` : 'Once',
    }[schedule.every] || schedule.every;
  const waits = schedule.condition ? `${when}, only when something changed` : when;
  return schedule.enabled ? waits : `${waits} (paused)`;
}

export type ScheduleForm = {
  name: string;
  prompt: string;
  every: Exclude<Schedule['every'], 'cron'>;
  /** A one-time task's date and time, in the phone's time ("2026-12-24 09:30"). */
  date?: string;
  catchUp?: boolean;
  time: string;
  minute: string;
  weekday: number;
  trackId: string | null;
  cli: string | null;
  enabled: boolean;
  /** Whether the timing was touched: a schedule's own timing (a cron or a date, say) is kept otherwise. */
  timingChanged: boolean;
};

/** "9:30" → [9, 30]; null when it is not a time. */
function parseTime(text: string): [number, number] | null {
  const match = /^(\d{1,2})(?::(\d{2}))?$/.exec(text.trim());
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2] || 0);
  return hour <= 23 && minute <= 59 ? [hour, minute] : null;
}

/** "2026-12-24 9:30", in the phone's time → the instant as ISO text; null when it is not a date. */
function parseDate(text: string): string | null {
  const match = /^(\d{4})-(\d{1,2})-(\d{1,2})[ T](\d{1,2}:\d{2})$/.exec(text.trim());
  const time = match ? parseTime(match[4]) : null;
  if (!match || !time) return null;
  const at = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), time[0], time[1]);
  return at.getMonth() === Number(match[2]) - 1 ? at.toISOString() : null;
}

/** What a new one-time task starts on: the next whole hour at least half an hour away. */
export function defaultDate(now = Date.now()): string {
  const hour = 3_600_000;
  return localMinute(new Date(Math.ceil((now + hour / 2) / hour) * hour).toISOString());
}

/** A schedule's date as the field shows it. */
export function dateText(iso: string | null | undefined): string {
  return iso ? localMinute(iso) : defaultDate();
}

/** What create-schedule or update-schedule gets from the form, or what is wrong with it. */
export function scheduleFields(existing: Schedule | undefined, form: ScheduleForm): { fields: Record<string, unknown>; error?: undefined } | { error: string; fields?: undefined } {
  if (!form.name.trim() || !form.prompt.trim()) return { error: 'A schedule needs a name and a prompt' };
  const fields: Record<string, unknown> = { name: form.name.trim(), prompt: form.prompt.trim(), trackId: form.trackId, cli: form.cli, enabled: form.enabled };
  if (form.catchUp !== undefined) fields.catchUp = form.catchUp;
  if (existing && !form.timingChanged) return { fields };
  fields.every = form.every;
  if (form.every === 'once') {
    const at = parseDate(form.date || '');
    if (!at) return { error: 'Write the date as 2026-12-24 09:30' };
    fields.runAt = at;
  } else if (form.every === 'hour') {
    const minute = Number(form.minute);
    if (!/^\d{1,2}$/.test(form.minute.trim()) || minute > 59) return { error: 'The minute goes from 0 to 59' };
    fields.atMinute = minute;
  } else if (form.every === 'day' || form.every === 'weekdays' || form.every === 'week') {
    const at = parseTime(form.time);
    if (!at) return { error: 'Write the time as 9:30' };
    [fields.atHour, fields.atMinute] = at;
    if (form.every === 'week') fields.weekday = form.weekday;
  }
  return { fields };
}

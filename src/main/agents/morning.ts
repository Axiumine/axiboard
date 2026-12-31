// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The morning summary, with no model: what was done since the last one, what stopped, and what waits for a review, in one
// notification whose click opens the list with its links. Sent once a day, at the time chosen; off until one is.

import type { MorningRow } from '../../common/ipc/agents-unattended-api';
import type { NightItem } from './night-store';
import { minutesOf } from './unattended-settings';

export interface MorningSources {
  night: readonly (NightItem & { agent: string })[];
  /** Scheduled tasks that started, and those that should have and could not (a check with no news is not one). */
  schedules: readonly { name: string; ranAt: number | null; sessionId: string | null; skipped: { at: number; text: string } | null }[];
  jobs: readonly { title: string; stage: string; updatedAt: number }[];
}

const STAGE_KINDS: Readonly<Partial<Record<string, MorningRow['kind']>>> = { merged: 'done', 'pr-ready': 'review', 'needs-info': 'stopped', 'needs-human': 'stopped', stopped: 'stopped', rejected: 'stopped' };

function nightRow({ text, status, detail, branch, agent, sessionId }: NightItem & { agent: string }): MorningRow | null {
  const note = detail ? ` ${detail}` : '';
  if (status === 'review') return { kind: 'review', text: `${agent}: ${text} (${branch ?? 'no branch'})${note}`, sessionId };
  if (status === 'failed' || status === 'missed') return { kind: 'stopped', text: `${text}: ${detail}`, sessionId };
  return status === 'running' && detail ? { kind: 'stopped', text: `${text}: ${detail}`, sessionId } : null;
}

export function morningRows({ night, schedules, jobs }: MorningSources, since: number): MorningRow[] {
  const nightRows = night.filter((item) => item.endedAt === null || item.endedAt >= since).map(nightRow);
  const scheduleRows = schedules.flatMap(({ name, ranAt, sessionId, skipped }): MorningRow[] => [
    ...(ranAt !== null && ranAt >= since ? [{ kind: 'done' as const, text: `Scheduled task “${name}” started`, sessionId }] : []),
    ...(skipped && skipped.at >= since ? [{ kind: 'stopped' as const, text: `Scheduled task “${name}” did not start: ${skipped.text}`, sessionId: null }] : []),
  ]);
  const jobRows = jobs
    .filter((job) => job.updatedAt >= since)
    .flatMap(({ title, stage }): MorningRow[] => {
      const kind = STAGE_KINDS[stage];
      const why = kind === 'done' ? '' : ` (${stage})`;
      return kind ? [{ kind, text: `Factory: ${title}${why}`, sessionId: null }] : [];
    });
  return [...nightRows.filter((row) => row !== null), ...scheduleRows, ...jobRows];
}

/** "2 done, 1 stopped, 3 to review". */
export function morningWords(rows: readonly MorningRow[]): string {
  const count = (kind: MorningRow['kind']): number => rows.filter((row) => row.kind === kind).length;
  return `${count('done')} done, ${count('stopped')} stopped, ${count('review')} to review`;
}

/** Whether today's summary is due: the time has passed and none went out today. */
export function isMorningDue(morningAt: string, lastDay: string, now: Date): boolean {
  return morningAt !== '' && lastDay !== now.toDateString() && now.getHours() * 60 + now.getMinutes() >= minutesOf(morningAt);
}

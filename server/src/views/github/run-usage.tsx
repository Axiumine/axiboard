// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A run's Usage page: how long each job ran, and all of them together.
import type { ReactNode } from 'react';
import { formatDuration, usageRows } from '@axiboard/shared/actions-model';
import type { Job } from '@axiboard/shared/remote/dto-actions';
import { List, type ListRow } from '../../ui/list';
import { plainText } from '../../ui/plain-text';
import { Message } from '../../ui/state';
import { lookOf } from './actions-data';

const NOTE = "GitHub no longer gives billable minutes through its API: this is each job's run time, from its start to its end.";

interface UsageRow {
  /** null for the line of the sum, which the cursor passes over. */
  readonly jobId: number | null;
  readonly row: ListRow;
}

export function RunUsage({ jobs, focused, onOpen }: Readonly<{ jobs: readonly Job[]; focused: boolean; onOpen: (jobId: number) => void }>): ReactNode {
  const usage = usageRows(jobs, Date.now());
  const rows: UsageRow[] = usage.rows.map((one) => {
    const { mark, tone } = lookOf(one.state.bucket);
    return { jobId: one.id, row: { mark, tone, title: plainText(one.name), detail: formatDuration(one.ms) || '–' } };
  });
  // With no job there is no sum, and nothing that enter could open.
  if (rows.length) rows.push({ jobId: null, row: { title: 'Total', detail: formatDuration(usage.total) } });
  return (
    <>
      <List items={rows} keyOf={(one) => String(one.jobId)} row={(one) => one.row} skips={(one) => one.jobId === null} focused={focused} onOpen={(one) => onOpen(Number(one.jobId))} empty="No jobs yet." />
      <Message text={NOTE} />
    </>
  );
}

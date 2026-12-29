// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The jobs that have not started, how long each has waited and why, read again every 30 seconds; `c` chooses the
// columns, `x` cancels the run of the one under the cursor.
import { useState, type ReactNode } from 'react';
import { COLUMNS, DEFAULT_COLUMNS, reasonInfo, toggleColumn, waitedFor, type ColumnKey } from '@axiboard/shared/actions-pending-model';
import type { RepoRef } from '@axiboard/shared/issues-model';
import type { PendingJob, PendingJobsAnswer } from '@axiboard/shared/remote/dto-actions';
import { useKeys, useLoaded } from '../../ui/hooks';
import { Message, State, Table, type Column } from '../../ui/kit';
import { pickMany } from '../forges/dialogs';
import { useEvery } from '../forges/hooks';
import { withRemote } from '../forges/repo';
import { answered, joined, plural, type Succeeded } from '../forges/text';
import { askedEdit, useActionsContext, type ActionsContext } from './actions-data';

const PENDING_POLL_MS = 30_000;

type Answer = Succeeded<PendingJobsAnswer>;

const linkOf = (job: PendingJob): string => job.url;

const TEXTS: Record<ColumnKey, (job: PendingJob, answer: Answer) => string> = {
  waiting: (job) => waitedFor(job.since, Date.now()),
  reason: (job) => reasonInfo(job.reason).text,
  state: (job) => job.state,
  workflow: (job) => job.workflow,
  job: (job) => job.job,
  title: (job) => job.title,
  branch: (job) => job.branch,
  event: (job) => job.event,
  actor: (job) => job.actor,
  labels: (job) => job.labels.join(', '),
  repository: (_job, answer) => answer.repo,
  owner: (_job, answer) => answer.owner,
  link: linkOf,
};

/** The link takes a whole line of its own: `.` copies it instead of a column. */
const columnsOf = (chosen: readonly ColumnKey[], answer: Answer): Column<PendingJob>[] =>
  COLUMNS.filter((column) => chosen.includes(column.key) && column.key !== 'link').map(({ key, label }) => ({
    title: label,
    text: (job) => TEXTS[key](job, answer),
    ...(key === 'waiting' ? { width: 9 } : {}),
    ...(key === 'reason' ? { tone: (job: PendingJob) => (reasonInfo(job.reason).stuck ? 'danger' : undefined) } : {}),
  }));

interface ListedProps {
  readonly context: ActionsContext;
  readonly answer: Answer;
  readonly focused: boolean;
  readonly onRun: (runId: number) => void;
}

function Listed({ context, answer, focused, onRun }: ListedProps): ReactNode {
  const [columns, setColumns] = useState<readonly ColumnKey[]>(DEFAULT_COLUMNS);
  const [selected, setSelected] = useState<string>();
  const job = answer.jobs.find((one) => one.key === selected) ?? answer.jobs[0];
  const choose = async (): Promise<void> => {
    const choices = COLUMNS.filter((column) => column.key !== 'link').map((column) => ({ id: column.key, title: column.label }));
    const chosen = await pickMany(context.dialogs, 'Columns', choices, columns);
    if (!chosen) return;
    const next = COLUMNS.reduce<ColumnKey[]>((list, column) => (list.includes(column.key) === chosen.has(column.key) ? list : toggleColumn(list, column.key)), [...columns]);
    setColumns(next);
  };
  const cancel = (run: PendingJob) => askedEdit(context, { title: 'Cancel workflow', text: `Cancel ${run.workflow}: ${run.job}?`, yes: 'Cancel run' }, { kind: 'cancel', runId: run.runId });
  useKeys(focused, [
    { key: 'c', label: 'columns', run: () => void choose() },
    ...(job
      ? [
          { key: 'x', label: 'cancel run', run: () => void cancel(job) },
          { key: '.', label: 'copy link', run: () => context.copy(linkOf(job)) },
        ]
      : []),
  ]);
  return (
    <>
      <Message text={joined(plural(answer.jobs.length, 'job'), job && reasonInfo(job.reason).hint)} />
      <Table items={answer.jobs} keyOf={(one) => one.key} columns={columnsOf(columns, answer)} focused={focused} onSelect={(one) => setSelected(one.key)} onOpen={(one) => onRun(one.runId)} filterable empty="No job is waiting." />
    </>
  );
}

export function Pending({ repo, focused, onRun }: Readonly<{ repo: RepoRef; focused: boolean; onRun: (runId: number) => void }>): ReactNode {
  const pending = useLoaded('pending', async (link) => answered(await link.request('get-actions-pending', repo.projectId, repo.folder, withRemote(repo, {})), 'The pending jobs could not be read.'));
  const context = useActionsContext(repo, pending.reload);
  useEvery(focused ? PENDING_POLL_MS : false, pending.reload, pending.loading);
  useKeys(focused, [{ key: 'r', label: 'read again', run: pending.reload }]);
  return (
    <>
      <Message text="Pending jobs" tone="text" />
      {pending.data?.truncated ? <Message text={`Only the newest ${plural(pending.data.runs, 'unfinished run')} are looked at.`} tone="warning" /> : null}
      <State of={pending}>{(answer) => <Listed context={context} answer={answer} focused={focused} onRun={onRun} />}</State>
    </>
  );
}

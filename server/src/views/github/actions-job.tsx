// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A job: its steps, the log of each finished step (GitHub gives it once the step is over) and of the whole job, read
// again while it runs.
import type { ReactNode } from 'react';
import { formatDuration, isActive, logLines, missingStepLog, runDuration } from '@axiboard/shared/actions-model';
import { pollDelay } from '@axiboard/shared/actions-screen-model';
import type { RepoRef } from '@axiboard/shared/issues-model';
import type { Job, JobAnswer, Step } from '@axiboard/shared/remote/dto-actions';
import { useKeys, useLoaded } from '../../ui/hooks';
import { List, LogText, Message, State, type ListRow } from '../../ui/kit';
import { menu } from '../forges/dialogs';
import { useEvery } from '../forges/hooks';
import { withRemote } from '../forges/repo';
import { saveAsked } from '../files/save-copy';
import { answered, joined, type Succeeded } from '../forges/text';
import { editActions, stateOf, useActionsContext, type ActionsContext } from './actions-data';

/** A log as GitHub Actions writes it, its marks read. */
export const plainLog = (text: string): string =>
  logLines(text)
    .map((line) => (line.kind === 'group' ? `▸ ${line.text}` : line.text))
    .join('\n');

const spentOn = (item: { status: string | null; startedAt: string | null; completedAt: string | null }): string => formatDuration(runDuration({ startedAt: item.startedAt, status: item.status, updatedAt: item.completedAt }, Date.now(), [item]));

const stepRow = (step: Step): ListRow => {
  const { mark, tone, label } = stateOf(step);
  return { mark, tone, title: `${step.number}. ${step.name}`, detail: joined(label, spentOn(step)) };
};

function emptyText(job: Job): string {
  if (job.conclusion === 'skipped') return 'This job was skipped: it ran no steps.';
  return isActive(job.status) ? 'This job has not started its steps yet.' : 'This job has no steps.';
}

/** Why a step has no log to read yet, or null. */
function stepWait(step: Step): string | null {
  if (step.status === 'completed') return null;
  return step.status === 'in_progress' ? 'This step is running. GitHub gives its log once it has finished.' : 'This step has not started yet.';
}

export function StepLog({ repo, job, step, focused }: Readonly<{ repo: RepoRef; job: Job; step: Step; focused: boolean }>): ReactNode {
  const log = useLoaded(`step ${job.id} ${step.number}`, async (link) => {
    const answer = await link.request('get-actions-step-log', repo.projectId, repo.folder, withRemote(repo, { jobId: job.id, step: step.number }));
    if (answer.ok || !answer.pending) return answered(answer, 'The log could not be read.');
    return { text: '', truncated: false };
  });
  useKeys(focused, [{ key: 'r', label: 'try again', run: log.reload }]);
  return (
    <>
      <Message text={`${job.name} · ${step.name}`} tone="text" />
      {log.data?.truncated ? <Message text={CUT} tone="warning" /> : null}
      <State of={log}>{({ text }) => <LogText text={plainLog(text)} focused={focused} empty={missingStepLog(isActive(job.status))} />}</State>
    </>
  );
}

const CUT = 'Only the end of the log is shown.';

/** The text of a whole job's log and whether it was cut: the method's answer is not typed. */
function textOf(answer: unknown): { text: string; truncated: boolean } {
  if (answer && typeof answer === 'object' && 'text' in answer) return { text: String(answer.text), truncated: 'truncated' in answer && answer.truncated === true };
  const why = answer && typeof answer === 'object' && 'error' in answer ? String(answer.error) : '';
  throw new Error(why || 'The log could not be read.');
}

export function JobLog({ repo, job, focused }: Readonly<{ repo: RepoRef; job: Job; focused: boolean }>): ReactNode {
  const log = useLoaded(`job-log ${job.id}`, async (link) => textOf(await link.request('get-actions-job-log', repo.projectId, repo.folder, withRemote(repo, { jobId: job.id }))));
  return (
    <>
      <Message text={`${job.name} · log`} tone="text" />
      {log.data?.truncated ? <Message text={CUT} tone="warning" /> : null}
      <State of={log}>{({ text }) => <LogText text={plainLog(text)} focused={focused} />}</State>
    </>
  );
}

export interface JobPlaces {
  readonly step: (job: Job, step: Step) => void;
  readonly log: (job: Job) => void;
}

async function rerunJob(context: ActionsContext, job: Job): Promise<void> {
  const chosen = await context.dialogs.pick({
    title: `Re-run ${job.name}?`,
    choices: [
      { id: 'run', title: 'Re-run job' },
      { id: 'debug', title: 'With debug logging' },
    ],
  });
  if (chosen !== null) await editActions(context, { kind: 'rerun-job', jobId: job.id, ...(chosen === 'debug' ? { debug: true } : {}) });
}

function jobMenu(context: ActionsContext, job: Job, places: JobPlaces): Promise<void> {
  const { link, dialogs, ref } = context;
  const download = () => saveAsked(context, () => link.request('prepare-actions-log', ref.projectId, ref.folder, withRemote(ref, { jobId: job.id })));
  return menu(dialogs, job.name, [
    !isActive(job.status) && { title: 'Show the whole log', run: () => places.log(job) },
    !isActive(job.status) && { title: 'Re-run job…', run: () => rerunJob(context, job) },
    !isActive(job.status) && link.has('prepare-actions-log') && { title: 'Download log', run: download },
    { title: 'Copy the address', run: () => context.copy(job.url) },
  ]);
}

function Shown({ context, answer, focused, places }: Readonly<{ context: ActionsContext; answer: Succeeded<JobAnswer>; focused: boolean; places: JobPlaces }>): ReactNode {
  const { job, annotations } = answer;
  const state = stateOf(job);
  useKeys(focused, [{ key: '.', label: 'actions', run: () => void jobMenu(context, job, places) }]);
  const open = (step: Step): void => {
    const wait = stepWait(step);
    if (wait) context.dialogs.notice(wait);
    else places.step(job, step);
  };
  return (
    <>
      <Message text={job.name} tone="text" />
      <Message text={joined(state.label, spentOn(job), job.runnerName, job.labels.join(', '))} />
      {annotations.map((one) => (
        <Message key={`${one.path}:${one.startLine} ${one.message}`} text={`${one.level}: ${one.message}`} tone={one.level === 'failure' ? 'danger' : 'warning'} />
      ))}
      <List items={job.steps} keyOf={(step) => String(step.number)} row={stepRow} focused={focused} onOpen={open} empty={emptyText(job)} />
    </>
  );
}

export function JobPage({ repo, jobId, focused, places }: Readonly<{ repo: RepoRef; jobId: number; focused: boolean; places: JobPlaces }>): ReactNode {
  const job = useLoaded(`job ${jobId}`, async (link) => answered(await link.request('get-actions-job', repo.projectId, repo.folder, withRemote(repo, { jobId })), 'The job could not be read.'));
  const context = useActionsContext(repo, job.reload);
  const data = job.data;
  useEvery(focused ? pollDelay(data, !!data && isActive(data.job.status)) : false, job.reload, job.loading);
  useKeys(focused, [{ key: 'r', label: 'read again', run: job.reload }]);
  return <State of={job}>{(answer) => <Shown context={context} answer={answer} focused={focused} places={places} />}</State>;
}

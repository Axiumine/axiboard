// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A job: its annotations and steps, each unfolding on its log (GitHub gives it once the step is over), and the whole
// job's log. It is read again while it runs. The failed steps and the ones running are open at first.
import { useMemo, useRef, type ReactNode } from 'react';
import { isActive } from '@axiboard/shared/actions-model';
import { pollDelay } from '@axiboard/shared/actions-screen-model';
import type { RepoRef } from '@axiboard/shared/issues-model';
import type { Job, JobAnswer, Step } from '@axiboard/shared/remote/dto-actions';
import { useKeys, useLoaded } from '../../ui/hooks';
import { Message, plainText, State } from '../../ui/kit';
import { saveAsked } from '../files/save-copy';
import { menu } from '../forges/dialogs';
import { useEvery } from '../forges/hooks';
import { isOpen } from '../forges/log-model';
import { ActionsLog, LogView, useFolds, useTimestamps, type Folding } from '../forges/log-view';
import { withRemote } from '../forges/repo';
import { answered, joined, type Succeeded } from '../forges/text';
import { BudgetWarning } from './actions-budget';
import { editActions, stateOf, useActionsContext, type ActionsContext } from './actions-data';
import { CUT, jobRows, spentOn, stepFold, stepId } from './run-job-rows';
import { useStepLogs } from './run-step-logs';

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
      <Message text={plainText(`${job.name} · log`)} tone="text" />
      {log.data?.truncated ? <Message text={CUT} tone="warning" /> : null}
      <State of={log}>{({ text }) => <ActionsLog text={text} focused={focused} />}</State>
    </>
  );
}

export interface JobPlaces {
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

interface JobView {
  readonly places: JobPlaces;
  readonly folding: Folding;
  readonly timestamps: boolean;
  readonly toggleTimestamps: () => void;
}

function jobMenu(context: ActionsContext, job: Job, view: JobView): Promise<void> {
  const { link, dialogs, ref } = context;
  const over = !isActive(job.status);
  const download = () => saveAsked(context, () => link.request('prepare-actions-log', ref.projectId, ref.folder, withRemote(ref, { jobId: job.id })));
  return menu(dialogs, job.name, [
    over && { title: 'Show the whole log', run: () => view.places.log(job) },
    { title: view.timestamps ? 'Hide timestamps' : 'Show timestamps', run: view.toggleTimestamps },
    { title: 'Expand all steps', run: () => view.folding.all(true) },
    { title: 'Collapse all steps', run: () => view.folding.all(false) },
    over && { title: 'Re-run job…', run: () => rerunJob(context, job) },
    over && link.has('prepare-actions-log') && { title: 'Download log', run: download },
    { title: 'Copy the address', run: () => context.copy(job.url) },
  ]);
}

/** The steps that open by themselves, as on GitHub: at first the failed ones, and each one that is running. */
function useAutoOpen(steps: readonly Step[]): ReadonlySet<number> {
  const opened = useRef<Set<number> | null>(null);
  const first = !opened.current;
  opened.current ??= new Set();
  for (const step of steps) if (step.status === 'in_progress' || (first && step.conclusion === 'failure')) opened.current.add(step.number);
  return opened.current;
}

function emptyText(job: Job): string {
  if (job.conclusion === 'skipped') return 'This job was skipped: it ran no steps.';
  return isActive(job.status) ? 'This job has not started its steps yet.' : 'This job has no steps.';
}

interface ShownProps {
  readonly context: ActionsContext;
  readonly answer: Succeeded<JobAnswer>;
  readonly focused: boolean;
  readonly places: JobPlaces;
}

function Shown({ context, answer, focused, places }: ShownProps): ReactNode {
  const { job, annotations } = answer;
  const folding = useFolds();
  const [timestamps, toggleTimestamps] = useTimestamps();
  const auto = useAutoOpen(job.steps);
  const wanted = job.steps.filter((step) => step.status === 'completed' && isOpen(folding.folds, stepId(step.number), stepFold(auto, step.number))).map((step) => step.number);
  const { logs, retry } = useStepLogs(context.ref, job, wanted);
  const rows = useMemo(() => jobRows(job, annotations, { auto, logs }), [job, annotations, auto, logs]);
  useKeys(focused, [
    { key: '.', label: 'actions', run: () => void jobMenu(context, job, { places, folding, timestamps, toggleTimestamps }) },
    { key: 'r', run: retry },
  ]);
  const state = stateOf(job);
  return (
    <>
      <Message text={plainText(job.name)} tone="text" />
      <Message text={joined(state.label, spentOn(job), job.runnerName, job.labels.join(', '))} />
      <BudgetWarning rate={answer.rate} />
      <LogView rows={rows} folding={folding} focused={focused} empty={emptyText(job)} />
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

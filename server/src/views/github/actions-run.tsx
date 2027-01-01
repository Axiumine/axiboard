// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A run: its state, the jobs, annotations and artifacts, the deployments that wait for a review, and its attempts.
import { useState, type ReactNode } from 'react';
import { formatBytes, formatDuration, runDuration, runStillGoing, shortSha, triggerText } from '@axiboard/shared/actions-model';
import { pollDelay } from '@axiboard/shared/actions-screen-model';
import type { Artifact, RunAnswer } from '@axiboard/shared/remote/dto-actions';
import { useKeys, useLoaded, type Loaded } from '../../ui/hooks';
import { List, Message, plainText, State, Tabs, type ListRow, type Tab } from '../../ui/kit';
import { menu } from '../forges/dialogs';
import { useEvery } from '../forges/hooks';
import { withRemote } from '../forges/repo';
import { saveAsked } from '../files/save-copy';
import { answered, joined, when, type Succeeded } from '../forges/text';
import { BudgetWarning } from './actions-budget';
import { askedEdit, stateOf, useActionsContext, type ActionsContext } from './actions-data';
import { runActions, type RunPlaces } from './run-actions';
import { RunGraph, useOpenNodes, type OpenNodes } from './run-graph';
import { RunUsage } from './run-usage';

export type ReadRun = Succeeded<RunAnswer>;

export interface RunPagePlaces extends RunPlaces {
  readonly job: (jobId: number) => void;
  readonly review: (run: ReadRun) => void;
}

const TABS = [
  { id: 'jobs', title: 'Jobs' },
  { id: 'annotations', title: 'Annotations' },
  { id: 'artifacts', title: 'Artifacts' },
  { id: 'usage', title: 'Usage' },
] as const;

const placeOf = (path: string, line: number | null): string => (line === null ? path : `${path}:${line}`);

function Annotations({ answer, focused }: Readonly<{ answer: ReadRun; focused: boolean }>): ReactNode {
  const items = Object.values(answer.annotations).flatMap((job) => job.items);
  const rows = items.map((item, at) => ({ item, at }));
  const row = ({ item }: (typeof rows)[number]): ListRow => ({
    mark: item.level === 'failure' ? '✕' : '!',
    tone: item.level === 'failure' ? 'danger' : 'warning',
    title: plainText(item.message),
    detail: joined(item.title, item.path && placeOf(item.path, item.startLine)),
  });
  return <List items={rows} keyOf={(one) => String(one.at)} row={row} focused={focused} empty="No annotations." />;
}

function artifactMenu(context: ActionsContext, artifact: Artifact, canWrite: boolean): Promise<void> {
  const { link, dialogs, ref } = context;
  const download = () => saveAsked(context, () => link.request('prepare-actions-artifact', ref.projectId, ref.folder, withRemote(ref, { artifactId: artifact.id, name: `${artifact.name}.zip` })));
  const remove = { title: `Delete ${artifact.name}?`, text: 'The artifact is deleted on GitHub. This cannot be undone.', yes: 'Delete' };
  return menu(dialogs, artifact.name, [link.has('prepare-actions-artifact') && { title: `Download ${artifact.name}`, run: download }, canWrite && { title: `Delete ${artifact.name}`, run: () => askedEdit(context, remove, { kind: 'delete-artifact', artifactId: artifact.id }) }]);
}

function Artifacts({ answer, focused, onOpen }: Readonly<{ answer: ReadRun; focused: boolean; onOpen: (artifact: Artifact) => void }>): ReactNode {
  const row = (artifact: Artifact): ListRow => ({ title: plainText(artifact.name), detail: joined(formatBytes(artifact.size), artifact.expiresAt && `expires ${when(artifact.expiresAt)}`) });
  return <List items={answer.artifacts} keyOf={(artifact) => String(artifact.id)} row={row} focused={focused} onOpen={onOpen} empty="No artifacts." />;
}

function summaryOf(answer: ReadRun): string[] {
  const { run } = answer;
  const attempt = answer.attempts > 1 && `attempt ${answer.attempt} of ${answer.attempts}`;
  const waiting = answer.pendingDeployments.map((one) => one.environment.name);
  return [
    joined(stateOf(run).label, `${run.workflow} #${run.number}`, run.branch, shortSha(run.sha), triggerText(run), formatDuration(runDuration(run, Date.now(), answer.jobs)), attempt),
    ...answer.approvals.map((one) => joined(`${one.user} ${one.state}`, one.environments.join(', '), one.comment)),
    waiting.length ? `Waiting for review: ${waiting.join(', ')} (v)` : '',
  ].filter(Boolean);
}

export interface RunPageProps {
  readonly context: ActionsContext;
  readonly answer: ReadRun;
  readonly canWrite: boolean;
  readonly focused: boolean;
  readonly places: RunPagePlaces;
  readonly onAttempt: (attempt: number) => void;
}

async function pickAttempt({ context, answer, onAttempt }: RunPageProps): Promise<void> {
  const choices = Array.from({ length: answer.attempts }, (_, at) => answer.attempts - at).map((n) => ({ id: String(n), title: n === answer.attempts ? `Latest #${n}` : `Attempt #${n}` }));
  const chosen = await context.dialogs.pick({ title: 'Attempts', choices, initial: String(answer.attempt) });
  if (chosen !== null) onAttempt(Number(chosen));
}

function runMenuOfPage(props: RunPageProps): Promise<void> {
  const { context, answer, canWrite, places } = props;
  const { link, ref } = context;
  const { run } = answer;
  const logs = () => saveAsked(context, () => link.request('prepare-actions-log', ref.projectId, ref.folder, withRemote(ref, { runId: run.id, attempt: answer.attempt })));
  const more = [...(answer.attempts > 1 ? [{ title: 'Attempts…', run: () => pickAttempt(props) }] : []), ...(link.has('prepare-actions-log') ? [{ title: 'Download log archive', run: logs }] : [])];
  return runActions(context, run, { canWrite, places, onPage: true, more });
}

function tabsOf(answer: ReadRun): Tab[] {
  const annotations = Object.values(answer.annotations).reduce((all, job) => all + job.total, 0);
  const counts = { jobs: answer.jobs.length, annotations, artifacts: answer.artifacts.length, usage: '' };
  return TABS.map(({ id, title }) => ({ id, title: `${title} ${counts[id]}`.trim() }));
}

function TabBody({ tab, nodes, ...props }: Readonly<RunPageProps & { tab: string; nodes: OpenNodes }>): ReactNode {
  const { context, answer, canWrite, focused, places } = props;
  if (tab === 'annotations') return <Annotations answer={answer} focused={focused} />;
  if (tab === 'artifacts') return <Artifacts answer={answer} focused={focused} onOpen={(artifact) => void artifactMenu(context, artifact, canWrite)} />;
  if (tab === 'usage') return <RunUsage jobs={answer.jobs} focused={focused} onOpen={places.job} />;
  return (
    <>
      {answer.workflow.error ? <Message text={plainText(`The graph follows the jobs GitHub lists: ${answer.workflow.error}`)} /> : null}
      <RunGraph answer={answer} nodes={nodes} focused={focused} onOpen={places.job} />
    </>
  );
}

function Shown(props: RunPageProps): ReactNode {
  const { answer, focused, places } = props;
  const [tab, setTab] = useState('jobs');
  const nodes = useOpenNodes();
  const waiting = answer.pendingDeployments.some((one) => one.canApprove);
  useKeys(focused, [{ key: '.', label: 'actions', run: () => void runMenuOfPage(props) }, ...(waiting ? [{ key: 'v', label: 'review', run: () => places.review(answer) }] : [])]);
  return (
    <>
      <Message text={plainText(answer.run.title)} tone="text" />
      {summaryOf(answer).map((line) => (
        <Message key={line} text={plainText(line)} />
      ))}
      <BudgetWarning rate={answer.rate} />
      <Tabs tabs={tabsOf(answer)} active={tab} onChange={setTab} focused={focused} />
      <TabBody {...props} tab={tab} nodes={nodes} />
    </>
  );
}

function useRun(context: ActionsContext['ref'], runId: number, attempt: number | null): Loaded<ReadRun> {
  return useLoaded(`run ${runId} ${attempt ?? ''}`, async (link) => answered(await link.request('get-actions-run', context.projectId, context.folder, withRemote(context, { runId, ...(attempt ? { attempt } : {}) })), 'The run could not be read.'));
}

export interface RunProps {
  readonly repo: ActionsContext['ref'];
  readonly runId: number;
  readonly focused: boolean;
  readonly places: RunPagePlaces;
}

export function RunPage({ repo, runId, focused, places }: RunProps): ReactNode {
  const [attempt, setAttempt] = useState<number | null>(null);
  const run = useRun(repo, runId, attempt);
  const workflows = useLoaded(`workflows-of ${repo.folder}`, async (link) => answered(await link.request('get-actions-workflows', repo.projectId, repo.folder, withRemote(repo, {})), 'The workflows could not be read.'));
  const context = useActionsContext(repo, run.reload);
  const data = run.data;
  useEvery(focused ? pollDelay(data, !!data && runStillGoing(data.run, data.jobs)) : false, run.reload, run.loading);
  useKeys(focused, [{ key: 'r', label: 'read again', run: run.reload }]);
  return <State of={run}>{(answer) => <Shown context={context} answer={answer} canWrite={!!workflows.data?.repo.canWrite} focused={focused} places={places} onAttempt={setAttempt} />}</State>;
}

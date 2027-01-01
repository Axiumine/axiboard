// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A pipeline: its stages and jobs, the pipelines they started, the test report and the variables it ran with, read again
// while it goes.
import { useState, type ReactNode } from 'react';
import { bucketOf, durationText, isActive, jobCounts, PIPELINE_ACTION_COPY, pipelineActions, pipelineTitle, pollDelay, sourceWords, statusWords, type Bucket, type PipelineAction } from '@axiboard/shared/gitlab-ci-model';
import type { RepoRef } from '@axiboard/shared/issues-model';
import type { JobRow, PipelineAnswer, PipelineRow } from '@axiboard/shared/remote/dto-gitlab';
import { useKeys, useLoaded } from '../../ui/hooks';
import { List, Message, plainText, State, Tabs, type ListRow, type Tone } from '../../ui/kit';
import { menu } from '../forges/dialogs';
import { useEvery } from '../forges/hooks';
import { withRemote } from '../forges/repo';
import { joined, when } from '../forges/text';
import { editPipelines, gitlabAnswer, useGitlabContext, type GitlabContext } from './gitlab-data';
import { pipelineLinks, ranOf, useOpenMr } from './pipeline-links';
import { PipelineVariables } from './pipeline-variables';

export const LOOKS: Record<Bucket, { mark: string; tone: Tone }> = {
  success: { mark: '✓', tone: 'ok' },
  failed: { mark: '✕', tone: 'danger' },
  running: { mark: '●', tone: 'warning' },
  pending: { mark: '○', tone: 'muted' },
  canceled: { mark: '⊘', tone: 'muted' },
  skipped: { mark: '⊘', tone: 'muted' },
  manual: { mark: '▷', tone: 'info' },
};

type Read = Extract<PipelineAnswer, { ok: true }>;

type Downstream = NonNullable<JobRow['downstream']>;

/** A pipeline of this project opens here; one of another stays on GitLab. */
const isHere = (downstream: Downstream, projectId: number | null): boolean => downstream.projectId === null || downstream.projectId === projectId;

function downstreamText(downstream: Downstream, projectId: number | null): string {
  const other = isHere(downstream, projectId) ? '' : ' (another project)';
  return `Downstream pipeline #${downstream.id}: ${statusWords(downstream.status).toLowerCase()}${other}`;
}

function jobRow(job: JobRow, projectId: number | null): ListRow {
  const { downstream } = job;
  const started = downstream ? downstreamText(downstream, projectId) : '';
  return { ...LOOKS[bucketOf(job.status)], title: plainText(`${job.stage} › ${job.name}`), detail: joined(statusWords(job.status), job.allowFailure && 'allowed to fail', durationText(job.duration), started) };
}

export async function actOnPipeline(context: GitlabContext, pipeline: PipelineRow, action: PipelineAction): Promise<void> {
  const copy = PIPELINE_ACTION_COPY[action];
  if (await context.dialogs.confirm({ title: copy.title, text: plainText(`${pipelineTitle(pipeline)}\n\n${copy.text}`), yes: copy.confirm, danger: true })) await editPipelines(context, { kind: `${action}-pipeline`, pipelineId: pipeline.id });
}

interface PageActs {
  readonly openMr: (iid: number) => void;
  /** The pipeline was deleted: its page has nothing left to show. */
  readonly onGone: () => void;
}

async function remove(context: GitlabContext, pipeline: PipelineRow, onGone: () => void): Promise<void> {
  const text = `Are you sure you want to permanently delete pipeline #${pipeline.iid ?? pipeline.id}, with its jobs, logs and artifacts? This cannot be undone.`;
  if (!(await context.dialogs.confirm({ title: 'Delete pipeline?', text, yes: 'Yes, permanently delete this pipeline', danger: true }))) return;
  if (await editPipelines(context, { kind: 'delete-pipeline', pipelineId: pipeline.id })) onGone();
}

function pipelineMenu(context: GitlabContext, pipeline: PipelineRow, { openMr, onGone }: PageActs): Promise<void> {
  return menu(context.dialogs, pipelineTitle(pipeline), [
    ...pipelineActions(pipeline).map((action) => ({ title: PIPELINE_ACTION_COPY[action].title, run: () => actOnPipeline(context, pipeline, action) })),
    !isActive(pipeline.status) && { title: 'Delete pipeline…', run: () => remove(context, pipeline, onGone) },
    ...pipelineLinks({ copy: context.copy, openMr }, pipeline),
  ]);
}

function factsOf({ pipeline, stages, summary }: Read): string[] {
  return [
    joined(statusWords(pipeline.status), ranOf(pipeline), pipeline.sha.slice(0, 8), sourceWords(pipeline.source), pipeline.user?.name, when(pipeline.createdAt), durationText(pipeline.duration), pipeline.coverage && `coverage ${pipeline.coverage}%`),
    jobCounts(stages),
    summary ? `Tests: ${summary.total} total, ${summary.failed} failed, ${summary.error} errors, ${summary.skipped} skipped` : '',
    pipeline.yamlErrors ?? '',
  ].filter(Boolean);
}

interface Places {
  readonly onJob: (jobId: number) => void;
  readonly onPipeline: (id: number) => void;
}

/** A job opens its page; one that started another pipeline opens that one. */
function openerOf(context: GitlabContext, { onJob, onPipeline }: Places, projectId: number | null): (job: JobRow) => void {
  return ({ id, downstream }) => {
    if (!downstream) onJob(id);
    else if (isHere(downstream, projectId)) onPipeline(downstream.id);
    else if (downstream.webUrl) context.copy(downstream.webUrl);
    else context.dialogs.notice('GitLab gave no address for that pipeline.', 'error');
  };
}

type ShownProps = Places & Readonly<{ data: Read; context: GitlabContext; focused: boolean }>;

function Jobs({ data, context, focused, onJob, onPipeline }: ShownProps): ReactNode {
  const { projectId } = data.pipeline;
  const open = openerOf(context, { onJob, onPipeline }, projectId);
  const jobs = data.stages.flatMap((stage) => stage.jobs);
  return <List items={jobs} keyOf={(job) => String(job.id)} row={(job) => jobRow(job, projectId)} focused={focused} onOpen={open} empty="No jobs." />;
}

function Shown(props: ShownProps): ReactNode {
  const { data, focused } = props;
  const [tab, setTab] = useState('jobs');
  const variables = data.variables ?? [];
  const tabs = [
    { id: 'jobs', title: 'Jobs' },
    { id: 'variables', title: `Variables ${variables.length}` },
  ];
  return (
    <>
      <Message text={plainText(pipelineTitle(data.pipeline))} tone="text" />
      {factsOf(data).map((fact) => (
        <Message key={fact} text={plainText(fact)} />
      ))}
      {variables.length ? <Tabs tabs={tabs} active={tab} onChange={setTab} focused={focused} /> : null}
      {tab === 'variables' && variables.length ? <PipelineVariables variables={variables} focused={focused} /> : <Jobs {...props} />}
    </>
  );
}

type PipelinePageProps = Places & Readonly<{ repo: RepoRef; id: number; focused: boolean; onGone: () => void }>;

export function PipelinePage({ repo, id, focused, onJob, onPipeline, onGone }: PipelinePageProps): ReactNode {
  const read = useLoaded(`pipeline ${id}`, async (link) => gitlabAnswer(await link.request('get-gitlab-pipeline', repo.projectId, repo.folder, withRemote(repo, { pipelineId: id }))));
  const context = useGitlabContext(repo, read.reload);
  const openMr = useOpenMr(repo);
  const data = read.data && 'pipeline' in read.data ? read.data : null;
  useEvery(focused ? pollDelay(!!data && isActive(data.pipeline.status)) : false, read.reload, read.loading);
  useKeys(focused, [{ key: 'r', label: 'read again', run: read.reload }, ...(data ? [{ key: '.', label: 'actions', run: () => void pipelineMenu(context, data.pipeline, { openMr, onGone }) }] : [])]);
  return <State of={read}>{() => (data ? <Shown data={data} context={context} focused={focused} onJob={onJob} onPipeline={onPipeline} /> : null)}</State>;
}

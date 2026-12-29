// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A pipeline: its stages and jobs, the test report and the variables it ran with, read again while it goes.
import type { ReactNode } from 'react';
import { bucketOf, durationText, isActive, jobCounts, PIPELINE_ACTION_COPY, pipelineActions, pipelineTitle, pollDelay, statusWords, type Bucket, type PipelineAction } from '@axiboard/shared/gitlab-ci-model';
import type { RepoRef } from '@axiboard/shared/issues-model';
import type { JobRow, PipelineAnswer, PipelineRow } from '@axiboard/shared/remote/dto-gitlab';
import { useKeys, useLoaded } from '../../ui/hooks';
import { List, Message, State, type ListRow, type Tone } from '../../ui/kit';
import { menu } from '../forges/dialogs';
import { useEvery } from '../forges/hooks';
import { withRemote } from '../forges/repo';
import { joined, when } from '../forges/text';
import { editPipelines, gitlabAnswer, useGitlabContext, type GitlabContext } from './gitlab-data';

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

const jobRow = ({ job }: { job: JobRow }): ListRow => ({ ...LOOKS[bucketOf(job.status)], title: `${job.stage} › ${job.name}`, detail: joined(statusWords(job.status), job.allowFailure && 'allowed to fail', durationText(job.duration)) });

export async function actOnPipeline(context: GitlabContext, pipeline: PipelineRow, action: PipelineAction): Promise<void> {
  const copy = PIPELINE_ACTION_COPY[action];
  if (await context.dialogs.confirm({ title: copy.title, text: `${pipelineTitle(pipeline)}\n\n${copy.text}`, yes: copy.confirm, danger: !!copy.destructive })) await editPipelines(context, { kind: `${action}-pipeline`, pipelineId: pipeline.id });
}

async function remove(context: GitlabContext, pipeline: PipelineRow): Promise<void> {
  const text = `${pipelineTitle(pipeline)}\n\nThe pipeline, its jobs and their logs are deleted on GitLab. This cannot be undone.`;
  if (await context.dialogs.confirm({ title: 'Delete pipeline', text, yes: 'Delete', danger: true })) await editPipelines(context, { kind: 'delete-pipeline', pipelineId: pipeline.id });
}

function pipelineMenu(context: GitlabContext, pipeline: PipelineRow): Promise<void> {
  const url = pipeline.webUrl;
  return menu(context.dialogs, pipelineTitle(pipeline), [
    ...pipelineActions(pipeline).map((action) => ({ title: PIPELINE_ACTION_COPY[action].title, run: () => actOnPipeline(context, pipeline, action) })),
    !isActive(pipeline.status) && { title: 'Delete pipeline…', run: () => remove(context, pipeline) },
    !!url && { title: 'Copy link', run: () => context.copy(url) },
  ]);
}

const variableText = (one: { key: string; value: string | null }): string => `${one.key}=${one.value ?? 'hidden'}`;

function factsOf({ pipeline, stages, summary, variables }: Read): string[] {
  return [
    joined(statusWords(pipeline.status), pipeline.ref, pipeline.source, pipeline.user?.name, when(pipeline.createdAt), durationText(pipeline.duration), pipeline.coverage && `coverage ${pipeline.coverage}%`),
    jobCounts(stages),
    summary ? `Tests: ${summary.total} total, ${summary.failed} failed, ${summary.error} errors, ${summary.skipped} skipped` : '',
    variables?.length ? `Variables: ${variables.map(variableText).join(', ')}` : '',
    pipeline.yamlErrors ?? '',
  ].filter(Boolean);
}

export function PipelinePage({ repo, id, focused, onJob }: Readonly<{ repo: RepoRef; id: number; focused: boolean; onJob: (jobId: number) => void }>): ReactNode {
  const read = useLoaded(`pipeline ${id}`, async (link) => gitlabAnswer(await link.request('get-gitlab-pipeline', repo.projectId, repo.folder, withRemote(repo, { pipelineId: id }))));
  const context = useGitlabContext(repo, read.reload);
  const data = read.data && 'pipeline' in read.data ? read.data : null;
  useEvery(focused ? pollDelay(!!data && isActive(data.pipeline.status)) : false, read.reload, read.loading);
  useKeys(focused, [{ key: 'r', label: 'read again', run: read.reload }, ...(data ? [{ key: '.', label: 'actions', run: () => void pipelineMenu(context, data.pipeline) }] : [])]);
  return (
    <State of={read}>
      {() =>
        data ? (
          <>
            <Message text={pipelineTitle(data.pipeline)} tone="text" />
            {factsOf(data).map((fact) => (
              <Message key={fact} text={fact} />
            ))}
            <List items={data.stages.flatMap((stage) => stage.jobs).map((job) => ({ job }))} keyOf={(row) => String(row.job.id)} row={jobRow} focused={focused} onOpen={(row) => onJob(row.job.id)} empty="No jobs." />
          </>
        ) : null
      }
    </State>
  );
}

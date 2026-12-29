// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A job: what it did, its log, read again while it runs, and what may be done with it.
import type { ReactNode } from 'react';
import { durationText, isActive, JOB_ACTION_COPY, jobActions, logLines, pollDelay, statusWords, type JobAction } from '@axiboard/shared/gitlab-ci-model';
import type { RepoRef } from '@axiboard/shared/issues-model';
import type { JobAnswer, JobRow } from '@axiboard/shared/remote/dto-gitlab';
import { useKeys, useLoaded } from '../../ui/hooks';
import { LogText, Message, State } from '../../ui/kit';
import { saveAsked } from '../files/save-copy';
import { menu, type MenuEntry } from '../forges/dialogs';
import { useEvery } from '../forges/hooks';
import { withRemote } from '../forges/repo';
import { joined } from '../forges/text';
import { editPipelines, gitlabAnswer, useGitlabContext, type GitlabContext } from './gitlab-data';

type Read = Extract<JobAnswer, { ok: true }>;

const logText = (raw: string): string =>
  logLines(raw)
    .map((line) => (line.kind === 'section' ? `▸ ${line.text}` : line.text))
    .join('\n');

async function act(context: GitlabContext, job: JobRow, action: JobAction): Promise<void> {
  const copy = JOB_ACTION_COPY[action];
  if (await context.dialogs.confirm({ title: copy.title, text: `${job.name}\n\n${copy.text}`, yes: copy.confirm, danger: !!copy.destructive })) await editPipelines(context, { kind: action, jobId: job.id });
}

async function erase(context: GitlabContext, job: JobRow, kind: 'erase-job' | 'delete-artifacts'): Promise<void> {
  const what = kind === 'erase-job' ? "The job's log and artifacts are erased on GitLab." : "The job's artifacts are deleted on GitLab.";
  if (await context.dialogs.confirm({ title: kind === 'erase-job' ? 'Erase job' : 'Delete artifacts', text: `${job.name}\n\n${what} This cannot be undone.`, yes: 'Delete', danger: true })) await editPipelines(context, { kind, jobId: job.id });
}

function downloads(context: GitlabContext, job: JobRow): MenuEntry[] {
  const { link, ref } = context;
  if (!link.has('prepare-gitlab-download')) return [];
  const save = (what: 'log' | 'artifacts', name: string) => () => saveAsked(context, () => link.request('prepare-gitlab-download', ref.projectId, ref.folder, withRemote(ref, { jobId: job.id, what, name })));
  return [{ title: "Download the job's log", run: save('log', job.name) }, ...(job.hasArchive ? [{ title: "Download the job's artifacts", run: save('artifacts', `${job.name}-artifacts`) }] : [])];
}

function jobMenu(context: GitlabContext, job: JobRow): Promise<void> {
  const over = !isActive(job.status) && job.status !== 'manual';
  const url = job.webUrl;
  return menu(context.dialogs, job.name, [
    ...jobActions(job).map((action) => ({ title: JOB_ACTION_COPY[action].title, run: () => act(context, job, action) })),
    ...downloads(context, job),
    job.artifacts.length > 0 && { title: 'Delete artifacts…', run: () => erase(context, job, 'delete-artifacts') },
    over && !job.erasedAt && { title: 'Erase job…', run: () => erase(context, job, 'erase-job') },
    !!url && { title: 'Copy link', run: () => context.copy(url) },
  ]);
}

function Facts({ answer }: Readonly<{ answer: Read }>): ReactNode {
  const { job, commit } = answer;
  const artifacts = job.artifacts.map((one) => one.filename).join(', ');
  return (
    <>
      <Message text={`${job.stage} › ${job.name}`} tone="text" />
      <Message text={joined(statusWords(job.status), job.ref, durationText(job.duration), job.runner?.description, job.failureReason, job.tags.join(', '))} />
      {commit ? <Message text={joined(commit.shortId, commit.title, commit.author)} /> : null}
      {artifacts ? <Message text={`Artifacts: ${artifacts}`} /> : null}
    </>
  );
}

function Log({ repo, job, focused }: Readonly<{ repo: RepoRef; job: JobRow; focused: boolean }>): ReactNode {
  const going = isActive(job.status);
  const log = useLoaded(`gitlab-log ${job.id}`, async (link) => gitlabAnswer(await link.request('get-gitlab-job-log', repo.projectId, repo.folder, withRemote(repo, { jobId: job.id }))));
  useEvery(focused ? pollDelay(going) : false, log.reload, log.loading);
  return (
    <State of={log}>
      {(answer) => (
        <>
          {'truncated' in answer && answer.truncated ? <Message text="Only the end of the log is shown." /> : null}
          <LogText text={'text' in answer ? logText(answer.text) : ''} focused={focused} empty={going ? 'No output yet' : 'This job has no log.'} />
        </>
      )}
    </State>
  );
}

export function JobPage({ repo, jobId, focused }: Readonly<{ repo: RepoRef; jobId: number; focused: boolean }>): ReactNode {
  const read = useLoaded(`gitlab-job ${jobId}`, async (link) => gitlabAnswer(await link.request('get-gitlab-job', repo.projectId, repo.folder, withRemote(repo, { jobId }))));
  const context = useGitlabContext(repo, read.reload);
  const data = read.data && 'job' in read.data ? read.data : null;
  useEvery(focused ? pollDelay(!!data && isActive(data.job.status)) : false, read.reload, read.loading);
  useKeys(focused, [{ key: 'r', label: 'read again', run: read.reload }, ...(data ? [{ key: '.', label: 'actions', run: () => void jobMenu(context, data.job) }] : [])]);
  return (
    <State of={read}>
      {() =>
        data ? (
          <>
            <Facts answer={data} />
            <Log repo={repo} job={data.job} focused={focused} />
          </>
        ) : null
      }
    </State>
  );
}

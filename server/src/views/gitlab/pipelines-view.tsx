// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// GitLab's pipelines of a project's repository: the list, a pipeline and its jobs, "Run pipeline", the Manage pages and
// the CI file.
import { useEffect, useRef, type ReactNode } from 'react';
import { bucketOf, isActive, pipelineTitle, pollDelay, statusWords } from '@axiboard/shared/gitlab-ci-model';
import type { RepoRef } from '@axiboard/shared/issues-model';
import type { PipelineRow, PipelinesAnswer } from '@axiboard/shared/remote/dto-gitlab';
import type { Link } from '../../link/link';
import type { ViewProps, ViewTarget } from '../../ui/contract';
import { useKeys, useLoaded, useShell } from '../../ui/hooks';
import { List, Message, State, type ListRow } from '../../ui/kit';
import { menu } from '../forges/dialogs';
import { useEvery, usePages, type Pages } from '../forges/hooks';
import { PageStack } from '../forges/pages';
import { RepoGate, withRemote, type Repo } from '../forges/repo';
import { joined, when } from '../forges/text';
import { CiFile } from './ci-file';
import { gitlabAnswer } from './gitlab-data';
import { JobPage } from './job-page';
import { Manage, type Section } from './manage';
import { LOOKS, PipelinePage } from './pipeline-page';
import { RunPipeline } from './run-pipeline';

type Listing = Extract<PipelinesAnswer, { ok: true }>;
type Page = { readonly name: 'list' } | { readonly name: 'pipeline'; readonly id: number } | { readonly name: 'job'; readonly jobId: number } | { readonly name: 'run' } | { readonly name: 'manage'; readonly section: Section } | { readonly name: 'ci' };

const rowOf = (pipeline: PipelineRow): ListRow => ({ ...LOOKS[bucketOf(pipeline.status)], title: pipelineTitle(pipeline), detail: joined(statusWords(pipeline.status), pipeline.ref, pipeline.source, pipeline.user?.name, when(pipeline.createdAt)) });

async function read(link: Link, ref: RepoRef, count: number): Promise<Listing> {
  const page = async (at: number): Promise<Listing> => {
    const answer = gitlabAnswer(await link.request('get-gitlab-pipelines', ref.projectId, ref.folder, withRemote(ref, { page: at })));
    return 'items' in answer ? answer : { ok: true, items: [], page: at, nextPage: null };
  };
  let listing = await page(1);
  for (let at = 2; at <= count && listing.nextPage !== null; at += 1) {
    const more = await page(listing.nextPage);
    listing = { ...more, items: [...listing.items, ...more.items] };
  }
  return listing;
}

function ListPage({ repo, focused, pages }: Readonly<{ repo: RepoRef; focused: boolean; pages: Pages<Page> }>): ReactNode {
  const { dialogs } = useShell();
  const count = useRef(1);
  const list = useLoaded(`pipelines ${repo.folder} ${repo.remote ?? ''}`, (link) => read(link, repo, count.current), ['chosen-remote-changed']);
  useEvery(focused ? pollDelay(!!list.data?.items.some((one) => isActive(one.status))) : false, list.reload, list.loading);
  const more = (): void => {
    count.current += 1;
    list.reload();
  };
  // Coming back to the list, what was started meanwhile is in it.
  const was = useRef(focused);
  const { reload } = list;
  useEffect(() => {
    if (focused && !was.current) reload();
    was.current = focused;
  }, [focused, reload]);
  const manage = (section: Section) => () => pages.open({ name: 'manage', section });
  const management = (): Promise<void> =>
    menu(dialogs, 'Manage', [
      { title: 'Schedules', run: manage('schedules') },
      { title: 'Environments', run: manage('environments') },
      { title: 'Deployments', run: manage('deployments') },
      { title: 'Runners', run: manage('runners') },
      { title: 'CI file', run: () => pages.open({ name: 'ci' }) },
    ]);
  useKeys(focused, [{ key: 'n', label: 'run pipeline', run: () => pages.open({ name: 'run' }) }, { key: 'shift+m', label: 'manage', run: () => void management() }, { key: 'r', label: 'read again', run: list.reload }, ...(list.data?.nextPage ? [{ key: 'm', label: 'load more', run: more }] : [])]);
  return (
    <>
      <Message text="Pipelines" tone="text" />
      <State of={list}>{(data) => <List items={data.items} keyOf={(one) => String(one.id)} row={rowOf} focused={focused} onOpen={(one) => pages.open({ name: 'pipeline', id: one.id })} filterable empty="No pipelines." />}</State>
    </>
  );
}

function Shown({ page, repo, focused, pages }: Readonly<{ page: Page; repo: RepoRef; focused: boolean; pages: Pages<Page> }>): ReactNode {
  if (page.name === 'pipeline') return <PipelinePage repo={repo} id={page.id} focused={focused} onJob={(jobId) => pages.open({ name: 'job', jobId })} />;
  if (page.name === 'job') return <JobPage repo={repo} jobId={page.jobId} focused={focused} onJob={(jobId) => pages.swap({ name: 'job', jobId })} />;
  // The pipeline that was started takes the form's place; with no number for it, back to the list.
  if (page.name === 'run') return <RunPipeline repo={repo} focused={focused} onDone={(id) => (id ? pages.swap({ name: 'pipeline', id }) : pages.back())} />;
  if (page.name === 'manage') return <Manage repo={repo} section={page.section} focused={focused} />;
  if (page.name === 'ci') return <CiFile repo={repo} focused={focused} />;
  return <ListPage repo={repo} focused={focused} pages={pages} />;
}

function Pipelines({ repo, target, focused }: Readonly<{ repo: Repo; target: ViewTarget; focused: boolean }>): ReactNode {
  const id = Number(target.focusOn?.['pipeline'] ?? 0);
  const pages = usePages<Page>(() => (id ? [{ name: 'list' }, { name: 'pipeline', id }] : [{ name: 'list' }]), focused);
  return (
    <PageStack pages={pages} focused={focused}>
      {(page, live) => <Shown page={page} repo={repo.ref} focused={live} pages={pages} />}
    </PageStack>
  );
}

export function PipelinesView({ target, focused }: ViewProps): ReactNode {
  return (
    <RepoGate target={target} focused={focused} service="gitlab">
      {(repo) => <Pipelines repo={repo} target={target} focused={focused} />}
    </RepoGate>
  );
}

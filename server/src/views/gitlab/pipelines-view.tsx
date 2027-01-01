// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// GitLab's pipelines of a project's repository: the list, a pipeline and its jobs, "Run pipeline", the Manage pages and
// the CI file.
import type { ReactNode } from 'react';
import type { RepoRef } from '@axiboard/shared/issues-model';
import type { ViewProps, ViewTarget } from '../../ui/contract';
import { useShell } from '../../ui/hooks';
import { menu } from '../forges/dialogs';
import { usePages, type Pages } from '../forges/hooks';
import { PageStack } from '../forges/pages';
import { RepoGate, type Repo } from '../forges/repo';
import { CiFile } from './ci-file';
import { JobPage } from './job-page';
import { Manage, type Section } from './manage';
import { PipelinePage } from './pipeline-page';
import { PipelinesList } from './pipelines-list';
import { RunPipeline } from './run-pipeline';

type Page = { readonly name: 'list' } | { readonly name: 'pipeline'; readonly id: number } | { readonly name: 'job'; readonly jobId: number } | { readonly name: 'run' } | { readonly name: 'manage'; readonly section: Section } | { readonly name: 'ci' };

function ListPage({ repo, focused, pages }: Readonly<{ repo: RepoRef; focused: boolean; pages: Pages<Page> }>): ReactNode {
  const { dialogs } = useShell();
  const manage = (section: Section) => () => pages.open({ name: 'manage', section });
  const management = (): Promise<void> =>
    menu(dialogs, 'Manage', [
      { title: 'Schedules', run: manage('schedules') },
      { title: 'Environments', run: manage('environments') },
      { title: 'Deployments', run: manage('deployments') },
      { title: 'Runners', run: manage('runners') },
      { title: 'CI file', run: () => pages.open({ name: 'ci' }) },
    ]);
  return <PipelinesList repo={repo} focused={focused} onOpen={(id) => pages.open({ name: 'pipeline', id })} onRun={() => pages.open({ name: 'run' })} onManage={() => void management()} />;
}

function Shown({ page, repo, focused, pages }: Readonly<{ page: Page; repo: RepoRef; focused: boolean; pages: Pages<Page> }>): ReactNode {
  const openJob = (jobId: number): void => pages.open({ name: 'job', jobId });
  const openPipeline = (id: number): void => pages.open({ name: 'pipeline', id });
  if (page.name === 'pipeline') return <PipelinePage repo={repo} id={page.id} focused={focused} onJob={openJob} onPipeline={openPipeline} onGone={pages.back} />;
  if (page.name === 'job') return <JobPage repo={repo} jobId={page.jobId} focused={focused} onJob={(jobId) => pages.swap({ name: 'job', jobId })} />;
  // The pipeline that was started takes the form's place; with no number for it, back to the list.
  if (page.name === 'run') return <RunPipeline repo={repo} focused={focused} onDone={(id) => (id ? pages.swap({ name: 'pipeline', id }) : pages.back())} />;
  if (page.name === 'manage') return <Manage repo={repo} section={page.section} focused={focused} onPipeline={openPipeline} onJob={openJob} />;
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

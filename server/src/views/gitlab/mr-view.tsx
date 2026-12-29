// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// GitLab's merge requests of a project's repository: the list, a merge request's page, its files and pipelines.
import type { ReactNode } from 'react';
import type { MrFile } from '@axiboard/shared/remote/dto-gitlab';
import type { ViewProps, ViewTarget } from '../../ui/contract';
import { DiffView, Message } from '../../ui/kit';
import { usePages, type Pages } from '../forges/hooks';
import { PageStack } from '../forges/pages';
import { Pinned, RepoGate, type Repo } from '../forges/repo';
import { JobPage } from './job-page';
import { MrList } from './mr-list';
import { MrPage } from './mr-page';
import { PipelinePage } from './pipeline-page';

type Page = { readonly name: 'list' } | { readonly name: 'mr'; readonly iid: number } | { readonly name: 'file'; readonly file: MrFile } | { readonly name: 'pipeline'; readonly id: number } | { readonly name: 'job'; readonly jobId: number };

const gitDiff = (file: MrFile): string => `--- a/${file.oldPath || file.path}\n+++ b/${file.path}\n${file.diff}`;

/** GitLab leaves out the diff of a large or collapsed file. */
function FilePage({ file, focused }: Readonly<{ file: MrFile; focused: boolean }>): ReactNode {
  return (
    <>
      <Message text={file.path} tone="text" />
      {file.diff ? <DiffView diff={gitDiff(file)} path={file.path} focused={focused} /> : <Message text={file.tooLarge || file.collapsed ? 'This diff is too large to show: open it in GitLab.' : 'No text changed.'} />}
    </>
  );
}

function Shown({ page, repo, focused, pages }: Readonly<{ page: Page; repo: Repo; focused: boolean; pages: Pages<Page> }>): ReactNode {
  const places = { file: (file: MrFile) => pages.open({ name: 'file', file }), pipeline: (id: number) => pages.open({ name: 'pipeline', id }) };
  if (page.name === 'mr') return <Pinned of={repo.pinned}>{(at) => <MrPage repo={at} iid={page.iid} focused={focused} places={places} />}</Pinned>;
  if (page.name === 'file') return <FilePage file={page.file} focused={focused} />;
  if (page.name === 'pipeline') return <PipelinePage repo={repo.ref} id={page.id} focused={focused} onJob={(jobId) => pages.open({ name: 'job', jobId })} />;
  if (page.name === 'job') return <JobPage repo={repo.ref} jobId={page.jobId} focused={focused} onJob={(jobId) => pages.swap({ name: 'job', jobId })} />;
  return <MrList repo={repo} focused={focused} onOpen={(iid) => pages.open({ name: 'mr', iid })} />;
}

function MergeRequests({ repo, target, focused }: Readonly<{ repo: Repo; target: ViewTarget; focused: boolean }>): ReactNode {
  const iid = Number(target.focusOn?.['iid'] ?? 0);
  const pages = usePages<Page>(() => (iid ? [{ name: 'list' }, { name: 'mr', iid }] : [{ name: 'list' }]), focused);
  return (
    <PageStack pages={pages} focused={focused}>
      {(page, live) => <Shown page={page} repo={repo} focused={live} pages={pages} />}
    </PageStack>
  );
}

export function MergeRequestsView({ target, focused }: ViewProps): ReactNode {
  return (
    <RepoGate target={target} focused={focused} service="gitlab">
      {(repo) => <MergeRequests repo={repo} target={target} focused={focused} />}
    </RepoGate>
  );
}

// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// GitHub's pull requests of a project's repository: the list, a pull request's page and what it leads to.
import { useCallback, useState, type ReactNode } from 'react';
import type { PullRequestCommit, PullRequestFile } from '@axiboard/shared/remote/dto-review';
import type { ViewProps } from '../../ui/contract';
import { Message } from '../../ui/kit';
import { usePages, type Pages } from '../forges/hooks';
import { PageStack, useReread } from '../forges/pages';
import { Pinned, RepoGate, type Repo } from '../forges/repo';
import type { MessageContext } from './message-actions';
import { CheckLog } from './pull-checks';
import { CommitFiles } from './pull-commits';
import { usePullContext } from './pull-context';
import { PullDetail, type PullLinks } from './pull-detail';
import { newPull } from './pull-edits';
import { FileDiff, type DiffOf } from './pull-files';
import { PullReview } from './pull-review';
import { PullList, type PullListProps } from './pulls-list';
import { useOpenPulls } from './pulls-data';

type Page =
  | { readonly name: 'list' }
  | { readonly name: 'detail'; readonly number: number }
  | { readonly name: 'review'; readonly context: MessageContext }
  | { readonly name: 'commit'; readonly commit: PullRequestCommit; readonly number: number }
  | { readonly name: 'file'; readonly file: PullRequestFile; readonly of: DiffOf }
  | { readonly name: 'log'; readonly jobId: number; readonly title: string };

/** The list, with the new pull request's dialogs: they need what the list was read with. */
function ListPage({ onTop, ...props }: Omit<PullListProps, 'onNew' | 'changed'> & { onTop: boolean }): ReactNode {
  const open = useOpenPulls(props.repo.ref);
  const [changed, setChanged] = useState(0);
  const { reload } = open;
  const reread = useCallback(() => {
    reload();
    setChanged((was) => was + 1);
  }, [reload]);
  useReread(onTop, reread);
  const context = usePullContext(props.repo.ref, open.data?.repo, reread);
  return <PullList {...props} changed={changed} onNew={() => void newPull(context)} />;
}

const linksOf = (pages: Pages<Page>, number: number): PullLinks => ({
  review: (context) => pages.open({ name: 'review', context }),
  commit: (commit) => pages.open({ name: 'commit', commit, number }),
  file: (file) => pages.open({ name: 'file', file, of: { number } }),
  log: (jobId, title) => pages.open({ name: 'log', jobId, title }),
});

function Shown({ page, repo, focused, onTop, pages }: Readonly<{ page: Page; repo: Repo; focused: boolean; onTop: boolean; pages: Pages<Page> }>): ReactNode {
  if (page.name === 'detail') return <Pinned of={repo.pinned}>{(at) => <PullDetail repo={at} number={page.number} focused={focused} links={linksOf(pages, page.number)} />}</Pinned>;
  if (page.name === 'review') return <PullReview context={page.context} focused={focused} onDone={pages.back} />;
  if (page.name === 'commit')
    return (
      <>
        <Message text={`${page.commit.short} ${page.commit.headline}`} tone="text" />
        <Pinned of={repo.pinned}>{(at) => <CommitFiles repo={at} sha={page.commit.oid} focused={focused} onOpen={(file) => pages.open({ name: 'file', file, of: { sha: page.commit.oid } })} />}</Pinned>
      </>
    );
  if (page.name === 'file') return <Pinned of={repo.pinned}>{(at) => <FileDiff file={page.file} repo={at} of={page.of} focused={focused} />}</Pinned>;
  if (page.name === 'log')
    return (
      <>
        <Message text={page.title} tone="text" />
        <Pinned of={repo.pinned}>{(at) => <CheckLog repo={at} jobId={page.jobId} focused={focused} />}</Pinned>
      </>
    );
  return <ListPage repo={repo} focused={focused} onTop={onTop} onOpen={(pr) => pages.open({ name: 'detail', number: pr.number })} />;
}

function Pulls({ repo, focused, first }: Readonly<{ repo: Repo; focused: boolean; first: number }>): ReactNode {
  const pages = usePages<Page>(() => (first ? [{ name: 'list' }, { name: 'detail', number: first }] : [{ name: 'list' }]), focused);
  return (
    <PageStack pages={pages} focused={focused}>
      {(page, live, onTop) => <Shown page={page} repo={repo} focused={live} onTop={onTop} pages={pages} />}
    </PageStack>
  );
}

export function PullsView({ target, focused }: ViewProps): ReactNode {
  const first = Number(target.focusOn?.['number'] ?? 0);
  return (
    <RepoGate target={target} focused={focused} service="github">
      {(repo) => <Pulls repo={repo} focused={focused} first={first} />}
    </RepoGate>
  );
}

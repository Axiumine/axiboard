// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// GitHub's pull requests of a project's repositories: the list, a pull request's page and what it leads to.
import { useCallback, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import type { RepoRef } from '@axiboard/shared/issues-model';
import type { Search } from '@axiboard/shared/pulls-search-model';
import type { PullRequest, PullRequestCommit, PullRequestFile } from '@axiboard/shared/remote/dto-review';
import type { Overlaps } from '../../../../src/common/pr-overlap';
import type { ViewProps } from '../../ui/contract';
import { DiffView, Message, plainText } from '../../ui/kit';
import type { Marks } from '../forges/all-diffs';
import type { Conflicted } from '../forges/conflict-state';
import { ConflictsPage } from '../forges/conflicts';
import { usePages, type Pages } from '../forges/hooks';
import { OverlapPage } from '../forges/overlap';
import { PageStack, useReread } from '../forges/pages';
import { Pinned, RepoGate, type Repo } from '../forges/repo';
import type { MessageContext } from './message-actions';
import { AllFiles } from './pull-all';
import { CheckLog } from './pull-checks';
import { CommitFiles } from './pull-commits';
import { usePullContext } from './pull-context';
import { PullDetail, type PullLinks } from './pull-detail';
import { newPull } from './pull-edits';
import { FileDiff, type DiffOf } from './pull-files';
import { PullReview } from './pull-review';
import { PullList, type PullListProps } from './pulls-list';

/** A page of one pull request: `ref` is the repository it was opened from. */
type Page =
  | { readonly name: 'list' }
  | { readonly name: 'detail'; readonly number: number; readonly ref: RepoRef | null; readonly search?: Search | undefined }
  | { readonly name: 'review'; readonly context: MessageContext }
  | { readonly name: 'commit'; readonly commit: PullRequestCommit; readonly ref: RepoRef }
  | { readonly name: 'file'; readonly files: readonly PullRequestFile[]; readonly at: number; readonly of: DiffOf; readonly ref: RepoRef }
  | { readonly name: 'all'; readonly files: readonly PullRequestFile[]; readonly of: DiffOf; readonly ref: RepoRef; readonly marks?: Marks | undefined }
  | { readonly name: 'text'; readonly diff: string }
  | { readonly name: 'log'; readonly jobId: number; readonly title: string; readonly ref: RepoRef }
  | { readonly name: 'conflicts'; readonly asked: Conflicted }
  | { readonly name: 'overlap'; readonly found: Overlaps; readonly ref: RepoRef };

type PageOf<N extends Page['name']> = Extract<Page, { readonly name: N }>;

interface ListPageProps extends Omit<PullListProps, 'onNew' | 'changed'> {
  readonly onTop: boolean;
  /** True until the new pull request asked for, by the Overview's button, has been started. */
  readonly asksNew: RefObject<boolean>;
}

/** The list, with the new pull request's dialogs. */
function ListPage({ onTop, asksNew, ...props }: ListPageProps): ReactNode {
  const [changed, setChanged] = useState(0);
  const reread = useCallback(() => setChanged((was) => was + 1), []);
  useReread(onTop, reread);
  const context = usePullContext(props.repo.ref, undefined, reread);
  useEffect(() => {
    if (!asksNew.current) return;
    asksNew.current = false;
    void newPull(context);
  }, [asksNew, context]);
  return <PullList {...props} changed={changed} onNew={(from) => void newPull(from)} />;
}

const linksOf = (pages: Pages<Page>, ref: RepoRef, number: number): PullLinks => ({
  review: (context) => pages.open({ name: 'review', context }),
  commit: (commit) => pages.open({ name: 'commit', commit, ref }),
  file: (file, files) => pages.open({ name: 'file', files, at: files.indexOf(file), of: { number }, ref }),
  all: (files, marks) => pages.open({ name: 'all', files, of: { number }, ref, marks }),
  log: (jobId, title) => pages.open({ name: 'log', jobId, title, ref }),
  conflicts: (asked) => pages.open({ name: 'conflicts', asked }),
  overlap: (found) => pages.open({ name: 'overlap', found, ref }),
});

interface SubProps<P> {
  readonly page: P;
  readonly focused: boolean;
  readonly pages: Pages<Page>;
}

/** The files of one commit. */
function Commit({ page, focused, pages }: SubProps<PageOf<'commit'>>): ReactNode {
  const { commit, ref } = page;
  const of = { sha: commit.oid };
  return (
    <>
      <Message text={plainText(`${commit.short} ${commit.headline}`)} tone="text" />
      <CommitFiles repo={ref} sha={commit.oid} focused={focused} onOpen={(file, files) => pages.open({ name: 'file', files, at: files.indexOf(file), of, ref })} onAll={(files) => pages.open({ name: 'all', files, of, ref })} />
    </>
  );
}

/** One file of a list; `f` and `shift+f` go round the list. */
function OneFile({ page, focused, pages }: SubProps<PageOf<'file'>>): ReactNode {
  const { files, at, of, ref } = page;
  const step = (by: 1 | -1): void => pages.swap({ ...page, at: (at + by + files.length) % files.length });
  return (
    <>
      {files.slice(at, at + 1).map((file) => (
        <FileDiff key={file.path} file={file} repo={ref} of={of} focused={focused} onFile={step} />
      ))}
    </>
  );
}

function Sub({ page, focused, pages }: SubProps<Exclude<Page, PageOf<'list' | 'detail' | 'review'>>>): ReactNode {
  switch (page.name) {
    case 'commit':
      return <Commit page={page} focused={focused} pages={pages} />;
    case 'file':
      return <OneFile page={page} focused={focused} pages={pages} />;
    case 'all':
      return <AllFiles files={page.files} repo={page.ref} of={page.of} marks={page.marks} focused={focused} onText={(diff) => pages.open({ name: 'text', diff })} />;
    case 'text':
      return <DiffView diff={page.diff} focused={focused} />;
    case 'conflicts':
      return <ConflictsPage asked={page.asked} focused={focused} />;
    case 'overlap':
      return <OverlapPage found={page.found} forge="github" focused={focused} onOpen={(number) => pages.open({ name: 'detail', number, ref: page.ref })} />;
    default:
      return (
        <>
          <Message text={plainText(page.title)} tone="text" />
          <CheckLog repo={page.ref} jobId={page.jobId} focused={focused} />
        </>
      );
  }
}

interface ShownProps extends SubProps<Page> {
  readonly repo: Repo;
  readonly onTop: boolean;
  readonly asksNew: RefObject<boolean>;
}

function Shown({ page, repo, focused, onTop, pages, asksNew }: ShownProps): ReactNode {
  if (page.name === 'detail') {
    const { number, search } = page;
    return <Pinned of={page.ref ?? repo.pinned}>{(at) => <PullDetail repo={at} number={number} focused={focused} links={linksOf(pages, at, number)} search={search} />}</Pinned>;
  }
  if (page.name === 'review') return <PullReview context={page.context} focused={focused} onDone={pages.back} />;
  if (page.name !== 'list') return <Sub page={page} focused={focused} pages={pages} />;
  const open = (pr: PullRequest, ref: RepoRef, search: Search): void => pages.open({ name: 'detail', number: pr.number, ref, search });
  return <ListPage repo={repo} focused={focused} onTop={onTop} asksNew={asksNew} onOpen={open} />;
}

interface PullsProps {
  readonly repo: Repo;
  readonly focused: boolean;
  /** The pull request asked for, or 0. */
  readonly first: number;
  readonly asksNew: RefObject<boolean>;
}

function Pulls({ repo, focused, first, asksNew }: PullsProps): ReactNode {
  const pages = usePages<Page>(() => (first ? [{ name: 'list' }, { name: 'detail', number: first, ref: null }] : [{ name: 'list' }]), focused);
  return (
    <PageStack pages={pages} focused={focused}>
      {(page, live, onTop) => <Shown page={page} repo={repo} focused={live} onTop={onTop} pages={pages} asksNew={asksNew} />}
    </PageStack>
  );
}

function Asked({ target, focused }: ViewProps): ReactNode {
  const first = Number(target.focusOn?.['number'] ?? 0);
  const asksNew = useRef(target.focusOn?.['new'] === '1');
  return (
    <RepoGate target={target} focused={focused} service="github" several>
      {(repo) => <Pulls repo={repo} focused={focused} first={first} asksNew={asksNew} />}
    </RepoGate>
  );
}

/** A view that is asked to show something else starts over with it. */
export function PullsView(props: ViewProps): ReactNode {
  return <Asked key={JSON.stringify(props.target)} {...props} />;
}

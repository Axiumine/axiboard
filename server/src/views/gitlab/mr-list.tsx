// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The merge requests of a repository by state, a page at a time, filtered, searched and sorted as GitLab does it.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { MR_STATES, mrBadges, mrCountText, mrKind, type MrKind } from '@axiboard/shared/gitlab-model';
import { anyOn, cleared, emptyFilters, filtersText, listOptions, type Filters } from '@axiboard/shared/gitlab-mr-filters';
import { statusWords } from '@axiboard/shared/gitlab-ci-model';
import type { RepoRef } from '@axiboard/shared/issues-model';
import type { MergeRequestRow, MergeRequestsAnswer } from '@axiboard/shared/remote/dto-gitlab';
import type { Link } from '../../link/link';
import { useKeys, useLoaded } from '../../ui/hooks';
import { List, Message, plainText, State, Tabs, type ListRow, type Tone } from '../../ui/kit';
import { useRemotes, withRemote, type Repo } from '../forges/repo';
import { joined, when } from '../forges/text';
import { gitlabAnswer, useGitlabContext, type GitlabContext } from './gitlab-data';
import { chooseFilter } from './mr-filters';
import { useMrSessions } from './mr-sessions';

type Listing = Extract<MergeRequestsAnswer, { ok: true }>;

const MARKS: Record<MrKind, { mark: string; tone: Tone }> = { open: { mark: '●', tone: 'ok' }, draft: { mark: '○', tone: 'muted' }, merged: { mark: '◆', tone: 'accent' }, closed: { mark: '✕', tone: 'danger' } };

const rowOf = (mr: MergeRequestRow): ListRow => ({
  ...MARKS[mrKind(mr)],
  title: `!${mr.iid} ${plainText(mr.title)}`,
  detail: joined(plainText(mr.author.name || mr.author.username), plainText(`${mr.sourceBranch} → ${mr.targetBranch}`), when(mr.updatedAt ?? mr.createdAt), mr.pipeline && `pipeline ${statusWords(mr.pipeline.status).toLowerCase()}`, ...mrBadges(mr).map((badge) => badge.text)),
});

async function readPage(link: Link, ref: RepoRef, filters: Filters, page: number): Promise<Listing> {
  return gitlabAnswer(await link.request('get-gitlab-merge-requests', ref.projectId, ref.folder, withRemote(ref, listOptions(filters, page))));
}

/** `count` pages of what the filters ask for, the newest answer's counts. */
async function readList(link: Link, ref: RepoRef, filters: Filters, count: number): Promise<Listing> {
  let listing = await readPage(link, ref, filters, 1);
  for (let page = 2; page <= count && listing.nextPage !== null; page += 1) {
    const more = await readPage(link, ref, filters, listing.nextPage);
    listing = { ...more, items: [...listing.items, ...more.items] };
  }
  return listing;
}

/** What the list is narrowed by, and how many pages of it are wanted: a new choice starts at the first again. */
function useFilters() {
  const [filters, setFilters] = useState<Filters>(() => emptyFilters());
  const pages = useRef(1);
  const choose = (next: Filters): void => {
    pages.current = 1;
    setFilters(next);
  };
  return { filters, pages, choose };
}

/** Says which remotes the list was read with, each with the host of the answer. */
function useListRemotes(repo: Repo, listing: Listing | null | undefined): void {
  const named = listing?.remotes?.map((one) => ({ ...one, host: listing.host ?? '' }));
  useRemotes(repo, listing && { remote: listing.remote, remotes: named });
}

interface ListKeys {
  readonly context: GitlabContext;
  readonly filters: Filters;
  readonly choose: (next: Filters) => void;
  readonly focused: boolean;
  readonly onNew: () => void;
  readonly reload: () => void;
  readonly more: (() => void) | undefined;
}

/** The keys of the list, with the two ways to narrow it: a filter of the menus, and GitLab's search. */
function useListKeys({ context, filters, choose, focused, onNew, reload, more }: ListKeys): void {
  const filter = async (): Promise<void> => {
    const next = await chooseFilter(context, filters);
    if (next) choose(next);
  };
  const search = async (): Promise<void> => {
    const text = await context.dialogs.prompt({ title: 'Search merge requests', label: 'Words of the title or the description', initial: filters.search });
    if (text !== null) choose({ ...filters, search: text.trim() });
  };
  useKeys(focused, [
    { key: 'n', label: 'new', run: onNew },
    { key: 'r', label: 'read again', run: reload },
    { key: '/', label: 'search', run: () => void search() },
    { key: 'f', label: 'filters', run: () => void filter() },
    ...(anyOn(filters) ? [{ key: 'x', label: 'clear filters', run: () => choose(cleared(filters)) }] : []),
    ...(more ? [{ key: 'm', label: 'load more', run: more }] : []),
  ]);
}

interface MrListProps {
  /** Counts up each time the list is to be read again from outside it. */
  readonly changed?: number;
  readonly repo: Repo;
  readonly focused: boolean;
  readonly onOpen: (iid: number) => void;
  readonly onNew: () => void;
}

export function MrList({ repo, focused, changed = 0, onOpen, onNew }: MrListProps): ReactNode {
  const { filters, pages, choose } = useFilters();
  const { ref } = repo;
  const list = useLoaded(`mrs ${ref.folder} ${ref.remote ?? ''} ${JSON.stringify(filters)}`, (link) => readList(link, ref, filters, pages.current), ['chosen-remote-changed']);
  useListRemotes(repo, list.data);
  const { reload } = list;
  useEffect(() => {
    if (changed) reload();
  }, [changed, reload]);
  const context = useGitlabContext(ref, reload);
  const more = (): void => {
    pages.current += 1;
    list.reload();
  };
  useListKeys({ context, filters, choose, focused, onNew, reload: list.reload, more: list.data?.nextPage ? more : undefined });
  const narrowed = filtersText(filters);
  // Start (`s`) and the sessions that worked on the one under the cursor (`v`), with its labels on the row.
  const sessions = useMrSessions({ repo: ref, focused, project: list.data, requests: list.data?.items ?? [] });
  return (
    <>
      <Tabs tabs={MR_STATES.map(({ key, label }) => ({ id: key, title: label }))} active={filters.state} onChange={(id) => MR_STATES.filter((one) => one.key === id).forEach((one) => choose({ ...filters, state: one.key }))} focused={focused} />
      {narrowed ? <Message text={plainText(narrowed)} /> : null}
      <State of={list}>
        {(answer) => (
          <>
            <Message text={mrCountText(answer.counts, filters.state)} />
            <List items={answer.items} keyOf={(mr) => String(mr.iid)} row={(mr) => sessions.row(rowOf(mr), mr)} focused={focused} onSelect={sessions.select} onOpen={(mr) => onOpen(mr.iid)} empty={anyOn(filters) ? 'No merge requests match.' : 'No merge requests.'} />
          </>
        )}
      </State>
    </>
  );
}

// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The merge requests of a repository by state, a page at a time.
import { useRef, useState, type ReactNode } from 'react';
import { MR_STATES, mrBadges, mrCountText, mrKind, type MrKind, type MrState } from '@axiboard/shared/gitlab-model';
import { statusWords } from '@axiboard/shared/gitlab-ci-model';
import type { RepoRef } from '@axiboard/shared/issues-model';
import type { MergeRequestRow, MergeRequestsAnswer } from '@axiboard/shared/remote/dto-gitlab';
import type { Link } from '../../link/link';
import { useKeys, useLoaded } from '../../ui/hooks';
import { List, Message, State, Tabs, type ListRow, type Tone } from '../../ui/kit';
import { useRemotes, withRemote, type Repo } from '../forges/repo';
import { joined, when } from '../forges/text';
import { gitlabAnswer, useGitlabContext } from './gitlab-data';
import { newMergeRequest } from './mr-new';

type Listing = Extract<MergeRequestsAnswer, { ok: true }>;

const MARKS: Record<MrKind, { mark: string; tone: Tone }> = { open: { mark: '●', tone: 'ok' }, draft: { mark: '○', tone: 'muted' }, merged: { mark: '◆', tone: 'accent' }, closed: { mark: '✕', tone: 'danger' } };

const rowOf = (mr: MergeRequestRow): ListRow => ({
  ...MARKS[mrKind(mr)],
  title: `!${mr.iid} ${mr.title}`,
  detail: joined(mr.author.name || mr.author.username, `${mr.sourceBranch} → ${mr.targetBranch}`, when(mr.updatedAt ?? mr.createdAt), mr.pipeline && `pipeline ${statusWords(mr.pipeline.status).toLowerCase()}`, ...mrBadges(mr).map((badge) => badge.text)),
});

async function readPage(link: Link, ref: RepoRef, state: MrState, page: number): Promise<Listing> {
  return gitlabAnswer(await link.request('get-gitlab-merge-requests', ref.projectId, ref.folder, withRemote(ref, { state, page })));
}

/** `count` pages of a state, the newest answer's counts. */
async function readList(link: Link, ref: RepoRef, state: MrState, count: number): Promise<Listing> {
  let listing = await readPage(link, ref, state, 1);
  for (let page = 2; page <= count && listing.nextPage !== null; page += 1) {
    const more = await readPage(link, ref, state, listing.nextPage);
    listing = { ...more, items: [...listing.items, ...more.items] };
  }
  return listing;
}

export function MrList({ repo, focused, onOpen }: Readonly<{ repo: Repo; focused: boolean; onOpen: (iid: number) => void }>): ReactNode {
  const [state, setState] = useState<MrState>('opened');
  const pages = useRef(1);
  const { ref } = repo;
  const list = useLoaded(`mrs ${ref.folder} ${ref.remote ?? ''} ${state}`, (link) => readList(link, ref, state, pages.current), ['chosen-remote-changed']);
  const named = list.data?.remotes?.map((one) => ({ ...one, host: list.data?.host ?? '' }));
  useRemotes(repo, list.data && { remote: list.data.remote, remotes: named });
  const context = useGitlabContext(ref, list.reload);
  const more = (): void => {
    pages.current += 1;
    list.reload();
  };
  useKeys(focused, [{ key: 'n', label: 'new', run: () => void newMergeRequest(context) }, { key: 'r', label: 'read again', run: list.reload }, ...(list.data?.nextPage ? [{ key: 'm', label: 'load more', run: more }] : [])]);
  return (
    <>
      <Tabs tabs={MR_STATES.map(({ key, label }) => ({ id: key, title: label }))} active={state} onChange={(id) => MR_STATES.filter((one) => one.key === id).forEach((one) => setState(one.key))} focused={focused} />
      <State of={list}>
        {(answer) => (
          <>
            <Message text={mrCountText(answer.counts, state)} />
            <List items={answer.items} keyOf={(mr) => String(mr.iid)} row={rowOf} focused={focused} onOpen={(mr) => onOpen(mr.iid)} filterable empty="No merge requests." />
          </>
        )}
      </State>
    </>
  );
}

// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A pull request's page: its title and state, what stands over it, the four tabs and what can be done with it. A
// comment or a reply is written in place of the page, which stays as it was under it.
import { useEffect, useState, type ReactNode } from 'react';
import type { RepoRef } from '@axiboard/shared/issues-model';
import { DETAIL_TABS, statusRows, type DetailTab } from '@axiboard/shared/pulls-detail-model';
import { prStatus } from '@axiboard/shared/pulls-list-model';
import { prFileHit, type Search } from '@axiboard/shared/pulls-search-model';
import type { PullRequest, PullRequestCommit, PullRequestFile, PullRequestHead } from '@axiboard/shared/remote/dto-review';
import { useKeys, useLoaded } from '../../ui/hooks';
import { Message, plainText, State, Tabs } from '../../ui/kit';
import { createStore } from '../../ui/store';
import type { Marks, Viewed } from '../forges/all-diffs';
import type { MenuEntry } from '../forges/dialogs';
import { withRemote } from '../forges/repo';
import { ofRepo, useRepoName } from '../forges/repo-name';
import { answered, joined } from '../forges/text';
import { Under, useWriter } from '../forges/writer';
import type { MessageContext } from './message-actions';
import { pullMenu } from './pull-actions';
import { PullChecks } from './pull-checks';
import { PullCommits } from './pull-commits';
import { usePullContext } from './pull-context';
import { PullConversation, useTalk, type LoadedTalk, type Talk } from './pull-conversation';
import { editSide, editTitle, updateBranch } from './pull-edits';
import { usePullExtras, type Extra, type ExtraPlaces } from './pull-extras';
import { Files } from './pull-files';
import { editPull, useOpenPulls } from './pulls-data';

/** Where a page of a pull request leads. */
export interface PullLinks extends ExtraPlaces {
  readonly review: (context: MessageContext) => void;
  readonly commit: (commit: PullRequestCommit) => void;
  /** One file of a list, with the list for the next and previous one. */
  readonly file: (file: PullRequestFile, files: readonly PullRequestFile[]) => void;
  /** Every file's diff on one page, with the viewed marks. */
  readonly all: (files: readonly PullRequestFile[], marks: Marks) => void;
  readonly log: (jobId: number, name: string) => void;
}

/** The page's head as the list's actions read a pull request. */
export function asPull(head: PullRequestHead): PullRequest {
  const { id, number, title, url, state, isDraft, createdAt, author, base, headOid, crossRepository, mergeable, reviewDecision, checks, mine } = head;
  return { id, number, title, url, state, isDraft, createdAt, closedAt: null, mergedAt: null, author, head: head.head, headOid, base, crossRepository, additions: 0, deletions: 0, changedFiles: 0, mergeable, reviewDecision, checks, viewerDidAuthor: mine };
}

interface FilesTabProps {
  readonly context: MessageContext;
  readonly focused: boolean;
  readonly links: PullLinks;
  readonly search: Search | undefined;
}

function PullFiles({ context, focused, links, search }: FilesTabProps): ReactNode {
  const { ref, head, link, change } = context;
  const { number } = head;
  const files = useLoaded(`files ${number} ${head.headOid}`, async () => answered(await link.request('get-pull-request-files', ref.projectId, ref.folder, withRemote(ref, { number })), 'The changed files could not be read.'));
  const viewed = useLoaded(`viewed ${number}`, async () => answered(await link.request('get-pull-request-viewed', ref.projectId, ref.folder, withRemote(ref, { number })), 'The viewed files could not be read.'));
  // The marks as the page of all differences reads them: it stands over this one and hears each change.
  const [store] = useState(() => createStore<Viewed>({}));
  const seen = viewed.data?.viewed;
  useEffect(() => store.set((was) => seen ?? was), [store, seen]);
  const mark = async (path: string, on: boolean): Promise<void> => {
    await change.send(() => editPull(link, ref, { kind: on ? 'viewed' : 'unviewed', pullRequestId: head.id, path }), on ? 'Viewed.' : 'Not viewed.', 'GitHub did not take the change.');
    viewed.reload();
  };
  const marks: Marks = { store, set: (path, on) => void mark(path, on) };
  return (
    <State of={files}>
      {(answer) => {
        const list = answer.files ?? [];
        return <Files files={list} truncated={answer.truncated} focused={focused} onOpen={(file) => links.file(file, list)} onAll={() => links.all(list, marks)} hits={(path) => prFileHit(path, search)} viewed={seen} onViewed={(file, on) => marks.set(file.path, on)} />;
      }}
    </State>
  );
}

interface PageProps extends FilesTabProps {
  readonly talk: Talk & Pick<LoadedTalk, 'more'>;
  /** A picture is over the conversation: the page's own keys wait. */
  readonly covered: boolean;
  readonly onCovered: (covered: boolean) => void;
}

function Tab({ tab, talk, context, focused, links, search, onReading, onCovered }: Readonly<PageProps & { tab: DetailTab; onReading: (reading: boolean) => void }>): ReactNode {
  const { number } = context.head;
  if (tab === 'commits') return <PullCommits repo={context.ref} number={number} focused={focused} onOpen={links.commit} />;
  if (tab === 'checks') return <PullChecks context={context} number={number} focused={focused} onLog={links.log} />;
  if (tab === 'files') return <PullFiles context={context} focused={focused} links={links} search={search} />;
  return <PullConversation talk={talk} context={context} focused={focused} onReading={onReading} onCovered={onCovered} search={search} />;
}

const pageMenu = (context: MessageContext, more: readonly MenuEntry[]): Promise<void> =>
  pullMenu(context, asPull(context.head), [
    ...(context.head.can.update ? [{ title: 'Edit title', run: () => editTitle(context) }] : []),
    { title: 'Reviewers…', run: () => editSide(context, 'reviewers') },
    ...(context.head.can.assign ? [{ title: 'Assignees…', run: () => editSide(context, 'assignees') }] : []),
    ...(context.head.can.label ? [{ title: 'Labels…', run: () => editSide(context, 'labels') }] : []),
    ...more,
  ]);

/** The page's own keys, and those of what stands over it. */
function usePageKeys({ context, focused, links }: PageProps, extras: readonly Extra[]): void {
  const entries = extras.flatMap((extra) => extra.entries);
  useKeys(focused, [
    { key: '.', label: 'actions', run: () => void pageMenu(context, entries) },
    { key: 'v', label: 'review', run: () => links.review(context) },
    ...(statusRows(context.head).canUpdateBranch ? [{ key: 'u', label: 'update branch', run: () => void updateBranch(context) }] : []),
    ...extras.flatMap((extra) => (extra.key ? [extra.key] : [])),
  ]);
}

function Page(props: PageProps): ReactNode {
  const { context, focused, links, covered } = props;
  const [tab, setTab] = useState<DetailTab>('conversation');
  // While a message is read, left and right scroll it and leave the tabs alone.
  const [reading, setReading] = useState(false);
  const { head } = context;
  const name = useRepoName()(context.ref.folder);
  const extras = usePullExtras(context, links);
  usePageKeys({ ...props, focused: focused && !covered }, extras);
  return (
    <>
      <Message text={ofRepo(name, `#${head.number} ${plainText(head.title)}`)} tone="text" />
      <Message text={joined(prStatus(head), head.author, `${head.head} → ${head.base}`)} />
      {extras.flatMap(({ line }) => (line ? [<Message key={line.text} text={line.text} tone={line.tone} />] : []))}
      <Tabs tabs={DETAIL_TABS.map(({ key, label }) => ({ id: key, title: label }))} active={tab} onChange={(id) => DETAIL_TABS.filter((one) => one.key === id).forEach((one) => setTab(one.key))} focused={focused && !reading && !covered} />
      <Tab {...props} tab={tab} onReading={setReading} />
    </>
  );
}

/** The page with the place to write in, once the pull request is read. */
function Talked(props: PageProps): ReactNode {
  const { context, focused } = props;
  const writer = useWriter(context, `${context.ref.folder}:${context.head.number}`, focused);
  return (
    <>
      <Under hidden={writer.writing}>
        <Page {...props} context={writer.context} focused={focused && !writer.writing} />
      </Under>
      {writer.box}
    </>
  );
}

interface PullDetailProps {
  readonly repo: RepoRef;
  readonly number: number;
  readonly focused: boolean;
  readonly links: PullLinks;
  /** The search of the list it was opened from: its words are marked. */
  readonly search?: Search | undefined;
}

export function PullDetail({ repo, number, focused, links, search }: PullDetailProps): ReactNode {
  const talk = useTalk(repo, number);
  const open = useOpenPulls(repo);
  const context = usePullContext(repo, open.data?.repo, talk.reload);
  const [covered, setCovered] = useState(false);
  useKeys(focused && !covered, [{ key: 'r', label: 'read again', run: talk.reload }]);
  return <State of={talk}>{(data) => <Talked talk={{ ...data, more: talk.more }} context={{ ...context, head: data.head }} focused={focused} links={links} search={search} covered={covered} onCovered={setCovered} />}</State>;
}

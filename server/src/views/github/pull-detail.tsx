// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A pull request's page: its title and state, the four tabs and what can be done with it.
import { useState, type ReactNode } from 'react';
import type { RepoRef } from '@axiboard/shared/issues-model';
import { DETAIL_TABS, statusRows, type DetailTab } from '@axiboard/shared/pulls-detail-model';
import { prStatus } from '@axiboard/shared/pulls-list-model';
import type { PullRequest, PullRequestCommit, PullRequestFile, PullRequestHead } from '@axiboard/shared/remote/dto-review';
import { useKeys, useLoaded } from '../../ui/hooks';
import { Message, State, Tabs } from '../../ui/kit';
import { withRemote } from '../forges/repo';
import { answered, joined } from '../forges/text';
import type { MessageContext } from './message-actions';
import { pullMenu } from './pull-actions';
import { PullChecks } from './pull-checks';
import { PullCommits } from './pull-commits';
import { usePullContext } from './pull-context';
import { PullConversation, useTalk, type LoadedTalk, type Talk } from './pull-conversation';
import { editSide, editTitle, updateBranch } from './pull-edits';
import { Files } from './pull-files';
import { editPull, useOpenPulls } from './pulls-data';

/** Where a page of a pull request leads. */
export interface PullLinks {
  readonly review: (context: MessageContext) => void;
  readonly commit: (commit: PullRequestCommit) => void;
  readonly file: (file: PullRequestFile) => void;
  readonly log: (jobId: number, name: string) => void;
}

/** The page's head as the list's actions read a pull request. */
export function asPull(head: PullRequestHead): PullRequest {
  const { id, number, title, url, state, isDraft, createdAt, author, base, headOid, crossRepository, mergeable, reviewDecision, checks, mine } = head;
  return { id, number, title, url, state, isDraft, createdAt, closedAt: null, mergedAt: null, author, head: head.head, headOid, base, crossRepository, additions: 0, deletions: 0, changedFiles: 0, mergeable, reviewDecision, checks, viewerDidAuthor: mine };
}

function PullFiles({ context, focused, onOpen }: Readonly<{ context: MessageContext; focused: boolean; onOpen: (file: PullRequestFile) => void }>): ReactNode {
  const { ref, head, link, change } = context;
  const { number } = head;
  const files = useLoaded(`files ${number} ${head.headOid}`, async () => answered(await link.request('get-pull-request-files', ref.projectId, ref.folder, withRemote(ref, { number })), 'The changed files could not be read.'));
  const viewed = useLoaded(`viewed ${number}`, async () => answered(await link.request('get-pull-request-viewed', ref.projectId, ref.folder, withRemote(ref, { number })), 'The viewed files could not be read.'));
  const mark = async (file: PullRequestFile, on: boolean): Promise<void> => {
    await change.send(() => editPull(link, ref, { kind: on ? 'viewed' : 'unviewed', pullRequestId: head.id, path: file.path }), on ? 'Viewed.' : 'Not viewed.', 'GitHub did not take the change.');
    viewed.reload();
  };
  return <State of={files}>{(answer) => <Files files={answer.files ?? []} truncated={answer.truncated} focused={focused} onOpen={onOpen} viewed={viewed.data?.viewed} onViewed={(file, on) => void mark(file, on)} />}</State>;
}

interface PageProps {
  readonly talk: Talk & Pick<LoadedTalk, 'more'>;
  readonly context: MessageContext;
  readonly focused: boolean;
  readonly links: PullLinks;
}

function Tab({ tab, talk, context, focused, links, onReading }: Readonly<PageProps & { tab: DetailTab; onReading: (reading: boolean) => void }>): ReactNode {
  const { number } = context.head;
  if (tab === 'commits') return <PullCommits repo={context.ref} number={number} focused={focused} onOpen={links.commit} />;
  if (tab === 'checks') return <PullChecks context={context} number={number} focused={focused} onLog={links.log} />;
  if (tab === 'files') return <PullFiles context={context} focused={focused} onOpen={links.file} />;
  return <PullConversation talk={talk} context={context} focused={focused} onReading={onReading} />;
}

const pageMenu = (context: MessageContext): Promise<void> =>
  pullMenu(context, asPull(context.head), [
    ...(context.head.can.update ? [{ title: 'Edit title', run: () => editTitle(context) }] : []),
    { title: 'Reviewers…', run: () => editSide(context, 'reviewers') },
    ...(context.head.can.assign ? [{ title: 'Assignees…', run: () => editSide(context, 'assignees') }] : []),
    ...(context.head.can.label ? [{ title: 'Labels…', run: () => editSide(context, 'labels') }] : []),
  ]);

function Page(props: PageProps): ReactNode {
  const { talk, context, focused, links } = props;
  const [tab, setTab] = useState<DetailTab>('conversation');
  // While a message is read, left and right scroll it and leave the tabs alone.
  const [reading, setReading] = useState(false);
  const { head } = context;
  useKeys(focused, [{ key: '.', label: 'actions', run: () => void pageMenu(context) }, { key: 'v', label: 'review', run: () => links.review(context) }, ...(statusRows(head).canUpdateBranch ? [{ key: 'u', label: 'update branch', run: () => void updateBranch(context) }] : [])]);
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Message text={`#${head.number} ${head.title}`} tone="text" />
      <Message text={joined(prStatus(head), head.author, `${head.head} → ${head.base}`)} />
      <Tabs tabs={DETAIL_TABS.map(({ key, label }) => ({ id: key, title: label }))} active={tab} onChange={(id) => DETAIL_TABS.filter((one) => one.key === id).forEach((one) => setTab(one.key))} focused={focused && !reading} />
      <Tab {...props} talk={talk} tab={tab} onReading={setReading} />
    </box>
  );
}

export function PullDetail({ repo, number, focused, links }: Readonly<{ repo: RepoRef; number: number; focused: boolean; links: PullLinks }>): ReactNode {
  const talk = useTalk(repo, number);
  const open = useOpenPulls(repo);
  const context = usePullContext(repo, open.data?.repo, talk.reload);
  useKeys(focused, [{ key: 'r', label: 'read again', run: talk.reload }]);
  return <State of={talk}>{(data) => <Page talk={{ ...data, more: talk.more }} context={{ ...context, head: data.head }} focused={focused} links={links} />}</State>;
}

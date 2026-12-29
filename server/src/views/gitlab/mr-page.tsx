// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A merge request's page: its overview, commits, changes and pipelines.
import { useState, type ReactNode } from 'react';
import { approvalText, FILE_MARKS, mergeAdvice, mrBadges, mrKind, mrPart, openThreads } from '@axiboard/shared/gitlab-model';
import { statusWords } from '@axiboard/shared/gitlab-ci-model';
import type { RepoRef } from '@axiboard/shared/issues-model';
import type { MergeRequestAnswer, MrCommit, MrFile, MrPipeline } from '@axiboard/shared/remote/dto-gitlab';
import { useKeys, useLoaded, type Loaded } from '../../ui/hooks';
import { List, Message, State, Tabs, type ListRow } from '../../ui/kit';
import { Conversation } from '../forges/conversation';
import { withRemote } from '../forges/repo';
import { joined, plural, when } from '../forges/text';
import { gitlabAnswer, useGitlabContext } from './gitlab-data';
import { commentMr, entryMenu, mrMenu, type MrContext } from './mr-actions';
import { mrEntries } from './mr-entries';

const TABS = [
  { id: 'overview', title: 'Overview' },
  { id: 'commits', title: 'Commits' },
  { id: 'changes', title: 'Changes' },
  { id: 'pipelines', title: 'Pipelines' },
] as const;

type Tab = (typeof TABS)[number]['id'];
type Ok = Extract<MergeRequestAnswer, { ok: true }>;

export interface MrPlaces {
  readonly file: (file: MrFile) => void;
  readonly pipeline: (id: number) => void;
}

function usePart(repo: RepoRef, iid: number, part: Tab): Loaded<Ok> {
  return useLoaded(`mr ${iid} ${part}`, async (link) => gitlabAnswer(await link.request('get-gitlab-merge-request', repo.projectId, repo.folder, withRemote(repo, { iid, part }))));
}

const commitRow = (commit: MrCommit): ListRow => ({ title: `${commit.shortId} ${commit.title}`, detail: joined(commit.authorName, when(commit.authoredAt)) });
const fileRow = (file: MrFile): ListRow => ({ mark: FILE_MARKS[file.status], tone: file.status === 'added' ? 'ok' : 'warning', title: file.oldPath && file.oldPath !== file.path ? `${file.oldPath} → ${file.path}` : file.path, detail: `+${file.insertions} -${file.deletions}` });
const pipelineRow = (pipeline: MrPipeline): ListRow => ({ title: `#${pipeline.id} ${pipeline.ref}`, detail: joined(statusWords(pipeline.status), pipeline.source, when(pipeline.createdAt)) });

const Cut = ({ cut }: Readonly<{ cut: boolean }>): ReactNode => (cut ? <Message text="Only the first ones are shown. The rest is on GitLab." tone="warning" /> : null);

/** What could not be read of the discussion, or was left out of it. */
function Unread({ timeline }: Readonly<{ timeline: { error: string | null; truncated: boolean } }>): ReactNode {
  return (
    <>
      {timeline.error ? <Message text={`The discussion could not be read: ${timeline.error}`} tone="danger" /> : null}
      {timeline.truncated ? <Message text="Only the first part of the discussion is shown. The rest is on GitLab." tone="warning" /> : null}
    </>
  );
}

function Part({ repo, iid, tab, focused, places }: Readonly<{ repo: RepoRef; iid: number; tab: Exclude<Tab, 'overview'>; focused: boolean; places: MrPlaces }>): ReactNode {
  const read = usePart(repo, iid, tab);
  return (
    <State of={read}>
      {(answer) => {
        const commits = mrPart(answer, 'commits');
        const changes = mrPart(answer, 'changes');
        const pipelines = mrPart(answer, 'pipelines');
        if (commits) {
          return (
            <>
              <Cut cut={commits.truncated} />
              <List items={commits.commits} keyOf={(one) => one.sha} row={commitRow} focused={focused} filterable empty="No commits." />
            </>
          );
        }
        if (changes) {
          return (
            <>
              <Cut cut={changes.truncated} />
              <List items={changes.files} keyOf={(one) => one.path} row={fileRow} focused={focused} onOpen={places.file} filterable empty="No files changed." />
            </>
          );
        }
        return <List items={pipelines?.pipelines ?? []} keyOf={(one) => String(one.id)} row={pipelineRow} focused={focused} onOpen={(one) => places.pipeline(one.id)} empty="No pipelines." />;
      }}
    </State>
  );
}

function factsOf({ head, approvals }: MrContext, open: number): string[] {
  const { reason } = mergeAdvice(head);
  return [
    joined(...mrBadges(head).map((badge) => badge.text), approvals && approvalText(approvals), open > 0 && plural(open, 'unresolved thread')),
    head.state === 'opened' && reason ? `Merge: ${reason}` : '',
    joined(head.assignees.length > 0 && `Assignees: ${head.assignees.map((one) => one.username).join(', ')}`, head.reviewers.length > 0 && `Reviewers: ${head.reviewers.map((one) => one.username).join(', ')}`, head.milestone && `Milestone: ${head.milestone.title}`),
    head.labels.map((label) => label.name).join(' · '),
    head.mergeError ?? '',
  ].filter(Boolean);
}

function Header({ context }: Readonly<{ context: MrContext }>): ReactNode {
  const { head } = context;
  return (
    <>
      <Message text={`!${head.iid} ${head.title}`} tone="text" />
      <Message text={joined(mrKind(head), head.author.name, `${head.sourceBranch} → ${head.targetBranch}`)} />
    </>
  );
}

export function MrPage({ repo, iid, focused, places }: Readonly<{ repo: RepoRef; iid: number; focused: boolean; places: MrPlaces }>): ReactNode {
  const [tab, setTab] = useState<Tab>('overview');
  // While a message is read, the arrows are its own and not the tabs'.
  const [reading, setReading] = useState(false);
  const overview = usePart(repo, iid, 'overview');
  const context = useGitlabContext(repo, overview.reload);
  const data = mrPart(overview.data, 'overview');
  const full: MrContext | null = data && { ...context, head: data.head, approvals: data.approvals };
  useKeys(focused, [
    { key: 'r', label: 'read again', run: overview.reload },
    ...(full
      ? [
          { key: '.', label: 'actions', run: () => void mrMenu(full) },
          { key: 'c', label: 'comment', run: () => void commentMr(full) },
        ]
      : []),
  ]);
  return (
    <State of={overview}>
      {() =>
        full && data ? (
          <>
            <Header context={full} />
            <Tabs tabs={[...TABS]} active={tab} onChange={(id) => TABS.filter((one) => one.id === id).forEach((one) => setTab(one.id))} focused={focused && !reading} />
            {tab === 'overview' ? <Unread timeline={data.timeline} /> : null}
            {tab === 'overview' ? (
              <Conversation entries={mrEntries(data.head, data.timeline.items)} focused={focused} onReading={setReading} facts={factsOf(full, openThreads(data.timeline.items))} onOpen={(entry) => void entryMenu(full, entry)} />
            ) : (
              <Part key={tab} repo={repo} iid={iid} tab={tab} focused={focused} places={places} />
            )}
          </>
        ) : null
      }
    </State>
  );
}

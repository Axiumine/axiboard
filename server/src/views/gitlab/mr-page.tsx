// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A merge request's page: its overview, commits, changes and pipelines.
import { useState, type ReactNode } from 'react';
import { mergeAdvice, mrBadges, mrEndLine, mrKind, mrPart, mrStatusRows, openThreads } from '@axiboard/shared/gitlab-model';
import type { RepoRef } from '@axiboard/shared/issues-model';
import { LabelChips } from '../../ui/chips';
import { useKeys } from '../../ui/hooks';
import { Message, plainText, State, Tabs } from '../../ui/kit';
import { Conversation } from '../forges/conversation';
import { Overlaid, useOver, type Over } from '../forges/over';
import { joined, plural } from '../forges/text';
import { Under, useWriter } from '../forges/writer';
import { ofRepo, useRepoName } from '../forges/repo-name';
import { useGitlabContext } from './gitlab-data';
import { commentMr, entryMenu, mrMenu, type MrContext } from './mr-actions';
import { mrEntries } from './mr-entries';
import { useMrExtras, type MrExtraPlaces } from './mr-extras';
import { Part, usePart, type MrTab, type PartPlaces } from './mr-parts';
import { useMrPictures } from './mr-pictures';
import { useMrSessions } from './mr-sessions';

const TABS = [
  { id: 'overview', title: 'Overview' },
  { id: 'commits', title: 'Commits' },
  { id: 'changes', title: 'Changes' },
  { id: 'pipelines', title: 'Pipelines' },
] as const;

export interface MrPlaces extends PartPlaces, MrExtraPlaces {}

/** What could not be read of the discussion, or was left out of it. */
function Unread({ timeline }: Readonly<{ timeline: { error: string | null; truncated: boolean } }>): ReactNode {
  return (
    <>
      {timeline.error ? <Message text={plainText(`The discussion could not be read: ${timeline.error}`)} tone="danger" /> : null}
      {timeline.truncated ? <Message text="Only the first part of the discussion is shown. The rest is on GitLab." tone="warning" /> : null}
    </>
  );
}

const ROW_MARKS = { ok: '✓', wait: '…', fail: '✕' };

function factsOf({ head, approvals }: MrContext, open: number): string[] {
  const { reason } = mergeAdvice(head);
  return [
    head.state === 'opened' ? '' : mrEndLine(head),
    joined(...mrBadges(head).map((badge) => badge.text), open > 0 && plural(open, 'unresolved thread')),
    // The merge status, the pipeline, the approvals, the threads, the commits behind, a rebase and its errors.
    mrStatusRows(head, approvals)
      .map((row) => `${ROW_MARKS[row.kind]} ${row.text}`)
      .join(' · '),
    head.state === 'opened' && reason ? `Merge: ${reason}` : '',
    joined(head.assignees.length > 0 && `Assignees: ${head.assignees.map((one) => one.username).join(', ')}`, head.reviewers.length > 0 && `Reviewers: ${head.reviewers.map((one) => one.username).join(', ')}`, head.milestone && `Milestone: ${head.milestone.title}`),
  ].filter(Boolean);
}

function Header({ context }: Readonly<{ context: MrContext }>): ReactNode {
  const { head } = context;
  const name = useRepoName()(context.ref.folder);
  return (
    <>
      <Message text={ofRepo(name, plainText(`!${head.iid} ${head.title}`))} tone="text" />
      <Message text={joined(mrKind(head), head.author.name, `${head.sourceBranch} → ${head.targetBranch}`)} />
      {head.labels.length ? (
        <box flexShrink={0}>
          <LabelChips labels={head.labels} all />
        </box>
      ) : null}
    </>
  );
}

/** What can be done with it, and what stands over the page: conflicts, others that change the same files. */
function Actions({ full, project, focused, places }: Readonly<{ full: MrContext; project: string; focused: boolean; places: MrExtraPlaces }>): ReactNode {
  const extras = useMrExtras(full.ref, full.head, project, places);
  const entries = extras.flatMap((extra) => extra.entries);
  useKeys(focused, [{ key: '.', label: 'actions', run: () => void mrMenu(full, entries) }, { key: 'c', label: 'comment', run: () => void commentMr(full) }, ...extras.map((extra) => extra.key)]);
  return (
    <>
      {extras.map(({ line }) => (
        <Message key={line.text} text={line.text} tone={line.tone} />
      ))}
    </>
  );
}

interface BodyProps {
  readonly repo: RepoRef;
  readonly full: MrContext;
  /** The host and the project's path with a space between them. */
  readonly project: string;
  readonly talk: { readonly error: string | null; readonly truncated: boolean; readonly items: Parameters<typeof mrEntries>[1] };
  readonly focused: boolean;
  readonly over: Over;
  readonly tab: MrTab;
  readonly setTab: (tab: MrTab) => void;
  readonly badge: string;
  readonly places: MrPlaces;
}

/** The page once the merge request is read: its head, what stands over it and the tabs. */
function Body({ repo, full, project, talk, focused, over, tab, setTab, badge, places }: BodyProps): ReactNode {
  // While a message is read, the arrows are its own and not the tabs'.
  const [reading, setReading] = useState(false);
  const { head } = full;
  // A picture stands over the Overview: another tab, by the mouse, closes it, and the page's keys are back.
  const showTab = (next: MrTab): void => {
    over.close();
    setTab(next);
  };
  return (
    <>
      <Header context={full} />
      <Actions full={full} project={project} focused={focused && !over.drawn} places={places} />
      {badge ? <Message text={`${badge} worked on this: v`} /> : null}
      <Tabs tabs={[...TABS]} active={tab} onChange={(id) => TABS.filter((one) => one.id === id).forEach((one) => showTab(one.id))} focused={focused && !reading && !over.drawn} />
      {tab === 'overview' ? <Unread timeline={talk} /> : null}
      {tab === 'overview' ? (
        <Overlaid over={over} focused={focused}>
          {(live) => <Conversation entries={mrEntries(head, talk.items)} focused={live} onReading={setReading} facts={factsOf(full, openThreads(talk.items))} onOpen={(entry) => void entryMenu(full, entry)} />}
        </Overlaid>
      ) : (
        <Part key={tab} repo={repo} iid={head.iid} tab={tab} focused={focused} places={places} />
      )}
    </>
  );
}

export function MrPage({ repo, iid, focused, places }: Readonly<{ repo: RepoRef; iid: number; focused: boolean; places: MrPlaces }>): ReactNode {
  const [tab, setTab] = useState<MrTab>('overview');
  const overview = usePart(repo, iid, 'overview');
  const context = useGitlabContext(repo, overview.reload);
  // A comment or a description is written in place of the page.
  const writer = useWriter(context, `${repo.folder}:!${iid}`, focused);
  const live = focused && !writer.writing;
  const data = mrPart(overview.data, 'overview');
  const full: MrContext | null = data && { ...writer.context, head: data.head, approvals: data.approvals };
  const over = useOver();
  const sessions = useMrSessions({ repo, focused: live && !over.drawn, project: overview.data, requests: data ? [data.head] : [] });
  // The pictures are shown over the conversation, which is on the Overview tab alone.
  useMrPictures({ over, focused: live && tab === 'overview', project: overview.data, talk: data && { head: data.head, items: data.timeline.items } });
  useKeys(live && !over.drawn, [{ key: 'r', label: 'read again', run: overview.reload }]);
  return (
    <State of={overview}>
      {() =>
        full && data ? (
          <>
            <Under hidden={writer.writing}>
              <Body repo={repo} full={full} project={[data.host, data.fullPath].join(' ')} talk={data.timeline} focused={live} over={over} tab={tab} setTab={setTab} badge={sessions.badge} places={places} />
            </Under>
            {writer.box}
          </>
        ) : null
      }
    </State>
  );
}

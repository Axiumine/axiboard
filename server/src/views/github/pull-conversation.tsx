// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Conversation tab: the description and the timeline, with what stands in the way of merging above them.
import { useEffect, useRef, type ReactNode } from 'react';
import type { RepoRef } from '@axiboard/shared/issues-model';
import { statusRows } from '@axiboard/shared/pulls-detail-model';
import { prSearchRanges, type Search } from '@axiboard/shared/pulls-search-model';
import type { ConversationAnswer, PullRequestHead, ReviewThread, TimelineItem } from '@axiboard/shared/remote/dto-review';
import type { Link } from '../../link/link';
import { LabelChips } from '../../ui/chips';
import { useKeys, useLoaded, type Loaded } from '../../ui/hooks';
import { Message } from '../../ui/kit';
import { Conversation } from '../forges/conversation';
import { Overlaid, useOver } from '../forges/over';
import { withRemote } from '../forges/repo';
import { answered, joined } from '../forges/text';
import { comment, messageMenu, threadMenu, type MessageContext } from './message-actions';
import { pullEntries, type PullEntry } from './pull-entries';
import { usePullPictures } from './pull-pictures';

export interface Talk {
  readonly head: PullRequestHead;
  readonly items: TimelineItem[];
  readonly threads: ReviewThread[];
  readonly hasNextPage: boolean;
}

export interface LoadedTalk extends Loaded<Talk> {
  readonly more: () => void;
}

async function readPage(link: Link, ref: RepoRef, number: number, after: string | null): Promise<ConversationAnswer> {
  return answered(await link.request('get-pull-request-conversation', ref.projectId, ref.folder, withRemote(ref, { number, ...(after ? { after } : {}) })), 'The conversation could not be read.');
}

/** Where the page after this one starts, or null when it is the last. */
const nextOf = ({ timeline }: ConversationAnswer): string | null => (timeline?.hasNextPage ? timeline.endCursor : null);

/** The pull request and `count` pages of its timeline. */
async function readTalk(link: Link, ref: RepoRef, number: number, count: number): Promise<Talk> {
  const first = await readPage(link, ref, number, null);
  const pages = [first];
  let after = nextOf(first);
  while (pages.length < count && after !== null) {
    const page = await readPage(link, ref, number, after);
    pages.push(page);
    after = nextOf(page);
  }
  const head = first.pr;
  if (!head) throw new Error('The pull request could not be read.');
  return { head, items: pages.flatMap((page) => page.timeline?.items ?? []), threads: pages.flatMap((page) => page.threads ?? []), hasNextPage: after !== null };
}

export function useTalk(ref: RepoRef, number: number): LoadedTalk {
  const count = useRef(1);
  const loaded = useLoaded(`talk ${ref.folder} ${number}`, (link) => readTalk(link, ref, number, count.current));
  const more = (): void => {
    count.current += 1;
    loaded.reload();
  };
  return { ...loaded, more };
}

function factsOf(head: PullRequestHead): string[] {
  const reviewers = head.reviewers.map((one) => `${one.login} (${one.state.toLowerCase().replace(/_/g, ' ')})`);
  const lines = [joined(...statusRows(head).rows.map((row) => row.text)), joined(reviewers.length > 0 && `Reviewers: ${reviewers.join(', ')}`, head.assignees.length > 0 && `Assignees: ${head.assignees.map((one) => one.login).join(', ')}`)];
  return lines.filter(Boolean);
}

function Labels({ labels }: Readonly<{ labels: PullRequestHead['labels'] }>): ReactNode {
  if (!labels.length) return null;
  return (
    <box flexShrink={0} flexDirection="row" paddingLeft={1}>
      <text flexShrink={0}>Labels:</text>
      <LabelChips labels={labels} all />
    </box>
  );
}

/** An entry that holds words of the search is marked: in what was written, not in the names and times over it. */
function marked(entry: PullEntry, search: Search | undefined): PullEntry {
  const written = [...(entry.message ? [entry.message] : []), ...(entry.thread?.comments ?? [])];
  const text = written.map((one) => one.body).join('\n');
  return prSearchRanges(text, search).length ? { ...entry, row: { ...entry.row, mark: '»', tone: 'accent' } } : entry;
}

interface ConversationTabProps {
  readonly talk: Talk & Pick<LoadedTalk, 'more'>;
  readonly context: MessageContext;
  readonly focused: boolean;
  readonly onReading?: (reading: boolean) => void;
  /** Says when a picture is over the conversation, whose keys are then the only ones of the page. */
  readonly onCovered?: ((covered: boolean) => void) | undefined;
  /** The search of the list the pull request was opened from. */
  readonly search?: Search | undefined;
}

export function PullConversation({ talk, context, focused, onReading, onCovered, search }: Readonly<ConversationTabProps>): ReactNode {
  const open = (entry: PullEntry): void => {
    if (entry.thread) void threadMenu(context, entry.thread);
    else if (entry.message) void messageMenu(context, entry.message);
  };
  const entries = pullEntries(talk.head, talk.items, talk.threads, talk.hasNextPage).map((entry) => marked(entry, search));
  const over = useOver();
  const covered = over.drawn !== null;
  useEffect(() => {
    onCovered?.(covered);
    // With another tab in its place, by the mouse, the picture is gone too.
    return () => onCovered?.(false);
  }, [covered, onCovered]);
  usePullPictures(over, focused, entries);
  useKeys(focused && !over.drawn, [{ key: 'c', label: 'comment', run: () => void comment(context) }, ...(talk.hasNextPage ? [{ key: 'm', label: 'load more', run: talk.more }] : [])]);
  return (
    <Overlaid over={over} focused={focused}>
      {(live) => (
        <>
          <Labels labels={talk.head.labels} />
          <Conversation entries={entries} focused={live} facts={factsOf(talk.head)} onOpen={open} onReading={onReading} />
          {talk.hasNextPage ? <Message text="There is more: m loads it" /> : null}
        </>
      )}
    </Overlaid>
  );
}

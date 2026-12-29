// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Conversation tab: the description and the timeline, with what stands in the way of merging above them.
import { useRef, type ReactNode } from 'react';
import type { RepoRef } from '@axiboard/shared/issues-model';
import { statusRows } from '@axiboard/shared/pulls-detail-model';
import type { ConversationAnswer, PullRequestHead, ReviewThread, TimelineItem } from '@axiboard/shared/remote/dto-review';
import type { Link } from '../../link/link';
import { useKeys, useLoaded, type Loaded } from '../../ui/hooks';
import { Message } from '../../ui/kit';
import { Conversation } from '../forges/conversation';
import { withRemote } from '../forges/repo';
import { answered, joined } from '../forges/text';
import { comment, messageMenu, threadMenu, type MessageContext } from './message-actions';
import { pullEntries, type PullEntry } from './pull-entries';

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
  const lines = [
    joined(...statusRows(head).rows.map((row) => row.text)),
    joined(reviewers.length > 0 && `Reviewers: ${reviewers.join(', ')}`, head.assignees.length > 0 && `Assignees: ${head.assignees.map((one) => one.login).join(', ')}`, head.labels.length > 0 && `Labels: ${head.labels.map((one) => one.name).join(', ')}`),
  ];
  return lines.filter(Boolean);
}

export function PullConversation({ talk, context, focused, onReading }: Readonly<{ talk: Talk & Pick<LoadedTalk, 'more'>; context: MessageContext; focused: boolean; onReading?: (reading: boolean) => void }>): ReactNode {
  const open = (entry: PullEntry): void => {
    if (entry.thread) void threadMenu(context, entry.thread);
    else if (entry.message) void messageMenu(context, entry.message);
  };
  useKeys(focused, [{ key: 'c', label: 'comment', run: () => void comment(context) }, ...(talk.hasNextPage ? [{ key: 'm', label: 'load more', run: talk.more }] : [])]);
  return (
    <>
      <Conversation entries={pullEntries(talk.head, talk.items, talk.threads, talk.hasNextPage)} focused={focused} facts={factsOf(talk.head)} onOpen={open} onReading={onReading} />
      {talk.hasNextPage ? <Message text="There is more: m loads it" /> : null}
    </>
  );
}

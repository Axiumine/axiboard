// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The pull request, its messages, threads and state of conversation.golden.test.tsx.
import type { PrDetailState, PrListItem, PrMessage, PrThread } from './conversation';
import { unchecked } from '../../../../testing/stand-in';

export const NOW = new Date('2026-01-10T12:00:00Z');

export const PR: PrListItem & { title: string } = { number: 7, title: 'Add widgets', state: 'OPEN', isDraft: false, author: 'dev-one', base: 'main', comments: 3, commitCount: 2, changedFiles: 4, checks: 'FAILURE' };

export function message(extra: Partial<PrMessage> = {}): PrMessage {
  return {
    kind: 'comment',
    id: 'IC_1',
    url: 'https://github.com/acme/widgets/pull/7#issuecomment-1',
    author: 'dev-two',
    avatar: 'https://avatars.example.com/u/2?v=4',
    association: 'MEMBER',
    body: 'Looks **good**',
    bodyHtml: '<p>Looks <strong>good</strong></p>',
    createdAt: '2026-01-09T12:00:00Z',
    editedAt: null,
    can: { update: true, delete: true, minimize: false, react: true },
    minimized: null,
    reactions: [
      { content: 'THUMBS_UP', count: 2, mine: true },
      { content: 'EYES', count: 1, mine: false },
    ],
    ...extra,
  };
}

export function thread(extra: Partial<PrThread> = {}): PrThread {
  return {
    id: 'PRRT_1',
    path: 'src/widget.js',
    line: 12,
    resolved: false,
    outdated: false,
    resolvedBy: null,
    can: { resolve: true, unresolve: false, reply: true },
    reviewId: 'PRR_1',
    diffHunk: '@@ -1,8 +1,9 @@\n a\n b\n c\n d\n e\n f\n+g',
    comments: [message({ kind: 'review-comment', id: 'PRRC_1' })],
    ...extra,
  };
}

export type State = PrDetailState;
export function freshD(extra: Partial<State> = {}): State {
  return { tab: 'conversation', conversation: null, commits: null, checks: null, openThreads: new Set(), shownHidden: new Set(), editors: new Set(), ...extra };
}

export const commit = (n: number, author = 'dev-one') => ({ kind: 'commit', oid: String(n).repeat(40), short: String(n).repeat(7), headline: `Step ${n}`, author, createdAt: '2026-01-09T10:00:00Z', checks: unchecked<string | null>(null) });

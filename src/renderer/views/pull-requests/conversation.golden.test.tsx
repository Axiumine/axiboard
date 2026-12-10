// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Conversation tab of an open pull request (the former pull-request-detail-view.js:
// prdTabsHtml, prdMessageHtml, prdThreadHtml, prdEventHtml, prdStatusBoxHtml,
// prdComposerHtml, prdSidebarHtml, prdTimelineHtml, prdConversationHtml)
// against its React components in conversation.tsx. The goldens
// (testing/golden/r10/__goldens__/conversation.json) hold the legacy builders'
// HTML, captured in a node:vm context before the legacy files went (git history
// has that side); each component, rendered with renderToStaticMarkup, must
// normalize to the same markup.
// Run: npx vitest run src/renderer/views/pull-requests/conversation.golden.test.tsx
/// <reference types="node" />
process.env.TZ = 'UTC';

import '../../../../testing/pull-requests-page-setup';
import { describe, expect, test } from 'vitest';
import path from 'node:path';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { gitDiffLines } from '../git-workspace/workspace';
import { relative } from './commits-checks-helpers';
import { safeHtml } from './pr-markdown';
import type { PurifyLike } from './pr-markdown';
import { renderToStaticMarkup } from 'react-dom/server';
import type { ReactElement } from 'react';
import {
  PrDepsProvider, PrdComposer, PrdConversation, PrdEvent, PrdEventText, PrdMessage, PrdSidebar, PrdStatusBox, PrdTabs, PrdThread, PrdTimeline,
} from './conversation';
import type { PrConversation, PrDeps, PrDetailState, PrEvent, PrHead, PrListItem, PrMessage, PrThread } from './conversation';

const require = createRequire(import.meta.url);
// eslint-disable-next-line @typescript-eslint/no-require-imports
const golden = require('../../../../testing/golden/index.js');

const GOLDENS = path.join(import.meta.dirname, '../../../../testing/golden/r10/__goldens__');
const missing: string = golden.missingDeps();

// --- The legacy builders each golden was captured from (the legacy files are gone; git history has them) ---

type Builders = {
  prdTabsHtml(pr: unknown, d: unknown): string;
  prdMessageHtml(message: unknown, opts?: unknown): string;
  prdThreadHtml(thread: unknown, opts: unknown): string;
  prdEventHtml(event: unknown, now: Date): string;
  prdEventText(event: unknown): string;
  prdStatusBoxHtml(pr: unknown, conv: unknown): string;
  prdComposerHtml(pr: unknown, conv: unknown, drafts: unknown): string;
  prdSidebarHtml(head: unknown): string;
  prdTimelineHtml(conv: unknown, opts: unknown): string;
  prdConversationHtml(conv: unknown, opts: unknown): string;
  prSafeHtml(html: unknown, fallback: unknown): string;
  prRelative(iso: unknown, now: Date): string;
  gitDiffLines?: (text: string, opts: { filename: string }) => string;
  PICONS: Record<string, ((size?: number) => string) | undefined>;
};

/** A stand-in for DOMPurify: drops scripts, marks nothing else. */
const fakePurify: PurifyLike = {
  addHook(): void { /* hooks are not run */ },
  sanitize(html: string): string { return html.replace(/<script[\s\S]*?<\/script>/gi, ''); },
};

const icon = (name: string) => (size?: number) => `<svg data-icon="${name}" width="${size ?? 14}"></svg>`;
const ICONS = new Proxy({}, { get: (_t, name: string) => (name === 'undefined' ? undefined : icon(name)) }) as PrDeps['icons'];

/**
 * What the components are given, as the legacy context gave its builders when the goldens were
 * captured: 'purify' with a DOMPurify and the diff lines, 'plain' with neither. The relative time is
 * the ISO day (that context had no git-graph-render.js).
 */
function depsFor(ctx: 'purify' | 'plain'): PrDeps {
  const purify = ctx === 'purify' ? fakePurify : null;
  return {
    icons: ICONS,
    safeHtml: (html, fallback) => safeHtml(html, fallback, purify),
    diffLinesHtml: ctx === 'purify' ? (text, filename) => gitDiffLines(text, { filename }) : undefined,
    relative: (iso, now) => relative(iso, now),
  };
}

// --- Fixtures ---

const NOW = new Date('2026-01-10T12:00:00Z');

const PR: PrListItem = { number: 7, title: 'Add widgets', state: 'OPEN', isDraft: false, author: 'dev-one', base: 'main', comments: 3, commitCount: 2, changedFiles: 4, checks: 'FAILURE' } as PrListItem;

function message(extra: Partial<PrMessage> = {}): PrMessage {
  return {
    kind: 'comment', id: 'IC_1', url: 'https://github.com/acme/widgets/pull/7#issuecomment-1',
    author: 'dev-two', avatar: 'https://avatars.example.com/u/2?v=4', association: 'MEMBER',
    body: 'Looks **good**', bodyHtml: '<p>Looks <strong>good</strong></p>', createdAt: '2026-01-09T12:00:00Z', editedAt: null,
    can: { update: true, delete: true, minimize: false, react: true }, minimized: null,
    reactions: [{ content: 'THUMBS_UP', count: 2, mine: true }, { content: 'EYES', count: 1, mine: false }],
    ...extra,
  };
}

function thread(extra: Partial<PrThread> = {}): PrThread {
  return {
    id: 'PRRT_1', path: 'src/widget.js', line: 12, resolved: false, outdated: false, resolvedBy: null,
    can: { resolve: true, unresolve: false, reply: true }, reviewId: 'PRR_1',
    diffHunk: '@@ -1,8 +1,9 @@\n a\n b\n c\n d\n e\n f\n+g',
    comments: [message({ kind: 'review-comment', id: 'PRRC_1' })],
    ...extra,
  };
}

type State = PrDetailState;
function freshD(extra: Partial<State> = {}): State {
  return { tab: 'conversation', conversation: null, commits: null, checks: null, openThreads: new Set(), shownHidden: new Set(), editors: new Set(), ...extra };
}

const commit = (n: number, author = 'dev-one') => ({ kind: 'commit', oid: String(n).repeat(40), short: String(n).repeat(7), headline: `Step ${n}`, author, createdAt: '2026-01-09T10:00:00Z', checks: null as string | null });

const HEAD: PrHead = {
  id: 'PR_7', author: 'dev-one', avatar: 'https://avatars.example.com/u/1', association: 'OWNER', state: 'OPEN',
  body: 'Adds widgets.', bodyHtml: '<p>Adds widgets.</p><script>alert(1)</script>', createdAt: '2026-01-08T09:00:00Z',
  comments: 5, commitCount: 3, checks: 'SUCCESS', reviewDecision: 'REVIEW_REQUIRED', mergeable: 'MERGEABLE', mergeStateStatus: 'CLEAN',
  can: { update: true, assign: true, label: true, updateBranch: false, close: true, reopen: false },
  reviewers: [{ kind: 'user', login: 'dev-two', avatar: 'https://avatars.example.com/u/2', state: 'APPROVED' }, { kind: 'team', login: 'core', name: 'Core <team>', state: 'REQUESTED' }, { kind: 'user', login: 'dev-three', avatar: null, state: 'WHATEVER' }],
  assignees: [{ login: 'dev-one', avatar: 'https://avatars.example.com/u/1' }, { login: 'dev-four', avatar: 'ftp://nope' }],
  labels: [{ id: 'L_1', name: 'bug', color: 'd73a4a', description: 'Something is wrong' }, { id: 'L_2', name: 'light', color: 'ffffff' }, { id: 'L_3', name: 'odd <name>', color: 'zzz', description: 'say "hi"' }],
};

// --- The cases ---

type Case = { name: string; ctx?: 'purify' | 'plain'; legacy: (b: Builders) => string; react: () => ReactElement };
const cases: Case[] = [];
const add = (name: string, legacy: Case['legacy'], react: Case['react'], ctx: Case['ctx'] = 'purify'): void => { cases.push({ name, legacy, react, ctx }); };

// Tabs
const tabs = (name: string, pr: PrListItem, d: State): void => add(`tabs/${name}`, b => b.prdTabsHtml(pr, d), () => <PrdTabs pr={pr} d={d} />);
tabs('default', PR, freshD());
tabs('files chosen', PR, freshD({ tab: 'files' }));
tabs('commits chosen', PR, freshD({ tab: 'commits' }));
tabs('checks read, passing', PR, freshD({ tab: 'checks', checks: { list: [{}, {}, {}], rollup: 'SUCCESS' } }));
tabs('checks read, empty list', PR, freshD({ checks: { list: [], rollup: 'FAILURE' } }));
tabs('merged: no review button', { ...PR, state: 'MERGED' }, freshD());
tabs('closed', { ...PR, state: 'CLOSED' }, freshD());
tabs('no counts', { number: 9, state: 'OPEN' }, freshD());
tabs('pending checks, zero comments', { ...PR, comments: 0, checks: 'PENDING', changedFiles: 0 }, freshD());
tabs('no checks state', { ...PR, checks: null }, freshD());
tabs('error and expected', { ...PR, checks: 'ERROR' }, freshD({ checks: { list: [{}], rollup: 'EXPECTED' } }));
tabs('conversation read, commits read', PR, freshD({ conversation: { pr: { comments: 11, commitCount: 6 } }, commits: { list: [{}], totalCount: 9 } }));
tabs('conversation read only', PR, freshD({ conversation: { pr: { comments: 1, commitCount: 1 } } }));

// Messages
const msg = (name: string, m: PrMessage, o: { prAuthor?: string; editing?: boolean; draft?: string | null; shownHidden?: boolean; compact?: boolean } = {}, ctx: Case['ctx'] = 'purify'): void => {
  const opts = { now: NOW, ...o };
  add(`message/${name}`, b => b.prdMessageHtml(m, opts), () => <PrdMessage message={m} {...opts} />, ctx);
};
msg('comment', message(), { prAuthor: 'dev-two' });
msg('comment by someone else', message());
msg('compact', message(), { compact: true });
msg('author and owner', message({ association: 'OWNER' }), { prAuthor: 'dev-two' });
msg('first-time contributor', message({ association: 'FIRST_TIMER' }));
msg('unknown association', message({ association: 'NONE' }));
msg('avatar not https', message({ avatar: 'javascript:x' }));
msg('avatar http', message({ avatar: 'http://avatars.example.com/u/2' }));
msg('avatar without a query', message({ avatar: 'https://avatars.example.com/u/2' }));
msg('no avatar, no author', message({ avatar: null, author: null }));
msg('author needs escaping', message({ author: '<b>x</b> & "y"', avatar: null }));
msg('no reactions allowed', message({ can: { update: false, delete: false, minimize: false, react: false } }));
msg('no can at all', message({ can: undefined }));
msg('no reactions', message({ reactions: [] }));
msg('reactions null', message({ reactions: null }));
msg('every reaction', message({ reactions: ['THUMBS_UP', 'THUMBS_DOWN', 'LAUGH', 'HOORAY', 'CONFUSED', 'HEART', 'ROCKET', 'EYES', 'WEIRD'].map((content, i) => ({ content, count: i + 1, mine: i % 2 === 0 })) }));
msg('edited', message({ editedAt: '2026-01-09T13:00:00Z' }));
msg('no date', message({ createdAt: null }));
msg('bad date', message({ createdAt: 'not a date' }));
msg('no id', message({ id: null }));
msg('editing', message(), { editing: true, draft: 'Changed my mind' });
msg('editing with draft needing escape', message(), { editing: true, draft: 'a </textarea><b>"q"</b> & more' });
msg('editing without a draft', message({ body: 'Original <text>' }), { editing: true });
msg('editing without a body', message({ body: null }), { editing: true });
msg('hidden', message({ minimized: 'off_topic' }));
msg('hidden needing escape', message({ minimized: 'spam_<x>' }));
msg('hidden, shown anyway', message({ minimized: 'off_topic' }), { shownHidden: true });
msg('empty body (comment)', message({ body: '', bodyHtml: '' }));
msg('blank body (comment)', message({ body: '  \n ', bodyHtml: '' }));
msg('no body at all', message({ body: undefined }));
msg('body with a script', message({ bodyHtml: '<p>hi</p><script>alert(1)</script><ul><li>x</li></ul>' }));
msg('without DOMPurify', message({ body: 'plain <b>text</b> & more' }), {}, 'plain');
msg('description', message({ kind: 'description', id: 'PR_7' }), { prAuthor: 'dev-two' });
msg('description, empty', message({ kind: 'description', id: 'PR_7', body: '' }));
msg('description, editing', message({ kind: 'description', id: 'PR_7' }), { editing: true });
msg('description, editing with draft', message({ kind: 'description', id: 'PR_7' }), { editing: true, draft: 'New text' });
msg('description, no id', message({ kind: 'description', id: undefined, body: 'x' }));
for (const state of ['APPROVED', 'CHANGES_REQUESTED', 'COMMENTED', 'DISMISSED', 'PENDING', 'SOMETHING', null]) {
  msg(`review ${state}`, message({ kind: 'review', id: 'PRR_1', state, submittedAt: '2026-01-09T18:00:00Z' }));
}
msg('review, own pull request', message({ kind: 'review', id: 'PRR_1', state: 'APPROVED' }), { prAuthor: 'dev-two' });
msg('review, editing', message({ kind: 'review', id: 'PRR_1', state: 'COMMENTED' }), { editing: true });
msg('review comment, compact, hidden', message({ kind: 'review-comment', id: 'PRRC_9', minimized: 'resolved' }), { compact: true });

// Threads
const thr = (name: string, t: PrThread, o: { d?: State; drafts?: Map<string, string>; prAuthor?: string } = {}, ctx: Case['ctx'] = 'purify'): void => {
  const d = o.d ?? freshD();
  const drafts = o.drafts ?? new Map<string, string>();
  const opts = { prAuthor: o.prAuthor ?? '', now: NOW, d, drafts };
  add(`thread/${name}`, b => b.prdThreadHtml(t, opts), () => <PrdThread thread={t} {...opts} />, ctx);
};
thr('open', thread());
thr('open, by the author', thread({ comments: [message({ kind: 'review-comment', id: 'PRRC_1', author: 'dev-one' })] }), { prAuthor: 'dev-one' });
thr('open, two comments', thread({ comments: [message({ kind: 'review-comment', id: 'PRRC_1' }), message({ kind: 'review-comment', id: 'PRRC_2', author: 'dev-one', reactions: [] })] }));
thr('resolved', thread({ resolved: true, resolvedBy: 'dev-one', can: { resolve: false, unresolve: true, reply: true } }));
thr('resolved, no resolver', thread({ resolved: true, can: { resolve: false, unresolve: false, reply: true } }));
thr('resolved and opened', thread({ resolved: true, resolvedBy: 'dev-one', can: { resolve: false, unresolve: true, reply: true } }), { d: freshD({ openThreads: new Set(['PRRT_1']) }) });
thr('outdated', thread({ outdated: true }));
thr('outdated and resolved', thread({ outdated: true, resolved: true, resolvedBy: 'a<b' }), { d: freshD({ openThreads: new Set(['PRRT_1']) }) });
thr('replying with a draft', thread(), { d: freshD({ editors: new Set(['reply:PRRT_1']) }), drafts: new Map([['reply:PRRT_1', 'On <it>']]) });
thr('replying without a draft', thread(), { d: freshD({ editors: new Set(['reply:PRRT_1']) }) });
thr('no reply allowed', thread({ can: { resolve: true, unresolve: false, reply: false } }));
thr('no tools allowed', thread({ can: {} }));
thr('no line', thread({ line: null }));
thr('line zero', thread({ line: 0 }));
thr('no hunk', thread({ diffHunk: '' }));
thr('hunk without header', thread({ diffHunk: 'x\n-y\n+z' }));
thr('long hunk', thread({ diffHunk: '@@ -1 +1 @@\n' + Array.from({ length: 20 }, (_, i) => `${i % 3 === 0 ? '+' : i % 3 === 1 ? '-' : ' '}line ${i}`).join('\n'), path: 'a/b.ts' }));
thr('hunk with markup', thread({ diffHunk: '@@ -1 +1 @@\n+<b>"x"</b> & y' }));
thr('hunk as text (no diff renderer)', thread(), {}, 'plain');
thr('path needs escaping', thread({ path: 'src/<x>&"y".js' }));
thr('comment being edited', thread(), { d: freshD({ editors: new Set(['edit:PRRC_1']) }), drafts: new Map([['edit:PRRC_1', 'edited text']]) });
thr('comment hidden, then shown', thread({ comments: [message({ kind: 'review-comment', id: 'PRRC_1', minimized: 'spam' })] }), { d: freshD({ shownHidden: new Set(['PRRC_1']) }) });
thr('comment hidden', thread({ comments: [message({ kind: 'review-comment', id: 'PRRC_1', minimized: 'spam' })] }));
thr('no comments', thread({ comments: [] }));

// Events
const EVENTS: PrEvent[] = [
  { type: 'force-pushed', from: 'abc1234', to: 'def5678' },
  { type: 'base-changed', from: 'develop', to: 'main' },
  { type: 'renamed', from: 'WIP <b>', to: 'Add <img src=x>' },
  { type: 'renamed' },
  { type: 'closed' }, { type: 'reopened' },
  { type: 'merged', commit: 'abc1234', to: 'main' },
  { type: 'merged' },
  { type: 'ready' }, { type: 'draft' },
  { type: 'review-requested', subject: 'dev-two' }, { type: 'review-requested' },
  { type: 'review-request-removed', subject: 'dev-two' }, { type: 'review-request-removed' },
  { type: 'review-dismissed', subject: 'dev-two', message: 'outdated <b>' }, { type: 'review-dismissed', subject: 'dev-two' }, { type: 'review-dismissed' },
  { type: 'labeled', label: { name: 'bug', color: 'd73a4a', description: 'Something is wrong' } },
  { type: 'labeled', label: { name: 'light', color: 'ffffff' } },
  { type: 'labeled', label: { name: 'x', color: 'oops' } },
  { type: 'labeled' }, { type: 'unlabeled', label: { name: 'bug', color: '000000' } }, { type: 'unlabeled' },
  { type: 'assigned', subject: 'dev-one' }, { type: 'assigned', subject: 'dev-two' }, { type: 'assigned' }, { type: 'unassigned', subject: 'dev-two' }, { type: 'unassigned' },
  { type: 'branch-deleted', to: 'feature' }, { type: 'branch-deleted' }, { type: 'branch-restored' },
  { type: 'something-new' },
];
EVENTS.forEach((e, i) => {
  const event: PrEvent = { actor: 'dev-one', createdAt: '2026-01-09T11:00:00Z', ...e };
  add(`event/${i} ${e.type}`, b => b.prdEventHtml(event, NOW), () => <PrdEvent event={event} now={NOW} />);
  add(`event-text/${i} ${e.type}`, b => `<span class="pr-event-text">${b.prdEventText(event)}</span>`, () => <span className="pr-event-text"><PrdEventText event={event} /></span>);
});
add('event/no actor, no date', b => b.prdEventHtml({ type: 'closed' }, NOW), () => <PrdEvent event={{ type: 'closed' }} now={NOW} />);
add('event/actor needs escaping', b => b.prdEventHtml({ type: 'closed', actor: '<i>x</i>' }, NOW), () => <PrdEvent event={{ type: 'closed', actor: '<i>x</i>' }} now={NOW} />);
add('event/type needs escaping', b => b.prdEventHtml({ type: 'a"b', actor: 'x' }, NOW), () => <PrdEvent event={{ type: 'a"b', actor: 'x' }} now={NOW} />);

// Status box
const status = (name: string, pr: PrListItem, conv: PrConversation | null): void => add(`status/${name}`, b => b.prdStatusBoxHtml(pr, conv), () => <PrdStatusBox pr={pr} conv={conv} />);
const BEHIND: PrHead = { checks: 'SUCCESS', reviewDecision: 'APPROVED', mergeable: 'MERGEABLE', mergeStateStatus: 'BEHIND', can: { updateBranch: true } };
status('behind and allowed', PR, { pr: BEHIND });
status('behind, not allowed', PR, { pr: { ...BEHIND, can: { updateBranch: false } } });
status('conflicts', PR, { pr: { ...BEHIND, mergeable: 'CONFLICTING', mergeStateStatus: 'DIRTY' } });
status('changes requested, failing', PR, { pr: { checks: 'FAILURE', reviewDecision: 'CHANGES_REQUESTED' } });
status('errored checks', PR, { pr: { checks: 'ERROR', reviewDecision: 'REVIEW_REQUIRED' } });
status('pending checks', PR, { pr: { checks: 'PENDING' } });
status('expected checks', PR, { pr: { checks: 'EXPECTED' } });
status('draft', { ...PR, isDraft: true, checks: null }, { pr: {} });
status('nothing to say', { ...PR, checks: null }, { pr: {} });
status('no conversation, from the list', { ...PR, checks: 'SUCCESS', reviewDecision: 'APPROVED', mergeable: 'CONFLICTING' }, null);
status('no conversation, behind from the list', { ...PR, checks: null, mergeStateStatus: 'BEHIND', viewerCanUpdateBranch: true }, null);
status('no conversation, behind, cannot update', { ...PR, checks: null, mergeStateStatus: 'BEHIND', viewerCanUpdateBranch: false }, null);
status('base needs escaping', { ...PR, checks: null, base: 'a<b', mergeStateStatus: 'BEHIND', viewerCanUpdateBranch: true }, { pr: { mergeable: 'CONFLICTING' } });
status('merged', { ...PR, state: 'MERGED' }, { pr: BEHIND });
status('closed', { ...PR, state: 'CLOSED' }, { pr: BEHIND });

// Composer
const composer = (name: string, pr: PrListItem, conv: PrConversation | null, drafts: Map<string, string> = new Map()): void =>
  add(`composer/${name}`, b => b.prdComposerHtml(pr, conv, drafts), () => <PrdComposer pr={pr} conv={conv} drafts={drafts} />);
composer('open, can close', PR, { pr: { can: { close: true, reopen: false } } }, new Map([['composer:7', 'half written <b>']]));
composer('open, cannot close', PR, { pr: { can: { close: false } } });
composer('closed, can reopen', { ...PR, state: 'CLOSED' }, { pr: { can: { close: false, reopen: true } } });
composer('closed, cannot reopen', { ...PR, state: 'CLOSED' }, { pr: { can: { reopen: false } } });
composer('merged', { ...PR, state: 'MERGED' }, { pr: { can: { close: true, reopen: true } } });
composer('no conversation, open from the list', { ...PR, viewerCanClose: true }, null);
composer('no conversation, closed from the list', { ...PR, state: 'CLOSED', viewerCanReopen: true }, null);
composer('no conversation, plain', PR, null);

// Sidebar
const side = (name: string, head: PrHead): void => add(`sidebar/${name}`, b => b.prdSidebarHtml(head), () => <PrdSidebar head={head} />);
side('full', HEAD);
side('empty', {});
side('nothing editable', { ...HEAD, can: { update: false, assign: false, label: false } });
side('merged: reviewers not editable', { ...HEAD, state: 'MERGED' });
side('only labels', { labels: [{ name: 'a', color: '00ff00' }], can: { label: true } });
side('only people', { reviewers: [{ login: 'x', state: 'DISMISSED' }, { login: 'y', state: 'COMMENTED' }, { login: 'z', state: 'CHANGES_REQUESTED' }, { login: 'w', state: 'PENDING' }], assignees: [{ login: 'q' }] });
side('reviewer without a state', { reviewers: [{ login: 'x' }] });

// Timeline and conversation
const detail = (extra: Partial<State> = {}): State => freshD(extra);
const timeline = (name: string, conv: PrConversation, d: State, drafts: Map<string, string> = new Map(), ctx: Case['ctx'] = 'purify'): void => {
  add(`timeline/${name}`, b => b.prdTimelineHtml(conv, { pr: { author: 'dev-one' }, now: NOW, d, drafts }), () => <PrdTimeline conv={conv} pr={{ author: 'dev-one' }} now={NOW} d={d} drafts={drafts} />, ctx);
};
const FULL: PrConversation = {
  items: [
    commit(1), commit(2),
    message({ kind: 'review', id: 'PRR_1', state: 'CHANGES_REQUESTED', body: 'See inline', submittedAt: '2026-01-09T12:30:00Z' }),
    { kind: 'event', type: 'closed', actor: 'dev-one', createdAt: '2026-01-09T11:00:00Z' } as unknown as PrMessage,
    commit(3, 'dev-two'),
    message({ id: 'IC_2', author: 'dev-one', association: 'OWNER' }),
  ],
  threads: [thread(), thread({ id: 'PRRT_2', reviewId: 'PRR_9', path: 'src/other.js' })],
  hasNextPage: true,
};
timeline('mixed, more to read', FULL, detail());
timeline('mixed, all read', { ...FULL, hasNextPage: false }, detail());
timeline('empty', {}, detail());
timeline('commits of two authors', { items: [commit(1), commit(2, 'dev-two'), commit(3)] }, detail());
timeline('one commit with checks', { items: [{ ...commit(1), checks: 'SUCCESS' }, { ...commit(2), checks: 'FAILURE' }, { ...commit(3), checks: 'PENDING' }, { ...commit(4), headline: 'A <b>title</b>' }] }, detail());
timeline('review that is only its threads', { items: [message({ kind: 'review', id: 'PRR_1', state: 'COMMENTED', body: '', submittedAt: '2026-01-09T12:30:00Z', author: 'a<b' })], threads: [thread()] }, detail());
timeline('review with threads and a body', { items: [message({ kind: 'review', id: 'PRR_1', state: 'COMMENTED', body: 'text' })], threads: [thread(), thread({ id: 'PRRT_3', reviewId: 'PRR_1', path: 'b.js' })] }, detail());
timeline('review with threads, approved without body', { items: [message({ kind: 'review', id: 'PRR_1', state: 'APPROVED', body: '' })], threads: [thread()] }, detail());
timeline('review without a body and no thread', { items: [message({ kind: 'review', id: 'PRR_1', state: 'COMMENTED', body: '' })], threads: [] }, detail());
timeline('editors and hidden', { items: [message({ id: 'IC_1' }), message({ id: 'IC_2', minimized: 'spam' }), message({ id: 'IC_3', minimized: 'spam' })] }, detail({ editors: new Set(['edit:IC_1']), shownHidden: new Set(['IC_3']) }), new Map([['edit:IC_1', 'draft']]));
timeline('without DOMPurify', { items: [message()] }, detail(), new Map(), 'plain');

const conv = (name: string, c: PrConversation | null, pr: PrListItem = PR, d: State = detail(), drafts: Map<string, string> = new Map(), ctx: Case['ctx'] = 'purify'): void => {
  add(`conversation/${name}`, b => b.prdConversationHtml(c, { pr, now: NOW, d, drafts }), () => <PrdConversation conv={c} pr={pr} now={NOW} d={d} drafts={drafts} />, ctx);
};
conv('not read yet', null);
conv('loading', { loading: true });
conv('loading with data', { loading: true, pr: HEAD, items: [], threads: [] });
conv('error', { error: 'Could <not> read it' });
conv('error with data', { error: 'x', pr: HEAD, items: [], threads: [] });
conv('full', { ...FULL, pr: HEAD }, PR, detail(), new Map([['composer:7', 'draft <comment>']]));
conv('full, all read', { ...FULL, pr: HEAD, hasNextPage: false });
conv('loading more', { ...FULL, pr: HEAD, loadingMore: true });
conv('empty description', { pr: { ...HEAD, body: '' }, items: [], threads: [] });
conv('description being edited', { pr: HEAD, items: [], threads: [] }, PR, detail({ editors: new Set(['edit:description']) }), new Map([['edit:description', 'new text']]));
conv('closed pull request', { pr: { ...HEAD, state: 'CLOSED', can: { ...HEAD.can, reopen: true, close: false } }, items: [], threads: [] }, { ...PR, state: 'OPEN' });
conv('merged pull request', { pr: { ...HEAD, state: 'MERGED' }, items: [{ kind: 'event', type: 'merged', actor: 'dev-one', commit: 'abc1234', to: 'main', createdAt: '2026-01-09T11:00:00Z' } as unknown as PrMessage], threads: [] });
conv('head without a state', { pr: { ...HEAD, state: undefined }, items: [], threads: [] }, { ...PR, state: 'CLOSED' });
conv('behind', { pr: { ...HEAD, mergeStateStatus: 'BEHIND', can: { ...HEAD.can, updateBranch: true } }, items: [], threads: [] });
conv('without DOMPurify', { ...FULL, pr: HEAD, hasNextPage: false }, PR, detail(), new Map(), 'plain');

// --- The test ---

const goldenFile = path.join(GOLDENS, 'conversation.json');

describe.skipIf(!!missing)('Conversation tab: the React components against the legacy builders\' goldens', () => {
  test('every component renders the markup of its legacy builder', () => {
    const file = JSON.parse(fs.readFileSync(goldenFile, 'utf8')) as { cases: Record<string, { html: string[] | string }> };
    const failures: string[] = [];
    for (const c of cases) {
      const stored = file.cases[c.name]?.html;
      expect(stored, `golden for ${c.name}`).toBeDefined();
      const want = golden.normalizeHtml(Array.isArray(stored) ? stored.join('\n') : stored) as string;
      const deps = depsFor(c.ctx ?? 'purify');
      const got = golden.normalizeHtml(renderToStaticMarkup(<PrDepsProvider deps={deps}>{c.react()}</PrDepsProvider>)) as string;
      if (got !== want) failures.push(`${c.name}\n--- legacy\n${want}\n--- react\n${got}`);
    }
    expect(failures.slice(0, 3).join('\n\n'), `${failures.length} of ${cases.length} differ`).toBe('');
  }, 120_000);

  test('the goldens say something: markup of every kind is in them', () => {
    const file = JSON.parse(fs.readFileSync(goldenFile, 'utf8')) as { cases: Record<string, { html: string[] | string }> };
    const all = Object.values(file.cases).map(c => (Array.isArray(c.html) ? c.html.join('\n') : c.html)).join('\n');
    for (const needle of ['pr-tabs', 'pr-msg', 'pr-thread', 'pr-event', 'pr-status', 'pr-composer', 'pr-sidebar', 'pr-editor', 'pr-reaction', 'pr-label', '--label-bg', 'git-diff-line']) {
      expect(all, needle).toContain(needle);
    }
  });
});

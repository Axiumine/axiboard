// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// detail.tsx, the parts that need no tree: the small pure pieces, the state a pull request keeps, and
// how a tab's data is read (prdLoad, prdEnsure, prdAfterChange, prdShape).
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { PR_DETAIL_TAB_KEY, prBaseChoices, prDetailTab, prdAvatarHtml, prdAfterChange, prdCommentType, prdDeps, prdDuration, prdEnsure, prdLabelStyle, prdLoad, prdShape, prdState, prdStopPoll, prFindPr, prTypingIn, setPrDetailTab } from './detail';
import type { DetailState } from './detail';
import { pageHas } from './page-deps';
import { COMMITS_ENTRY, conversationEntry, installSeams, listPr, openDetail, PROJECT_BASE, settle } from '../../../../testing/pull-requests-detail-coverage-kit';
import type { Opened } from '../../../../testing/pull-requests-detail-coverage-kit';
import { partly, unchecked } from '../../../../testing/stand-in';
import type { PrThread } from './conversation';
import type { Check, Commit } from './commits-checks-helpers';
import { fieldsOf } from '../../../common/unknown-values';

let open: Opened | null = null;
afterEach(() => {
  open?.cleanup();
  open = null;
  localStorage.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('small pieces', () => {
  test('an avatar is an image for an https url (with its size appended) and a letter for anything else', () => {
    expect(prdAvatarHtml('dev', 'https://img.example.com/a.png')).toContain('src="https://img.example.com/a.png?s=40" width="20" height="20"');
    expect(prdAvatarHtml('dev', 'https://img.example.com/a.png?v=4', 32)).toContain('src="https://img.example.com/a.png?v=4&amp;s=64" width="32"');
    expect(prdAvatarHtml('dev', 'http://img.example.com/a.png')).toBe('<span class="pr-avatar pr-avatar--none" style="width:20px;height:20px" aria-hidden="true">D</span>');
    expect(prdAvatarHtml(null, null, 10)).toBe('<span class="pr-avatar pr-avatar--none" style="width:10px;height:10px" aria-hidden="true">?</span>');
    expect(prdAvatarHtml('', undefined)).toContain('>?</span>');
  });

  test('a duration is seconds, minutes and seconds, or hours and minutes; nothing when a date is missing or backwards', () => {
    const at = (s: number) => new Date(Date.UTC(2026, 0, 10, 0, 0, s)).toISOString();
    expect(prdDuration(at(0), at(45))).toBe('45s');
    expect(prdDuration(at(0), at(192))).toBe('3m 12s');
    expect(prdDuration(at(0), at(3720))).toBe('1h 2m');
    expect(prdDuration(at(10), at(5))).toBe('');
    expect(prdDuration(null, at(5))).toBe('');
    expect(prdDuration(at(0), undefined)).toBe('');
    expect(prdDuration('not a date', at(5))).toBe('');
  });

  test('a label keeps its hue, lightened a lot when dark and a little when light; a bad colour is grey', () => {
    expect(prdLabelStyle('102030')).toBe('--label-bg:rgba(16,32,48,0.18);--label-border:rgba(16,32,48,0.45);--label-text:rgb(136,144,152)');
    expect(prdLabelStyle('FFFF00')).toBe('--label-bg:rgba(255,255,0,0.18);--label-border:rgba(255,255,0,0.45);--label-text:rgb(255,255,26)');
    expect(prdLabelStyle('zzz')).toBe(prdLabelStyle(null));
    expect(prdLabelStyle(undefined)).toContain('rgba(138,138,160,0.18)');
  });

  test('the comment type tells reviews and review comments from the issue comments', () => {
    expect(prdCommentType({ kind: 'review' })).toBe('review');
    expect(prdCommentType({ kind: 'review-comment' })).toBe('review-comment');
    expect(prdCommentType({ kind: 'comment' })).toBe('issue');
  });

  test('Change base offers the default branch first and never the head or the current base', () => {
    const pr = { head: 'feature', base: 'main' };
    expect(prBaseChoices({ branches: ['main', 'develop', 'feature', 'release'], defaultBranch: 'release' }, pr)).toEqual(['release', 'develop']);
    expect(prBaseChoices({ branches: ['develop', 'release'], defaultBranch: 'main' }, pr)).toEqual(['develop', 'release']);
    expect(prBaseChoices({ branches: ['develop'] }, pr)).toEqual(['develop']);
    expect(prBaseChoices({}, pr)).toEqual([]);
  });

  test('prFindPr looks in the open list and then in the pages, and says null when it is in neither', () => {
    const a = listPr({ number: 1 });
    const b = listPr({ number: 2 });
    expect(prFindPr({ open: { items: [a] }, page: { items: [b] } }, 2)).toBe(b);
    expect(prFindPr({ open: { items: [a] } }, 1)).toBe(a);
    expect(prFindPr({ open: null, page: null }, 1)).toBeNull();
    expect(prFindPr({ open: {}, page: { items: [a] } }, 3)).toBeNull();
  });

  test('stopping the poll clears the timer once and is harmless without one', () => {
    vi.useFakeTimers();
    const fired = vi.fn();
    const d: Pick<DetailState, 'pollTimer'> = { pollTimer: unchecked<DetailState['pollTimer']>(setTimeout(fired, 100)) };
    prdStopPoll(d);
    expect(d.pollTimer).toBeNull();
    prdStopPoll(d);
    vi.advanceTimersByTime(200);
    expect(fired).not.toHaveBeenCalled();
    vi.useRealTimers();
  });
});

describe('typing in a field', () => {
  const field = (tag: string, type?: string): { host: HTMLElement; control: HTMLElement } => {
    const host = document.createElement('div');
    const control = host.appendChild(document.createElement(tag));
    if (type) control.setAttribute('type', type);
    document.body.appendChild(host);
    return { host, control };
  };
  afterEach(() => {
    document.body.innerHTML = '';
  });

  test('is true while a textarea or a text input inside has the focus, false for anything else', () => {
    const textarea = field('textarea');
    textarea.control.focus();
    expect(prTypingIn(textarea.host)).toBe(true);
    const search = field('input', 'search');
    search.control.focus();
    expect(prTypingIn(search.host)).toBe(true);
    const box = field('input', 'checkbox');
    box.control.focus();
    expect(prTypingIn(box.host)).toBe(false);
    const button = field('button');
    button.control.focus();
    expect(prTypingIn(button.host)).toBe(false);
    expect(prTypingIn(textarea.host)).toBe(false);
  });

  test('is false with no element, and without a document', () => {
    expect(prTypingIn(null)).toBe(false);
    expect(prTypingIn(undefined)).toBe(false);
    vi.stubGlobal('document', undefined);
    try {
      expect(prTypingIn(partly<Element>({}))).toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  test('an input whose type is empty counts as a text field', () => {
    const fake = partly<HTMLInputElement>({ tagName: 'INPUT', type: '' });
    vi.spyOn(document, 'activeElement', 'get').mockReturnValue(fake);
    expect(prTypingIn(partly<Element>({ contains: () => true }))).toBe(true);
    vi.spyOn(document, 'activeElement', 'get').mockReturnValue(null);
    expect(prTypingIn(partly<Element>({ contains: () => true }))).toBe(false);
  });
});

describe('what a pull request keeps', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  test('the tab shown is the saved one when it is one of the four, else Conversation', () => {
    expect(prDetailTab()).toBe('conversation');
    setPrDetailTab('checks');
    expect(localStorage.getItem(PR_DETAIL_TAB_KEY)).toBe('checks');
    expect(prDetailTab()).toBe('checks');
    localStorage.setItem(PR_DETAIL_TAB_KEY, 'nonsense');
    expect(prDetailTab()).toBe('conversation');
  });

  test('a storage that refuses is not an error', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('no storage');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('no storage');
    });
    expect(prDetailTab()).toBe('conversation');
    expect(() => setPrDetailTab('files')).not.toThrow();
  });

  test('prdState makes the maps of a repository when it has none, and gives the same state again', () => {
    localStorage.setItem(PR_DETAIL_TAB_KEY, 'commits');
    const data: { detail?: Map<number, DetailState>; drafts?: Map<string, string> } = {};
    const d = prdState(data, { number: 4 });
    expect(data.detail).toBeInstanceOf(Map);
    expect(data.drafts).toBeInstanceOf(Map);
    expect(d).toMatchObject({ tab: 'commits', conversation: null, pending: false, paint: 0 });
    expect(prdState(data, { number: 4 })).toBe(d);
    expect(prdState(data, { number: 5 })).not.toBe(d);
  });

  test('prdDeps hands the components the icons, the safe html, the relative time, and the diff lines when the page has them', () => {
    const seams = installSeams(PROJECT_BASE);
    try {
      const deps = prdDeps();
      expect(typeof deps.icons.gear?.(12)).toBe('string');
      expect(deps.relative('2026-01-10T00:00:00Z', new Date('2026-01-10T00:03:00Z'))).toBe('3 minutes ago');
      expect(deps.safeHtml('<p>ok</p><script>x()</script>', '')).not.toContain('<script');
      expect(typeof deps.diffLinesHtml).toBe('function');
      pageHas.gitDiffLines = false;
      expect(prdDeps().diffLinesHtml).toBeUndefined();
    } finally {
      seams.restore();
    }
  });
});

describe('prdShape', () => {
  test('conversation: the head, the timeline and its cursor, with empty defaults', () => {
    const head = { id: 'PR_7' };
    expect(prdShape('conversation', { ok: true, pr: head, timeline: { items: [{ kind: 'comment' }], hasNextPage: true, endCursor: 'c1' }, threads: [partly<PrThread>({ id: 't' })] })).toEqual({
      pr: head,
      items: [{ kind: 'comment' }],
      threads: [{ id: 't' }],
      hasNextPage: true,
      endCursor: 'c1',
    });
    expect(prdShape('conversation', { ok: true })).toEqual({ pr: undefined, items: [], threads: [], hasNextPage: false, endCursor: null });
    expect(prdShape('conversation', { ok: true, timeline: {} })).toMatchObject({ items: [], hasNextPage: false, endCursor: null });
  });

  test('commits, checks and viewed keep what was read and default to empty', () => {
    expect(prdShape('commits', { ok: true, commits: [partly<Commit>({ oid: 'x' })], totalCount: 3, truncated: true })).toEqual({ list: [{ oid: 'x' }], totalCount: 3, truncated: true });
    expect(prdShape('commits', { ok: true })).toEqual({ list: [], totalCount: 0, truncated: false });
    expect(prdShape('checks', { ok: true, checks: [partly<Check>({ id: 1 })], summary: { pass: 1 }, rollup: 'SUCCESS', headOid: 'abc' })).toEqual({
      list: [{ id: 1 }],
      summary: { pass: 1 },
      rollup: 'SUCCESS',
      headOid: 'abc',
    });
    expect(prdShape('checks', { ok: true })).toEqual({ list: [], summary: {}, rollup: null, headOid: '' });
    expect(prdShape('viewed', { ok: true, viewed: { 'a.js': 'VIEWED' } })).toEqual({ map: { 'a.js': 'VIEWED' } });
    expect(prdShape('viewed', { ok: true })).toEqual({ map: {} });
  });
});

describe('prdLoad', () => {
  const commitsAnswer = { ok: true, commits: COMMITS_ENTRY.list, totalCount: 2, truncated: false };

  test('reads a tab with the pull request number and keeps what came, stamped', async () => {
    open = openDetail({ render: false, commits: null, api: { getPullRequestCommits: commitsAnswer } });
    const pending = prdLoad(open.ctx, 'commits');
    expect(open.d.commits).toMatchObject({ loading: true });
    await pending;
    expect(open.api.getPullRequestCommits).toHaveBeenCalledWith(open.project.id, '/work/demo-repo', { number: 7 });
    expect(open.d.commits).toMatchObject({ list: COMMITS_ENTRY.list, totalCount: 2 });
    expect(open.d.commits?.loadedAt).toBeGreaterThan(0);
  });

  test('the remote the repository was asked with goes along', async () => {
    open = openDetail({
      render: false,
      commits: null,
      api: { getPullRequestChecks: { ok: true } },
      state: (_s, data) => {
        data.remote = 'upstream';
      },
    });
    await prdLoad(open.ctx, 'checks');
    expect(open.api.getPullRequestChecks).toHaveBeenCalledWith(open.project.id, '/work/demo-repo', { remote: 'upstream', number: 7 });
  });

  test('a second read while one is loading is not asked', async () => {
    open = openDetail({ render: false, commits: null, api: { getPullRequestCommits: commitsAnswer } });
    await Promise.all([prdLoad(open.ctx, 'commits'), prdLoad(open.ctx, 'commits')]);
    expect(open.api.getPullRequestCommits).toHaveBeenCalledTimes(1);
  });

  test("a failure with nothing on screen is the tab's error, with the answer's words or the default", async () => {
    open = openDetail({ render: false, commits: null, checks: null, api: { getPullRequestCommits: { ok: false, error: 'HTTP 502' }, getPullRequestChecks: { ok: false } } });
    await prdLoad(open.ctx, 'commits');
    expect(open.d.commits).toMatchObject({ error: 'HTTP 502' });
    await prdLoad(open.ctx, 'checks');
    expect(open.d.checks).toMatchObject({ error: 'GitHub could not be read.' });
  });

  test('a quiet read keeps what is shown, and a failure of it goes to the notice instead', async () => {
    open = openDetail({ render: false, commits: { ...COMMITS_ENTRY, loadedAt: 1 }, api: { getPullRequestCommits: { ok: false, error: 'rate limited' } } });
    const pending = prdLoad(open.ctx, 'commits', { quiet: true });
    expect(open.d.commits).toMatchObject({ loading: true, list: COMMITS_ENTRY.list });
    await pending;
    expect(open.d.commits).toMatchObject({ loading: false, list: COMMITS_ENTRY.list });
    expect(open.state.notice).toEqual({ kind: 'error', text: 'rate limited' });
    open.api.getPullRequestCommits.mockResolvedValueOnce({ ok: false });
    await prdLoad(open.ctx, 'commits', { quiet: true });
    expect(open.state.notice).toEqual({ kind: 'error', text: 'GitHub could not be read.' });
  });

  test('a quiet read after an error reads it as a first one', async () => {
    open = openDetail({ render: false, commits: { error: 'old' }, api: { getPullRequestCommits: commitsAnswer } });
    const pending = prdLoad(open.ctx, 'commits', { quiet: true });
    expect(open.d.commits).toEqual({ loading: true });
    await pending;
    expect(open.d.commits).toMatchObject({ totalCount: 2 });
  });

  test('an answer that arrives after the tab was replaced, or the repository read again, is dropped', async () => {
    open = openDetail({ render: false, commits: null, api: { getPullRequestCommits: commitsAnswer } });
    const first = prdLoad(open.ctx, 'commits');
    const replaced = { list: [], totalCount: 0 };
    fieldsOf(open.d).commits = replaced;
    await first;
    expect(open.d.commits).toBe(replaced);
    const second = prdLoad(open.ctx, 'commits');
    const loading = open.d.commits;
    open.state.repos.set('/work/demo-repo', { ...open.data });
    await second;
    expect(open.d.commits).toBe(loading);
  });
});

describe('prdEnsure and prdAfterChange', () => {
  test('a tab never read is read; one read less than a minute ago is left alone; an older one is read again quietly', async () => {
    open = openDetail({ render: false, commits: null, api: { getPullRequestCommits: { ok: true, commits: [] } } });
    prdEnsure(open.ctx, 'commits');
    await settle();
    expect(open.api.getPullRequestCommits).toHaveBeenCalledTimes(1);
    prdEnsure(open.ctx, 'commits');
    await settle();
    expect(open.api.getPullRequestCommits).toHaveBeenCalledTimes(1);
    unchecked<{ loadedAt: number }>(open.d.commits).loadedAt = Date.now() - 61_000;
    prdEnsure(open.ctx, 'commits');
    expect(open.d.commits).toMatchObject({ loading: true, list: [] });
    prdEnsure(open.ctx, 'commits');
    await settle();
    expect(open.api.getPullRequestCommits).toHaveBeenCalledTimes(2);
  });

  test('after a change: the notice, the tabs that are read, and the list unless told not to', async () => {
    open = openDetail({ render: false, commits: null, conversation: conversationEntry(), api: { getPullRequestConversation: { ok: true, pr: { id: 'PR_7' } } } });
    prdAfterChange(open.ctx, { tabs: ['conversation', 'commits'], notice: 'Merged.' });
    expect(open.state.notice).toEqual({ kind: 'ok', text: 'Merged.' });
    await settle();
    expect(open.api.getPullRequestConversation).toHaveBeenCalledTimes(1);
    expect(open.api.getPullRequestCommits).not.toHaveBeenCalled();
    expect(open.api.getPullRequests).toHaveBeenCalledTimes(1);
    open.state.notice = null;
    prdAfterChange(open.ctx, { tabs: [], list: false });
    prdAfterChange(open.ctx);
    await settle();
    expect(open.state.notice).toBeNull();
    expect(open.api.getPullRequests).toHaveBeenCalledTimes(2);
    expect(open.api.getPullRequestConversation).toHaveBeenCalledTimes(2);
  });
});

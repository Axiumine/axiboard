// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// <PrDetail>, the last cases: the tree drawn as text (a server render reads the paint counter once), a reaction menu for a message
// that has no reactions yet, a commit open before its files were asked for, and Quote reply on a conversation with no threads.
import { renderToString } from 'react-dom/server';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { PrDetail, prdMessageMenuItems } from './detail';
import { COMMITS_ENTRY, REPO, all, comment, conversationEntry, listPr, openDetail } from '../../../../testing/pull-requests-detail-coverage-kit';
import type { Opened } from '../../../../testing/pull-requests-detail-coverage-kit';
import { unchecked } from '../../../../testing/stand-in';
import { callsOf } from '../../../../testing/must';

vi.mock('../agent-profiles/save-as-trial', () => ({ SaveAsTrialButton: ({ request }: { request: unknown }) => <output data-trial="">{JSON.stringify(request)}</output> }));

let open: Opened | null = null;
afterEach(() => {
  open?.cleanup();
  open = null;
  document.body.innerHTML = '';
  localStorage.clear();
  vi.restoreAllMocks();
});

describe('<PrDetail> drawn as text', () => {
  test('a server render shows the tab the state is on', () => {
    open = openDetail({ render: false });
    const html = renderToString(<PrDetail project={open.project} state={open.state} repoPath={REPO} pr={open.pr} />);
    expect(html).toContain('pr-conv');
  });
});

describe('a reaction menu', () => {
  test('a message with no reactions yet offers all eight and says none is yours', () => {
    open = openDetail({ conversation: conversationEntry({ items: [comment({ reactions: undefined })] }) });
    const button = all('[data-act="react-add"]').at(0);
    expect(button).toBeDefined();
    button?.click();
    const items = unchecked<Array<{ hint: string }>>(callsOf(open.seams.showContextMenu).at(0)?.at(0));
    expect(items).toHaveLength(8);
    expect(items.every((item) => item.hint === '')).toBe(true);
  });
});

describe('a commit open before its files were asked for', () => {
  test('its files show as being read', () => {
    open = openDetail({ tab: 'commits', commits: COMMITS_ENTRY, render: false });
    open.d.openCommits.add(COMMITS_ENTRY.list[0]?.oid ?? '');
    open.rerender();
    expect(open.detail.textContent).toContain('Reading the changed files');
  });
});

describe('Quote reply on a review comment of a conversation with no threads', () => {
  test('it goes to the composer', () => {
    open = openDetail({ render: false, conversation: conversationEntry({ threads: undefined }) });
    const items = prdMessageMenuItems(open.ctx, comment({ kind: 'review-comment', id: 'PRRC_9', body: 'rename' }));
    unchecked<{ onClick: () => void }>(items.find((item) => item.label === 'Quote reply')).onClick();
    expect(open.data.drafts.get('composer:7')).toBe('> rename\n\n');
  });
});

describe('a pull request closed without a merge', () => {
  const trial = (extra: Record<string, unknown>): unknown => {
    open?.cleanup();
    open = openDetail({ pr: listPr(extra) });
    const shown = open.detail.querySelector('[data-trial]');
    return shown ? JSON.parse(shown.textContent) : null;
  };

  test('offers its work as a trial, above the conversation', () => {
    const request = trial({ state: 'CLOSED', headOid: 'abc123' });
    expect(request).toEqual({ projectId: open?.project.id, folder: REPO, head: 'abc123', base: 'main', title: 'Add widgets' });
    expect(open?.detail.querySelector('.pr-conv')).not.toBeNull();
    expect(trial({ state: 'CLOSED', headOid: undefined, base: undefined, title: undefined })).toMatchObject({ head: '', base: '', title: '#7' });
  });

  test('one that is open or merged offers none', () => {
    expect(trial({ state: 'OPEN' })).toBeNull();
    expect(trial({ state: 'MERGED' })).toBeNull();
  });
});

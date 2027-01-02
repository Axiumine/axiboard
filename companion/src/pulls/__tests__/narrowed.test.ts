// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, it } from '@jest/globals';

import { prParseSearch, type PrTexts } from '@axiboard/shared/pulls-search';
import { candidatesOf, narrow, promptCopied, promptOf, promptTitle, searchLine } from '../narrowed';
import { pullRequest, repository } from '../testing';
import { NO_TEXTS, type PullTexts } from '../texts';

const numbers = (list: readonly { number: number }[]) => list.map((pr) => pr.number);
const texts = (more: Partial<PullTexts>): PullTexts => ({ ...NO_TEXTS, ...more });
const words = (number: number, body: string): [number, PrTexts] => [number, { number, updatedAt: '2026-03-20T10:00:00Z', body, comments: [], files: [] }];
const progress = { total: 3, read: 3, unread: 0, failed: 0, error: '' };

describe('the pull requests a search looks through', () => {
  it('are those of the states and of the people chosen, each once', () => {
    const side = {
      key: '/code/widgets',
      open: [pullRequest(1), pullRequest(2, { author: 'bob' }), pullRequest(3, { isDraft: true })],
      pages: [pullRequest(1, { state: 'MERGED' }), pullRequest(4, { state: 'MERGED' }), pullRequest(5, { state: 'CLOSED' })],
      hasMore: true,
    };
    const all = candidatesOf(side, { filter: ['open', 'merged'], people: [] });
    expect([numbers(all.open), numbers(all.pages), all.hasMore]).toEqual([[1, 2], [4], true]);
    const hers = candidatesOf(side, { filter: ['open', 'draft'], people: ['bob'] });
    expect([numbers(hers.open), numbers(hers.pages)]).toEqual([[2], []]);
  });
});

describe('a search of the pull requests', () => {
  it('leaves those that have every word, and says where and how far it has read', () => {
    const sides = [
      { key: '/a', open: [pullRequest(1, { title: 'Login page' }), pullRequest(2)], pages: [pullRequest(3, { state: 'MERGED' })], hasMore: false },
      { key: '/b', open: [pullRequest(1)], pages: [], hasMore: false },
      { key: '/c', open: [pullRequest(9)], pages: [], hasMore: false },
    ];
    const known: Record<string, PullTexts> = { '/a': texts({ map: new Map([words(2, 'About the login'), words(3, 'Nothing')]) }), '/b': texts({ failed: new Set([1]), error: 'GitHub is busy.' }) };
    const found = narrow(sides, prParseSearch('login'), (folder) => known[folder]);
    expect(found.sides.map((side) => [side.key, numbers(side.open), numbers(side.pages)])).toEqual([
      ['/a', [1, 2], []],
      ['/b', [], []],
      ['/c', [], []],
    ]);
    expect(found.where.get('/a#2')).toMatchObject({ title: false, body: true });
    expect(found.where.has('/b#1')).toBe(false);
    // #1 of /a and #9 of /c are still to be read.
    expect(found.progress).toEqual({ total: 5, read: 2, unread: 2, failed: 1, error: 'GitHub is busy.' });
  });

  it('says nothing of a failure without a reason', () => {
    const side = { key: '/a', open: [pullRequest(1)], pages: [], hasMore: false };
    expect(narrow([side], prParseSearch('x'), () => texts({ failed: new Set([1]) })).progress.error).toBe('');
  });

  it('has one line: a failure, how far it has read, or how many match', () => {
    expect(searchLine({ ...progress, failed: 1, error: 'GitHub is busy.' }, 2)).toEqual({ text: '1 pull request could not be searched: GitHub is busy.', state: 'failed' });
    expect(searchLine({ ...progress, read: 1, unread: 2 }, 0)).toEqual({ text: 'Searching descriptions, comments and files: 1 of 3 read', state: 'reading' });
    expect(searchLine(progress, 2)).toEqual({ text: '2 of 3 pull requests match', state: 'done' });
  });
});

describe('the prompt about the pull requests shown', () => {
  it('names each repository with its own pull requests', () => {
    const rows = [
      { key: '/a', pr: pullRequest(1) },
      { key: '/b', pr: pullRequest(7) },
      { key: '/a', pr: pullRequest(2) },
    ];
    const text = promptOf('numbers', rows, (folder) => (folder === '/a' ? repository() : undefined));
    expect(text).toContain('these 2 pull requests in acme/widgets on GitHub: #1, #2.');
    expect(text).toContain('this pull request on GitHub: #7.');
    expect(promptOf('titles', rows.slice(0, 1), () => repository())).toContain('- #1 Change 1');
    expect(promptOf('titles', [], () => repository())).toBe('');
  });

  it('says what was copied and what it is about', () => {
    expect(promptCopied('numbers', 1)).toBe('Copied a prompt with the numbers of 1 pull request.');
    expect(promptCopied('titles', 3)).toBe('Copied a prompt with the numbers and titles of 3 pull requests.');
    expect([promptTitle(0), promptTitle(2)]).toEqual(['No pull requests shown', '2 pull requests shown']);
  });
});

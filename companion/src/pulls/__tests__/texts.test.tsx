// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act } from 'react';
import { afterEach, beforeEach, expect, it, jest } from '@jest/globals';

import { asked, desktop, hook, newDesktop, settle, unmountAll } from '@/agents/testing/desktop';
import { pullRequest } from '../testing';
import { NO_TEXTS, retryTexts, textsKey, useSearchTexts, type Candidates } from '../texts';

jest.mock('@/store/connection', () => {
  const changes = new Set<() => void>();
  return {
    ...jest.requireActual<typeof import('@/agents/testing/desktop')>('@/agents/testing/desktop').connection,
    onComputerChange: (listener: () => void) => changes.add(listener),
    changes,
  };
});
const { changes } = jest.requireMock<{ changes: Set<() => void> }>('@/store/connection');

const METHOD = 'get-pull-request-texts';
const REPO = { folder: '/code/widgets', remote: 'origin' };
const KEY = textsKey('p', REPO);
const many = (count: number) => Array.from({ length: count }, (_, at) => pullRequest(at + 1));
const textOf = (number: number, updatedAt = '2026-03-20T10:00:00Z') => ({ number, updatedAt, body: `Text ${number}`, comments: [], files: [], truncated: false });
const give = (items: (numbers: number[]) => object) => (desktop.answers[METHOD] = ([, , opts]) => items(opts.numbers));
const another = () =>
  act(async () => {
    for (const listener of changes) listener();
  });

beforeEach(() => {
  newDesktop();
  give((numbers) => ({ ok: true, items: numbers.map((number) => textOf(number)) }));
});
afterEach(async () => {
  await unmountAll();
  await another();
});

const search = (repos: Candidates[], searching = true) => hook(() => useSearchTexts('p', repos, searching));

it('reads the texts twenty at a time, and asks for none twice', async () => {
  const repos = [{ ...REPO, candidates: many(45) }];
  const texts = await search(repos);
  await settle();
  expect(asked(METHOD).map(([, , opts]) => (opts as { numbers: number[] }).numbers.length)).toEqual([20, 20, 5]);
  expect(asked(METHOD)[0]).toEqual(['p', '/code/widgets', { remote: 'origin', numbers: many(20).map((pr) => pr.number) }]);
  expect(texts.current[KEY]?.map.size).toBe(45);
  expect(texts.current[KEY]).toMatchObject({ running: 0, error: null });
  await texts.again();
  expect(asked(METHOD)).toHaveLength(3);
});

it('reads nothing without a search, and names no remote when none was chosen', async () => {
  await search([{ folder: '/code/widgets', remote: undefined, candidates: many(1) }], false);
  expect(asked(METHOD)).toEqual([]);
  await search([{ folder: '/code/widgets', remote: undefined, candidates: many(1) }]);
  expect(asked(METHOD)).toEqual([['p', '/code/widgets', { numbers: [1] }]]);
});

it('reads again one that GitHub has changed since', async () => {
  await search([{ ...REPO, candidates: [pullRequest(1)] }]);
  give((numbers) => ({ ok: true, items: numbers.map((number) => textOf(number, '2026-03-25T10:00:00Z')) }));
  await search([{ ...REPO, candidates: [pullRequest(1, { updatedAt: '2026-03-24T10:00:00Z' })] }]);
  expect(asked(METHOD)).toHaveLength(2);
});

it('does not ask again for what GitHub did not give, until a retry', async () => {
  give(() => ({ error: 'GitHub is busy.' }));
  const texts = await search([{ ...REPO, candidates: many(2) }]);
  expect(asked(METHOD)).toHaveLength(1);
  expect(texts.current[KEY]).toMatchObject({ failed: new Set([1, 2]), error: 'GitHub is busy.' });
  give(() => ({ ok: true, items: [textOf(1)] }));
  await act(async () => {
    retryTexts('p', [REPO]);
  });
  await settle();
  expect(asked(METHOD)).toHaveLength(2);
  expect(texts.current[KEY]).toMatchObject({ failed: new Set([2]), error: 'GitHub did not give them.' });
  give(() => ({ error: '' }));
  await act(async () => {
    retryTexts('p', [REPO]);
  });
  await settle();
  expect(texts.current[KEY]?.error).toBe('GitHub could not be read.');
});

it('forgets the texts of another computer, and an answer of it that comes late', async () => {
  let answer: (value: object) => void = () => {};
  desktop.answers[METHOD] = () => new Promise((resolve) => (answer = resolve));
  const repos = [{ ...REPO, candidates: many(1) }];
  const texts = await search(repos);
  expect(texts.current[KEY]?.pending).toEqual(new Set([1]));
  const late = answer;
  await another();
  await act(async () => {
    late({ ok: true, items: [textOf(1)] });
  });
  await settle();
  expect(texts.current[KEY]?.map).toEqual(NO_TEXTS.map);
});

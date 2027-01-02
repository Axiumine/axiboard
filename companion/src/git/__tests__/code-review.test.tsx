// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Code Review of a commit on a phone: kept in the repository's settings on the computer, with those of other devices.
import { act } from 'react';
import { afterEach, beforeEach, expect, it, jest } from '@jest/globals';

import { asked, desktop, hook, newDesktop, settle, unmountAll } from '@/agents/testing/desktop';
import { alerts } from '@/agents/testing/knowledge-actions';
import type { RepoConfig } from '@axiboard/shared/git-graph-options';
import { useCodeReview, type CodeReview } from '../useCodeReview';

jest.mock('@/store/connection', () => jest.requireActual<typeof import('@/agents/testing/desktop')>('@/agents/testing/desktop').connection);

let config: RepoConfig;
let questions: ReturnType<typeof alerts>;

beforeEach(() => {
  newDesktop();
  for (const method of ['get-git-graph-repo-config', 'set-git-graph-repo-config']) desktop.methods.add(method);
  config = {};
  questions = alerts();
  desktop.answers['get-git-graph-repo-config'] = () => ({ ok: true, config });
  desktop.answers['set-git-graph-repo-config'] = ([, , patch]) => {
    config = { ...config, ...patch };
    return { ok: true };
  };
});
afterEach(async () => {
  await unmountAll();
  jest.restoreAllMocks();
});

const open = (of: string | null = 'c1', project = 'p') => hook(() => useCodeReview(project, '/work/shop', of));
const doing = async (work: () => unknown) => {
  await act(async () => {
    await work();
  });
  await settle();
};
const reviewed = (review: CodeReview | null) => review?.reviewed && [...review.reviewed];

it('starts, marks what is read and ends, beside the reviews there are', async () => {
  const other = { reviewedPaths: ['z'], startedAt: 1 };
  const review = await open();
  expect(reviewed(review.current)).toBeNull();
  // Opened outside a review, a file is not marked.
  await doing(() => review.current!.seen('a'));
  expect(asked('set-git-graph-repo-config')).toEqual([]);
  // Another device began one meanwhile.
  config = { codeReview: { 'a..b': other } };
  await doing(() => review.current!.start());
  expect(config.codeReview).toEqual({ 'a..b': other, c1: { reviewedPaths: [], startedAt: expect.any(Number) } });
  expect(reviewed(review.current)).toEqual([]);
  // Two at once: the second starts from the first.
  await doing(() => {
    review.current!.seen('a');
    void review.current!.mark('b', true);
  });
  expect(reviewed(review.current)).toEqual(['a', 'b']);
  await doing(() => review.current!.mark('a', false));
  const times = asked('set-git-graph-repo-config').length;
  await doing(() => review.current!.seen('b'));
  expect(asked('set-git-graph-repo-config')).toHaveLength(times);
  expect(config.codeReview!['c1']).toMatchObject({ reviewedPaths: ['b'], startedAt: expect.any(Number) });
  await doing(() => review.current!.end());
  expect([config.codeReview, reviewed(review.current)]).toEqual([{ 'a..b': other }, null]);
});

it('goes on from one begun elsewhere, and from nothing read', async () => {
  config = { codeReview: { c1: { reviewedPaths: ['a'] }, c2: {} } };
  const review = await open();
  expect(reviewed(review.current)).toEqual(['a']);
  await doing(() => review.current!.start());
  expect(reviewed(review.current)).toEqual(['a']);
  const empty = await open('c2');
  expect(reviewed(empty.current)).toEqual([]);
  await doing(() => empty.current!.mark('x', true));
  expect(reviewed(empty.current)).toEqual(['x']);
});

it('says why it was not kept, and shows again what is', async () => {
  const review = await open();
  desktop.answers['set-git-graph-repo-config'] = () => ({ error: 'read-only' });
  await doing(() => review.current!.start());
  expect(questions.last()).toMatchObject({ title: 'Code Review', message: 'read-only' });
  expect(reviewed(review.current)).toBeNull();
  desktop.answers['get-git-graph-repo-config'] = () => ({ error: 'gone' });
  await doing(() => review.current!.start());
  expect(questions.asked).toHaveLength(2);
});

it('is not offered with nothing open, for Mercurial, on an older computer, or before the settings are read', async () => {
  expect((await open(null)).current).toBeNull();
  expect((await open('c1', 'hg:p')).current).toBeNull();
  desktop.methods.delete('set-git-graph-repo-config');
  expect((await open()).current).toBeNull();
  desktop.methods.add('set-git-graph-repo-config');
  desktop.methods.delete('get-git-graph-repo-config');
  expect((await hook(() => useCodeReview('p', '/other', 'c1'))).current).toBeNull();
});

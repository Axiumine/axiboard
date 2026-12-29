// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The list of pull requests (pulls-list.tsx): the rows, the filter, more of the closed ones and the keys.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { PullList } from '../../../src/views/github/pulls-list';
import { harness, REF, type Harnessed } from '../../support/forges';
import type { Rendered } from '../../support/render-view';
import { aPull, aRepo, mount } from './pull-fixtures';

const DONE = '\u0000done';

interface Shown {
  readonly screen: Rendered;
  readonly opened: number[];
  readonly news: number[];
}

async function show(t: TestContext, h: Harnessed): Promise<Shown> {
  const repo = { ref: REF, folders: [REF.folder], offerRemotes: () => undefined };
  const opened: number[] = [];
  const news: number[] = [];
  const screen = await mount(t, <PullList repo={repo} focused onOpen={(pr) => opened.push(pr.number)} onNew={() => news.push(1)} />, h);
  return { screen, opened, news };
}

const OPEN = {
  ok: true,
  repo: aRepo(),
  items: [aPull({ number: 1, createdAt: '2026-01-03T00:00:00Z' }), aPull({ number: 2, title: 'Half done', isDraft: true })],
};

const PAGE = {
  ok: true,
  items: [aPull({ number: 3, state: 'CLOSED', createdAt: '2025-01-02T00:00:00Z' }), aPull({ number: 4, state: 'MERGED', createdAt: '2025-01-01T00:00:00Z' })],
  hasNextPage: true,
  endCursor: 'c1',
};

test('the open ones and the drafts show at first, and the keys act on the selected one', async (t) => {
  const h = harness({ 'get-pull-requests': OPEN }, [null]);
  const { screen, opened, news } = await show(t, h);
  const frame = await screen.frame();
  assert.match(frame, /o\/r · 1 open, 1 draft · Show: Open, Draft/);
  assert.match(frame, /#1 Add a thing/);
  assert.match(frame, /feature → main/);
  assert.match(frame, /· Draft/);

  await screen.press('down', '.');
  assert.equal(h.asked[0]?.title, 'Pull request #2');
  await screen.press('return', 'n', 'r');
  assert.deepEqual(opened, [2]);
  assert.equal(news.length, 1);
  assert.equal(h.link.callsOf('get-pull-requests').length, 2);
});

test('the filter asks for closed and merged pages, and m loads more', async (t) => {
  const h = harness({ 'get-pull-requests': OPEN, 'get-pull-requests-page': PAGE }, ['closed', 'merged', DONE, null, 'open', 'draft', 'closed', 'merged', DONE]);
  const { screen } = await show(t, h);
  await screen.press('f');
  let frame = await screen.frame();
  assert.match(frame, /Show: All · m loads more/);
  assert.match(frame, /#3 /);
  assert.match(frame, /#4 /);
  assert.equal(h.link.callsOf('get-pull-requests-page').length, 1);

  await screen.press('m');
  assert.equal(h.link.callsOf('get-pull-requests-page').length, 3);

  // Left, and then with nothing chosen: the last choice stays.
  await screen.press('f', 'f');
  frame = await screen.frame();
  assert.match(frame, /Show: All/);
});

test('while the pages are read it says so, and a failed page is shown', async (t) => {
  const pending = (): Promise<unknown> => new Promise(() => undefined);
  const h = harness({ 'get-pull-requests': OPEN, 'get-pull-requests-page': pending }, ['open', 'draft', 'closed', DONE]);
  const { screen } = await show(t, h);
  await screen.press('f');
  assert.match(await screen.frame(), /Reading pull requests…/);

  h.link.answer('get-pull-requests-page', { ok: false, error: 'paged boom' });
  await screen.press('r');
  const frame = await screen.frame();
  assert.match(frame, /Error: paged boom/);
  assert.match(frame, /No closed pull requests/);
});

test('an empty list has no actions', async (t) => {
  const h = harness({ 'get-pull-requests': { ok: true, repo: aRepo() } });
  const { screen } = await show(t, h);
  assert.match(await screen.frame(), /No open or draft pull requests/);
  await screen.press('.');
  assert.equal(h.asked.length, 0);
  assert.ok(!screen.hints().some((hint) => hint.label === 'actions'));
});

test('a first read that fails is read again with r', async (t) => {
  const h = harness({ 'get-pull-requests': { ok: false, error: 'gone' } });
  const { screen } = await show(t, h);
  assert.match(await screen.frame(), /Error: gone/);
  h.link.answer('get-pull-requests', OPEN);
  await screen.press('r');
  assert.match(await screen.frame(), /#1 Add a thing/);
});

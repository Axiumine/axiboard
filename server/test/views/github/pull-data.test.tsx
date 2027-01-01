// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the pull request views read and send (pulls-data.ts).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ReactNode } from 'react';
import type { RepoRef } from '@axiboard/shared/issues-model';
import type { OpenListing, PageState } from '@axiboard/shared/remote/dto-review';
import type { Loaded } from '../../../src/ui/hooks';
import { editPull, runPullAction, useOpenPulls } from '../../../src/views/github/pulls-data';
import { useOpenLists, usePagedLists, type OpenList, type PagedLists } from '../../../src/views/github/pulls-read';
import { harness, REF } from '../../support/forges';
import { aPull, mount } from './pull-fixtures';

function OpenProbe({ repo, seen }: Readonly<{ repo: RepoRef; seen: (value: Loaded<OpenListing>) => void }>): ReactNode {
  seen(useOpenPulls(repo));
  return <text>probe</text>;
}

function PagedProbe({ repos, states, seen }: Readonly<{ repos: RepoRef[]; states: PageState[]; seen: (value: PagedLists) => void }>): ReactNode {
  seen(usePagedLists(repos, states, 10));
  return <text>probe</text>;
}

function ListsProbe({ seen }: Readonly<{ seen: (value: Loaded<OpenList[]>) => void }>): ReactNode {
  seen(useOpenLists([REF]));
  return <text>probe</text>;
}

const closed = (number: number) => aPull({ number, state: 'CLOSED' });

test('the open ones are read, and again when the chosen remote changes', async (t) => {
  const h = harness({ 'get-pull-requests': { ok: true, items: [] } });
  const seen: Loaded<OpenListing>[] = [];
  const screen = await mount(t, <OpenProbe repo={REF} seen={(value) => seen.push(value)} />, h);
  assert.deepEqual(seen.at(-1)?.data, { ok: true, items: [] });
  assert.deepEqual(h.link.callsOf('get-pull-requests'), [['p1', '/work/repo', {}]]);
  await screen.run(() => h.link.emit('chosen-remote-changed'));
  assert.equal(h.link.callsOf('get-pull-requests').length, 2);
});

test('a chosen remote is sent, and a failed read is said', async (t) => {
  const h = harness({ 'get-pull-requests': { ok: false } });
  const seen: Loaded<OpenListing>[] = [];
  await mount(t, <OpenProbe repo={{ ...REF, remote: 'up' }} seen={(value) => seen.push(value)} />, h);
  assert.deepEqual(h.link.callsOf('get-pull-requests')[0]?.[2], { remote: 'up' });
  assert.equal(seen.at(-1)?.error, 'The pull requests could not be read');
});

test('pages follow the cursor, only the next one each time, until there is none', async (t) => {
  const first = { ok: true, items: [aPull({ number: 2, state: 'CLOSED' })], hasNextPage: true, endCursor: 'c1' };
  const last = { ok: true, hasNextPage: true };
  const answers = [first, last, first];
  const h = harness({ 'get-pull-requests-page': () => answers.shift() });
  const seen: PagedLists[] = [];
  const screen = await mount(t, <PagedProbe repos={[{ ...REF, remote: 'up' }]} states={['CLOSED']} seen={(value) => seen.push(value)} />, h);
  assert.equal(seen.at(-1)?.data?.[0]?.items.length, 1);
  assert.equal(seen.at(-1)?.data?.[0]?.hasMore, true);
  await screen.run(() => seen.at(-1)?.more(['/work/repo']));
  assert.equal(seen.at(-1)?.data?.[0]?.items.length, 1);
  assert.equal(seen.at(-1)?.data?.[0]?.hasMore, false);
  await screen.run(() => seen.at(-1)?.again());
  assert.deepEqual(
    h.link.callsOf('get-pull-requests-page').map((params) => params[2]),
    [
      { remote: 'up', states: ['CLOSED'], first: 10 },
      { remote: 'up', states: ['CLOSED'], first: 10, after: 'c1' },
      { remote: 'up', states: ['CLOSED'], first: 10 },
    ],
  );
});

test('no state asked reads nothing', async (t) => {
  const h = harness();
  const seen: PagedLists[] = [];
  await mount(t, <PagedProbe repos={[REF]} states={[]} seen={(value) => seen.push(value)} />, h);
  assert.deepEqual(seen.at(-1)?.data, [{ folder: '/work/repo', items: [], hasMore: false, error: null }]);
  assert.equal(h.link.calls.length, 0);
});

test('a failed page is said, and an answer with no cursor ends the pages', async (t) => {
  const h = harness({ 'get-pull-requests-page': { ok: false, error: 'boom' } });
  const seen: PagedLists[] = [];
  await mount(t, <PagedProbe repos={[REF]} states={['MERGED']} seen={(value) => seen.push(value)} />, h);
  assert.equal(seen.at(-1)?.data?.[0]?.error, 'boom');
});

test('one page at a time: none is asked while one is read, and two reads do not add it twice', async (t) => {
  const release: ((answer: unknown) => void)[] = [];
  const h = harness({ 'get-pull-requests-page': () => new Promise((done) => release.push(done)) });
  const seen: PagedLists[] = [];
  const screen = await mount(t, <PagedProbe repos={[REF]} states={['CLOSED']} seen={(value) => seen.push(value)} />, h);
  await screen.run(() => seen.at(-1)?.more(['/work/repo']));
  await screen.run(() => h.link.emit('chosen-remote-changed'));
  await screen.run(() => release[0]?.({ ok: true, items: [closed(2)], hasNextPage: false }));
  await screen.frame();
  assert.equal(h.link.callsOf('get-pull-requests-page').length, 1);
  assert.equal(seen.at(-1)?.data?.[0]?.items.length, 1);
});

test('read anew, a list is asked as long as it was, and one that fails keeps what was there', async (t) => {
  const many = Array.from({ length: 12 }, (_, at) => closed(at + 1));
  const answers: unknown[] = [
    { ok: true, items: many, hasNextPage: false },
    { ok: false, error: 'offline' },
  ];
  const h = harness({ 'get-pull-requests-page': () => answers.shift() ?? { ok: true, items: [closed(1)] } });
  const seen: PagedLists[] = [];
  const screen = await mount(t, <PagedProbe repos={[REF]} states={['CLOSED']} seen={(value) => seen.push(value)} />, h);
  await screen.run(() => seen.at(-1)?.again());
  assert.equal(seen.at(-1)?.data?.[0]?.error, 'offline');
  assert.equal(seen.at(-1)?.data?.[0]?.items.length, 12);
  await screen.run(() => seen.at(-1)?.again());
  assert.equal(seen.at(-1)?.data?.[0]?.items.length, 1);
  assert.deepEqual(h.link.callsOf('get-pull-requests-page').at(-1)?.[2], { states: ['CLOSED'], first: 12 });
});

test('the open ones stay when they cannot be read again', async (t) => {
  const h = harness({ 'get-pull-requests': { ok: true, items: [aPull()] } });
  const seen: Loaded<OpenList[]>[] = [];
  const screen = await mount(t, <ListsProbe seen={(value) => seen.push(value)} />, h);
  h.link.answer('get-pull-requests', { ok: false, error: 'gone' });
  await screen.run(() => seen.at(-1)?.reload());
  assert.equal(seen.at(-1)?.data?.[0]?.error, 'gone');
  assert.equal(seen.at(-1)?.data?.[0]?.listing?.items?.length, 1);
});

test('actions and edits go with the repository', async () => {
  const h = harness({ 'run-pull-request-action': { ok: true }, 'edit-pull-request': { ok: true } });
  await runPullAction(h.link, { ...REF, remote: 'up' }, { number: 1, action: 'close' });
  await editPull(h.link, REF, { kind: 'comment', pullRequestId: 'P', body: 'b' });
  assert.deepEqual(h.link.callsOf('run-pull-request-action'), [['p1', '/work/repo', { remote: 'up', number: 1, action: 'close' }]]);
  assert.deepEqual(h.link.callsOf('edit-pull-request'), [['p1', '/work/repo', { kind: 'comment', pullRequestId: 'P', body: 'b' }]]);
});

// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the pull request views read and send (pulls-data.ts).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ReactNode } from 'react';
import type { RepoRef } from '@axiboard/shared/issues-model';
import type { OpenListing, PageState } from '@axiboard/shared/remote/dto-review';
import type { Loaded } from '../../../src/ui/hooks';
import { editPull, runPullAction, useOpenPulls, usePagedPulls, type PagedPulls } from '../../../src/views/github/pulls-data';
import { harness, REF } from '../../support/forges';
import { aPull, mount } from './pull-fixtures';

function OpenProbe({ repo, seen }: Readonly<{ repo: RepoRef; seen: (value: Loaded<OpenListing>) => void }>): ReactNode {
  seen(useOpenPulls(repo));
  return <text>probe</text>;
}

function PagedProbe({ repo, states, seen }: Readonly<{ repo: RepoRef; states: PageState[]; seen: (value: PagedPulls) => void }>): ReactNode {
  seen(usePagedPulls(repo, states));
  return <text>probe</text>;
}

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

test('pages follow the cursor, one more each time, until there is none', async (t) => {
  const first = { ok: true, items: [aPull({ number: 2, state: 'CLOSED' })], hasNextPage: true, endCursor: 'c1' };
  const last = { ok: true, hasNextPage: true };
  const answers = [first, first, last];
  const h = harness({ 'get-pull-requests-page': () => answers.shift() });
  const seen: PagedPulls[] = [];
  const screen = await mount(t, <PagedProbe repo={{ ...REF, remote: 'up' }} states={['CLOSED']} seen={(value) => seen.push(value)} />, h);
  assert.equal(seen.at(-1)?.data?.items.length, 1);
  assert.equal(seen.at(-1)?.data?.hasMore, true);
  await screen.run(() => seen.at(-1)?.more());
  assert.equal(seen.at(-1)?.data?.items.length, 1);
  assert.equal(seen.at(-1)?.data?.hasMore, false);
  assert.deepEqual(
    h.link.callsOf('get-pull-requests-page').map((params) => params[2]),
    [
      { remote: 'up', states: ['CLOSED'], first: 10 },
      { remote: 'up', states: ['CLOSED'], first: 10 },
      { remote: 'up', states: ['CLOSED'], first: 10, after: 'c1' },
    ],
  );
});

test('no state asked reads nothing', async (t) => {
  const h = harness();
  const seen: PagedPulls[] = [];
  await mount(t, <PagedProbe repo={REF} states={[]} seen={(value) => seen.push(value)} />, h);
  assert.deepEqual(seen.at(-1)?.data, { items: [], hasMore: false });
  assert.equal(h.link.calls.length, 0);
});

test('a failed page is said', async (t) => {
  const h = harness({ 'get-pull-requests-page': { ok: false, error: 'boom' } });
  const seen: PagedPulls[] = [];
  await mount(t, <PagedProbe repo={REF} states={['MERGED']} seen={(value) => seen.push(value)} />, h);
  assert.equal(seen.at(-1)?.error, 'boom');
});

test('actions and edits go with the repository', async () => {
  const h = harness({ 'run-pull-request-action': { ok: true }, 'edit-pull-request': { ok: true } });
  await runPullAction(h.link, { ...REF, remote: 'up' }, { number: 1, action: 'close' });
  await editPull(h.link, REF, { kind: 'comment', pullRequestId: 'P', body: 'b' });
  assert.deepEqual(h.link.callsOf('run-pull-request-action'), [['p1', '/work/repo', { remote: 'up', number: 1, action: 'close' }]]);
  assert.deepEqual(h.link.callsOf('edit-pull-request'), [['p1', '/work/repo', { kind: 'comment', pullRequestId: 'P', body: 'b' }]]);
});
